import { randomUUID } from "node:crypto";
import { connect, createPortfolio, listBrokers, type BrokerId, type BrokerSnapshot } from "@luxalgo/broker-sdk";
import type { ExecutionFillEvent, KernelEventBus, NodeSqliteDatabase } from "@luxalgo-ai/shared";
import { LocalSecretVault, maskCredentialRecord } from "./vault.js";

export interface WatchAccountView {
  id: string;
  broker: BrokerId;
  displayName: string;
  label: string;
  maskedCredentials: Record<string, string>;
  createdAt: string;
  lastSyncAt: string | null;
  lastError: string | null;
  totalEquity: number | null;
  totalCash: number | null;
  currency: string | null;
  positionsCount: number;
  tradesCount: number;
  accounts: Array<{
    accountId: string;
    name?: string;
    environment: string;
    currency: string;
    equity: number;
    cash?: number;
    positions: Array<{ symbol: string; quantity: number; marketValue?: number; averageEntryPrice?: number }>;
  }>;
}

interface WatchRow {
  id: string;
  broker: string;
  label: string;
  credentials_enc: string;
  created_at: string;
  last_sync_at: string | null;
  last_error: string | null;
  snapshot_json: string | null;
}

/** Manages read-only watch-only broker portfolio connections & cached snapshots (extracted from index.ts, Cycle 332). */
export class WatchAccountsService {
  constructor(
    private readonly vaultDb: NodeSqliteDatabase,
    private readonly vault: LocalSecretVault,
    private readonly bus: KernelEventBus,
  ) {}

  async validateWatchCredentials(brokerId: BrokerId, credentials: Record<string, string>): Promise<BrokerSnapshot> {
    const conn = connect({
      broker: brokerId,
      credentials: credentials as never,
    });
    return conn.fetchSnapshot();
  }

  async addWatchAccount(input: {
    broker: BrokerId;
    label?: string;
    credentials: Record<string, string>;
    skipValidation?: boolean;
  }): Promise<WatchAccountView> {
    const cleanCreds: Record<string, string> = {};
    for (const [k, v] of Object.entries(input.credentials)) {
      if (typeof v === "string" && v.trim()) cleanCreds[k] = v.trim();
    }

    let snapshot: BrokerSnapshot | null = null;
    let lastError: string | null = null;
    if (!input.skipValidation) {
      snapshot = await this.validateWatchCredentials(input.broker, cleanCreds);
    }

    const brokerMeta = listBrokers().find((b) => b.id === input.broker);
    const id = `watch-${input.broker}-${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const label = input.label?.trim() || `${brokerMeta?.displayName ?? input.broker} Watch`;

    this.vaultDb
      .prepare(
        `INSERT INTO watch_accounts (id, broker, label, credentials_enc, created_at, last_sync_at, last_error, snapshot_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.broker,
        label,
        this.vault.encryptJson(cleanCreds),
        now,
        snapshot ? now : null,
        lastError,
        snapshot ? JSON.stringify(snapshot) : null,
      );

    this.bus.emit("executionUpdated", { reason: "watch_account_added" });
    return this.listWatchAccounts().find((w) => w.id === id)!;
  }

  removeWatchAccount(id: string): boolean {
    const res = this.vaultDb.prepare("DELETE FROM watch_accounts WHERE id = ?").run(id);
    this.bus.emit("executionUpdated", { reason: "watch_account_removed" });
    return Number(res.changes) > 0;
  }

  async syncWatchAccount(id: string): Promise<{ ok: boolean; account?: WatchAccountView; error?: string }> {
    const row = this.vaultDb.prepare("SELECT * FROM watch_accounts WHERE id = ?").get<WatchRow>(id);
    if (!row) return { ok: false, error: `Watch account "${id}" not found` };
    try {
      const creds = this.vault.decryptJson(row.credentials_enc);
      const conn = connect({
        broker: row.broker as BrokerId,
        credentials: creds as never,
        label: row.label,
        onCredentialsRotated: (nextCreds) => {
          const rec: Record<string, string> = {};
          for (const [k, v] of Object.entries(nextCreds)) {
            if (typeof v === "string") rec[k] = v;
          }
          this.vaultDb
            .prepare("UPDATE watch_accounts SET credentials_enc = ? WHERE id = ?")
            .run(this.vault.encryptJson(rec), id);
        },
      });
      const snapshot = await conn.fetchSnapshot();
      this.vaultDb
        .prepare("UPDATE watch_accounts SET last_sync_at = ?, last_error = NULL, snapshot_json = ? WHERE id = ?")
        .run(new Date().toISOString(), JSON.stringify(snapshot), id);
      this.bus.emit("executionUpdated", { reason: "watch_account_synced" });
      return { ok: true, account: this.listWatchAccounts().find((w) => w.id === id) };
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      this.vaultDb.prepare("UPDATE watch_accounts SET last_error = ? WHERE id = ?").run(err, id);
      return { ok: false, account: this.listWatchAccounts().find((w) => w.id === id), error: err };
    }
  }

  async syncAllWatchAccounts(): Promise<{
    synced: number;
    failures: Array<{ id: string; broker: string; error: string }>;
    accounts: WatchAccountView[];
  }> {
    const rows = this.vaultDb.prepare("SELECT * FROM watch_accounts ORDER BY created_at DESC").all<WatchRow>();
    if (rows.length === 0) return { synced: 0, failures: [], accounts: [] };

    const portfolio = createPortfolio();
    const idByLabel = new Map<string, WatchRow>();
    for (const row of rows) {
      try {
        const creds = this.vault.decryptJson(row.credentials_enc);
        portfolio.add({
          broker: row.broker as BrokerId,
          credentials: creds as never,
          label: row.id,
        });
        idByLabel.set(row.id, row);
      } catch (e) {
        this.vaultDb
          .prepare("UPDATE watch_accounts SET last_error = ? WHERE id = ?")
          .run(e instanceof Error ? e.message : String(e), row.id);
      }
    }

    const result = await portfolio.fetchAll();
    const now = new Date().toISOString();
    // Match snapshots back to rows by order among non-failed connections
    const failedIds = new Set(result.failures.map((f) => f.label));
    const okRows = rows.filter((r) => idByLabel.has(r.id) && !failedIds.has(r.id));

    result.snapshots.forEach((snap, idx) => {
      const row = okRows[idx];
      if (!row) return;
      this.vaultDb
        .prepare("UPDATE watch_accounts SET last_sync_at = ?, last_error = NULL, snapshot_json = ? WHERE id = ?")
        .run(now, JSON.stringify(snap), row.id);
    });

    const failures: Array<{ id: string; broker: string; error: string }> = [];
    for (const f of result.failures) {
      this.vaultDb.prepare("UPDATE watch_accounts SET last_error = ? WHERE id = ?").run(f.error.message, f.label);
      failures.push({ id: f.label, broker: f.broker, error: f.error.message });
    }

    this.bus.emit("executionUpdated", { reason: "watch_all_synced" });
    return {
      synced: result.snapshots.length,
      failures,
      accounts: this.listWatchAccounts(),
    };
  }

  listWatchAccounts(): WatchAccountView[] {
    const rows = this.vaultDb.prepare("SELECT * FROM watch_accounts ORDER BY created_at DESC").all<WatchRow>();
    const brokerMap = new Map(listBrokers().map((b) => [b.id, b.displayName]));

    return rows.map((row) => {
      let maskedCredentials: Record<string, string> = {};
      try {
        maskedCredentials = maskCredentialRecord(this.vault.decryptJson(row.credentials_enc));
      } catch {
        maskedCredentials = {};
      }

      let snapshot: BrokerSnapshot | null = null;
      if (row.snapshot_json) {
        try {
          snapshot = JSON.parse(row.snapshot_json) as BrokerSnapshot;
        } catch {
          snapshot = null;
        }
      }

      const accounts = (snapshot?.accounts ?? []).map((a) => ({
        accountId: a.id,
        ...(a.name ? { name: a.name } : {}),
        environment: a.environment ?? "live",
        currency: a.currency,
        equity: a.equity,
        ...(a.cash !== undefined ? { cash: a.cash } : {}),
        positions: (a.positions ?? []).map((p) => ({
          symbol: p.symbol,
          quantity: p.quantity,
          ...(p.marketValue !== undefined ? { marketValue: p.marketValue } : {}),
          ...(p.averageEntryPrice !== undefined ? { averageEntryPrice: p.averageEntryPrice } : {}),
        })),
      }));

      const totalEquity = accounts.length > 0 ? Number(accounts.reduce((s, a) => s + a.equity, 0).toFixed(2)) : null;
      const totalCash =
        accounts.length > 0 ? Number(accounts.reduce((s, a) => s + (a.cash ?? 0), 0).toFixed(2)) : null;
      const positionsCount = accounts.reduce((s, a) => s + a.positions.length, 0);
      const tradesCount = (snapshot?.accounts ?? []).reduce((s, a) => s + (a.trades?.length ?? 0), 0);

      return {
        id: row.id,
        broker: row.broker as BrokerId,
        displayName: brokerMap.get(row.broker as BrokerId) ?? row.broker,
        label: row.label,
        maskedCredentials,
        createdAt: row.created_at,
        lastSyncAt: row.last_sync_at,
        lastError: row.last_error,
        totalEquity,
        totalCash,
        currency: accounts[0]?.currency ?? null,
        positionsCount,
        tradesCount,
        accounts,
      };
    });
  }

  getWatchAccountFills(id: string): ExecutionFillEvent[] {
    const row = this.vaultDb.prepare("SELECT * FROM watch_accounts WHERE id = ?").get<WatchRow>(id);
    if (!row?.snapshot_json) return [];
    try {
      const snapshot = JSON.parse(row.snapshot_json) as BrokerSnapshot;
      const fills: ExecutionFillEvent[] = [];
      for (const acct of snapshot.accounts ?? []) {
        (acct.trades ?? []).forEach((t, idx) => {
          const ts = t.executedAt ?? snapshot.fetchedAt;
          const fillId = `watch-${row.broker}-${acct.id}-${t.symbol}-${t.side}-${t.quantity}-${t.price}-${ts}-${idx}`;
          fills.push({
            id: fillId,
            accountId: `${row.broker}:${acct.id}`,
            orderId: fillId,
            symbol: t.symbol.toUpperCase(),
            side: t.side === "sell" ? "sell" : "buy",
            quantity: Math.abs(t.quantity),
            price: t.price,
            fee: t.fee ?? 0,
            executedAt: ts,
            source: "broker",
            assetClass: t.symbol.toUpperCase().endsWith("USDT") ? "crypto" : "equity",
          });
        });
      }
      return fills;
    } catch {
      return [];
    }
  }
}
