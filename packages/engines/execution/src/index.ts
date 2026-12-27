import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  connect,
  listBrokers,
  type BrokerId,
  type BrokerInfo,
  type BrokerSnapshot,
} from "@luxalgo/broker-sdk";
import { LIVE_TRADING_ACKNOWLEDGEMENT, LiveTradingBlockedError } from "@luxalgo/broker-sdk/orders";
import {
  createEngine,
  createNotifier,
  createSdkPort,
  createSqliteStorage,
  parseConfig,
  tradeStatsForPort,
  type BrokerPort,
  type Engine,
  type PortCapabilities,
  type PortEquity,
  type PortOrder,
  type PortPosition,
  type RelayConfig,
  type RiskConfig,
  type SignalRecord,
  type StorageDriver,
} from "@luxalgo/trade-relay";
import { openSqlite, type ExecutionFillEvent, type KernelEventBus, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import { createBinanceTestnetPort } from "./binance-port.js";
import { createPersistentSimulator, type PersistentSimulatorPort } from "./persistent-simulator.js";
import { LocalSecretVault, maskCredentialRecord } from "./vault.js";
import { WatchAccountsService, type WatchAccountView } from "./watch-accounts.js";

export { LIVE_TRADING_ACKNOWLEDGEMENT, LiveTradingBlockedError };
export { createBinanceTestnetPort } from "./binance-port.js";
export { LocalSecretVault, maskCredentialRecord, maskSecret } from "./vault.js";
export type { WatchAccountView } from "./watch-accounts.js";

export type ExecutionVenueId = "simulator" | "alpaca" | "binance-testnet" | "tradier-sandbox";

export interface ExecutionEngineOptions {
  dataDir: string;
  bus: KernelEventBus;
  startingEquity?: number;
  currency?: string;
}

export interface SubmitOrderInput {
  action: "buy" | "sell" | "close";
  symbol: string;
  quantity?: number;
  notional?: number;
  percentEquity?: number;
  orderType?: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  limitPrice?: number;
  stopPrice?: number;
  trailPercent?: number;
  takeProfit?: number;
  stopLoss?: number;
  price?: number;
  signalId?: string;
  source?: string;
}

export interface GuardrailsUpdate {
  allowAnySymbol?: boolean;
  symbolAllowlist?: string[];
  maxOrdersPerDay?: number;
  maxDailyLoss?: number;
  noDailyLossLimit?: boolean;
  maxPositionNotional?: number;
  maxPositionQuantity?: number;
  unlimitedPositionSize?: boolean;
  dedupeWindowSec?: number;
  cooldownSec?: number;
}

export interface ExecutionVenueView {
  id: ExecutionVenueId;
  broker: string;
  label: string;
  environment: "simulated" | "paper" | "sandbox" | "live";
  active: boolean;
  configured: boolean;
  maskedCredentials: Record<string, string>;
  capabilities: PortCapabilities;
  requiresLiveAcknowledgement: boolean;
  lastCheckedAt?: string;
  lastError?: string | null;
}


interface VenueRow {
  venue_id: string;
  credentials_enc: string;
  ack_live: string | null;
  environment: string;
  updated_at: string;
  last_checked_at: string | null;
  last_error: string | null;
}



const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "NVDA", "SPY", "AAPL", "TSLA", "QQQ"];
const ENDPOINT_ID = "terminal";

export class ExecutionEngineService {
  private readonly bus: KernelEventBus;
  private readonly storage: StorageDriver;
  private readonly vaultDb: NodeSqliteDatabase;
  private readonly vault: LocalSecretVault;
  private readonly simulator: PersistentSimulatorPort;
  private readonly watchAccounts: WatchAccountsService;
  private activeVenueId: ExecutionVenueId = "simulator";
  private activePort: BrokerPort;
  private config: RelayConfig;
  private engine: Engine;
  private readonly startingEquityDefault: number;
  private readonly currencyDefault: string;

  constructor(options: ExecutionEngineOptions) {
    this.bus = options.bus;
    this.startingEquityDefault = options.startingEquity ?? 100_000;
    this.currencyDefault = options.currency ?? "USD";
    mkdirSync(options.dataDir, { recursive: true });

    const relayDbPath = join(options.dataDir, "trade-relay.db");
    const simDbPath = join(options.dataDir, "simulator-state.db");
    const vaultDbPath = join(options.dataDir, "broker-vault.db");

    this.storage = createSqliteStorage(relayDbPath);
    this.vault = new LocalSecretVault(options.dataDir);
    this.vaultDb = openSqlite(vaultDbPath);
    this.watchAccounts = new WatchAccountsService(this.vaultDb, this.vault, this.bus);
    this.vaultDb.exec(`
      CREATE TABLE IF NOT EXISTS execution_venues (
        venue_id TEXT PRIMARY KEY,
        credentials_enc TEXT NOT NULL,
        ack_live TEXT,
        environment TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_checked_at TEXT,
        last_error TEXT
      );
      CREATE TABLE IF NOT EXISTS watch_accounts (
        id TEXT PRIMARY KEY,
        broker TEXT NOT NULL,
        label TEXT NOT NULL,
        credentials_enc TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_sync_at TEXT,
        last_error TEXT,
        snapshot_json TEXT
      );
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    this.simulator = createPersistentSimulator({
      id: "simulator",
      dbPath: simDbPath,
      startingEquity: this.startingEquityDefault,
      defaultFillPrice: 100,
      currency: this.currencyDefault,
      onFill: (order) => {
        this.handleOrderFill(order, "simulator");
      },
    });

    this.seedVenuesFromEnv();
    this.activePort = this.simulator;

    const savedVenue = this.vaultDb
      .prepare("SELECT value FROM kv WHERE key = ?")
      .get<{ value: string }>("active_venue_id")?.value as ExecutionVenueId | undefined;
    if (savedVenue && savedVenue !== "simulator") {
      try {
        this.activePort = this.buildPortForVenue(savedVenue);
        this.activeVenueId = savedVenue;
      } catch {
        this.activeVenueId = "simulator";
        this.activePort = this.simulator;
      }
    }

    this.config = this.loadOrBuildConfig(this.startingEquityDefault, this.currencyDefault);
    this.engine = this.buildEngine();

    // Feed EVERY live/synthetic/TradingView market tick directly into the Persistent Simulator
    // (mirroring both full EXCHANGE:SYMBOL and stripped SYMBOL so trade-relay normalized positions trigger OCO!)
    this.bus.on("tick", (tick) => {
      const filled = this.simulator.updatePrice(tick.symbol, tick.price);
      let extraFilled = 0;
      if (tick.symbol.includes(":")) {
        const bare = tick.symbol.slice(tick.symbol.lastIndexOf(":") + 1);
        extraFilled = this.simulator.updatePrice(bare, tick.price).length;
      }
      if (filled.length > 0 || extraFilled > 0) {
        this.bus.emit("executionUpdated", { reason: "resting_order_filled", symbol: tick.symbol });
      }
    });
  }

  private seedVenuesFromEnv(): void {
    const now = new Date().toISOString();
    const alpacaKey = process.env.ALPACA_API_KEY?.trim();
    const alpacaSecret = process.env.ALPACA_API_SECRET?.trim();
    if (alpacaKey && alpacaSecret) {
      const exists = this.vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("alpaca");
      if (!exists) {
        const env = alpacaKey.startsWith("PK") ? "paper" : "live";
        this.vaultDb
          .prepare(
            `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run("alpaca", this.vault.encryptJson({ apiKey: alpacaKey, apiSecret: alpacaSecret }), null, env, now);
      }
    }

    const binKey = process.env.BINANCE_TESTNET_API_KEY?.trim();
    const binSecret = process.env.BINANCE_TESTNET_API_SECRET?.trim();
    if (binKey && binSecret) {
      const exists = this.vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("binance-testnet");
      if (!exists) {
        this.vaultDb
          .prepare(
            `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run("binance-testnet", this.vault.encryptJson({ apiKey: binKey, apiSecret: binSecret }), null, "sandbox", now);
      }
    }

    const tradierToken = process.env.TRADIER_ACCESS_TOKEN?.trim();
    if (tradierToken) {
      const exists = this.vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("tradier-sandbox");
      if (!exists) {
        this.vaultDb
          .prepare(
            `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run("tradier-sandbox", this.vault.encryptJson({ accessToken: tradierToken }), null, "sandbox", now);
      }
    }
  }

  private buildPortForVenue(venueId: ExecutionVenueId): BrokerPort {
    if (venueId === "simulator") return this.simulator;

    const row = this.vaultDb
      .prepare("SELECT * FROM execution_venues WHERE venue_id = ?")
      .get<VenueRow>(venueId);
    if (!row) {
      throw new Error(`Execution venue "${venueId}" is not configured yet.`);
    }
    const creds = this.vault.decryptJson(row.credentials_enc);

    if (venueId === "alpaca") {
      return createSdkPort({
        id: "alpaca",
        broker: "alpaca",
        credentials: { apiKey: creds.apiKey ?? "", apiSecret: creds.apiSecret ?? "" },
        ...(row.ack_live ? { acknowledgeLiveTrading: row.ack_live } : {}),
      });
    }
    if (venueId === "tradier-sandbox") {
      return createSdkPort({
        id: "tradier-sandbox",
        broker: "tradier",
        credentials: {
          accessToken: creds.accessToken ?? "",
          ...(creds.accountId ? { accountId: creds.accountId } : {}),
        },
      });
    }
    if (venueId === "binance-testnet") {
      return createBinanceTestnetPort({
        id: "binance-testnet",
        credentials: { apiKey: creds.apiKey ?? "", apiSecret: creds.apiSecret ?? "" },
        priceLookup: (sym) => this.simulator.lastPrice(sym),
      });
    }
    throw new Error(`Unsupported venue "${String(venueId)}"`);
  }

  private loadOrBuildConfig(startingEquity: number, currency: string): RelayConfig {
    let savedRisk: Partial<RiskConfig> | undefined;
    const storedRiskJson = this.storage.kvGet("luxalgo_ai:guardrails");
    if (storedRiskJson) {
      try {
        savedRisk = JSON.parse(storedRiskJson) as Partial<RiskConfig>;
      } catch {
        savedRisk = undefined;
      }
    }

    const risk: Record<string, unknown> = {
      symbolAllowlist: savedRisk?.symbolAllowlist ?? DEFAULT_SYMBOLS,
      allowAnySymbol: savedRisk?.allowAnySymbol ?? true,
      maxOrdersPerDay: savedRisk?.maxOrdersPerDay ?? 100,
      maxDailyLoss: savedRisk?.maxDailyLoss ?? 5000,
      noDailyLossLimit: savedRisk?.noDailyLossLimit ?? false,
      maxPositionSize: savedRisk?.maxPositionSize ?? { notional: 50_000 },
      unlimitedPositionSize: savedRisk?.unlimitedPositionSize ?? false,
      dedupeWindowSec: savedRisk?.dedupeWindowSec ?? 5,
      cooldownSec: savedRisk?.cooldownSec ?? 0,
    };

    const accounts: Array<Record<string, unknown>> = [
      {
        id: "simulator",
        mode: "execute",
        broker: "simulator",
        startingEquity,
        defaultFillPrice: 100,
        currency,
      },
    ];
    if (this.activeVenueId !== "simulator") {
      // Register the active venue ID as an execute route; actual BrokerPort is injected in buildEngine()
      accounts.push({
        id: this.activeVenueId,
        mode: "execute",
        broker: "simulator",
        startingEquity,
        defaultFillPrice: 100,
        currency,
      });
    }

    return parseConfig({
      server: { host: "127.0.0.1", port: 8484 },
      storage: { driver: "sqlite", path: "./trade-relay.db" },
      accounts,
      endpoints: [
        {
          id: ENDPOINT_ID,
          token: "luxalgo-ai-internal-relay-token-0001",
          parser: "auto",
          account: this.activeVenueId,
          defaults: {
            orderType: "market",
            timeInForce: "gtc",
            fractional: true,
          },
          risk,
        },
      ],
      mcp: { allowTrading: true },
    });
  }

  private buildEngine(): Engine {
    const ports = new Map<string, BrokerPort>([["simulator", this.simulator]]);
    if (this.activeVenueId !== "simulator") {
      ports.set(this.activeVenueId, this.activePort);
    }
    const notifier = createNotifier(this.config.notifications ?? []);
    return createEngine({
      config: this.config,
      storage: this.storage,
      ports,
      notifier,
    });
  }

  private rebuildEngine(): void {
    this.config = this.loadOrBuildConfig(this.simulator.getStartingEquity(), this.currencyDefault);
    this.engine = this.buildEngine();
  }

  private handleOrderFill(order: PortOrder, venueId: ExecutionVenueId): void {
    if (order.status !== "filled" || !order.filledAvgPrice || order.filledQuantity <= 0) return;
    const symbolUpper = order.symbol.toUpperCase();
    const fillEvent: ExecutionFillEvent = {
      id: `${venueId}-${order.id}`,
      accountId: venueId,
      orderId: order.id,
      ...(order.clientOrderId ? { signalId: order.clientOrderId } : {}),
      symbol: symbolUpper,
      side: order.side,
      quantity: order.filledQuantity,
      price: order.filledAvgPrice,
      fee: 0,
      executedAt: order.submittedAt ?? new Date().toISOString(),
      source: venueId === "simulator" ? "simulator" : "broker",
      assetClass: symbolUpper.endsWith("USDT") ? "crypto" : "equity",
    };
    this.bus.emit("fill", fillEvent);
    this.bus.emit("executionUpdated", { reason: "fill", symbol: symbolUpper });
    this.bus.emit("decisionMark", {
      id: randomUUID(),
      time: Date.now(),
      symbol: symbolUpper,
      price: order.filledAvgPrice,
      action: order.side,
      title: `FILLED (${venueId.toUpperCase()}) ${order.side.toUpperCase()} ${order.filledQuantity} ${symbolUpper}`,
      summary: `${order.type.toUpperCase()} @ $${order.filledAvgPrice.toFixed(2)}`,
      source: "relay",
      ...(order.clientOrderId ? { signalId: order.clientOrderId } : {}),
    });
  }

  // ── Broker Graduation (Execution Venues) ────────────────────────────────────

  getActiveVenueId(): ExecutionVenueId {
    return this.activeVenueId;
  }

  configureExecutionVenue(input: {
    venueId: Exclude<ExecutionVenueId, "simulator">;
    credentials: Record<string, string>;
    acknowledgeLiveTrading?: string;
    activate?: boolean;
  }): ExecutionVenueView {
    const cleanCreds: Record<string, string> = {};
    for (const [k, v] of Object.entries(input.credentials)) {
      if (typeof v === "string" && v.trim()) cleanCreds[k] = v.trim();
    }

    // Validate immediately by constructing the port (enforces MissingCredentialsError
    // AND LiveTradingBlockedError if an Alpaca LIVE key lacks verbatim acknowledgement!)
    let port: BrokerPort;
    if (input.venueId === "alpaca") {
      port = createSdkPort({
        id: "alpaca",
        broker: "alpaca",
        credentials: { apiKey: cleanCreds.apiKey ?? "", apiSecret: cleanCreds.apiSecret ?? "" },
        ...(input.acknowledgeLiveTrading ? { acknowledgeLiveTrading: input.acknowledgeLiveTrading } : {}),
      });
    } else if (input.venueId === "tradier-sandbox") {
      port = createSdkPort({
        id: "tradier-sandbox",
        broker: "tradier",
        credentials: {
          accessToken: cleanCreds.accessToken ?? "",
          ...(cleanCreds.accountId ? { accountId: cleanCreds.accountId } : {}),
        },
      });
    } else if (input.venueId === "binance-testnet") {
      port = createBinanceTestnetPort({
        id: "binance-testnet",
        credentials: { apiKey: cleanCreds.apiKey ?? "", apiSecret: cleanCreds.apiSecret ?? "" },
        priceLookup: (sym) => this.simulator.lastPrice(sym),
      });
    } else {
      throw new Error(`Unsupported execution venue "${String(input.venueId)}"`);
    }

    const now = new Date().toISOString();
    this.vaultDb
      .prepare(
        `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at, last_error)
         VALUES (?, ?, ?, ?, ?, NULL)
         ON CONFLICT(venue_id) DO UPDATE SET
           credentials_enc = excluded.credentials_enc,
           ack_live = excluded.ack_live,
           environment = excluded.environment,
           updated_at = excluded.updated_at,
           last_error = NULL`,
      )
      .run(
        input.venueId,
        this.vault.encryptJson(cleanCreds),
        input.acknowledgeLiveTrading ?? null,
        port.environment,
        now,
      );

    if (input.activate) {
      this.activeVenueId = input.venueId;
      this.activePort = port;
      this.vaultDb
        .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run("active_venue_id", input.venueId);
      this.rebuildEngine();
    }

    this.bus.emit("executionUpdated", { reason: `venue_configured_${input.venueId}` });
    return this.listExecutionVenues().find((v) => v.id === input.venueId)!;
  }

  setActiveVenue(venueId: ExecutionVenueId): ExecutionVenueView {
    const port = this.buildPortForVenue(venueId);
    this.activeVenueId = venueId;
    this.activePort = port;
    this.vaultDb
      .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("active_venue_id", venueId);
    this.rebuildEngine();
    this.bus.emit("executionUpdated", { reason: `venue_switched_${venueId}` });
    return this.listExecutionVenues().find((v) => v.id === venueId)!;
  }

  removeExecutionVenue(venueId: Exclude<ExecutionVenueId, "simulator">): void {
    this.vaultDb.prepare("DELETE FROM execution_venues WHERE venue_id = ?").run(venueId);
    if (this.activeVenueId === venueId) {
      this.setActiveVenue("simulator");
    } else {
      this.bus.emit("executionUpdated", { reason: `venue_removed_${venueId}` });
    }
  }

  async testExecutionVenue(venueId: ExecutionVenueId): Promise<{
    ok: boolean;
    venueId: ExecutionVenueId;
    environment?: string;
    equity?: PortEquity;
    openOrdersCount?: number;
    latencyMs: number;
    error?: string;
  }> {
    const t0 = Date.now();
    try {
      const port = this.buildPortForVenue(venueId);
      let equity: PortEquity | undefined;
      let openOrdersCount = 0;
      if (venueId === "tradier-sandbox") {
        const orders = await port.listOrders({ status: "open", limit: 20 });
        openOrdersCount = orders.length;
      } else {
        const [eq, orders] = await Promise.all([
          port.getEquity(),
          port.listOrders({ status: "open", limit: 20 }).catch(() => []),
        ]);
        equity = eq;
        openOrdersCount = orders.length;
      }
      if (venueId !== "simulator") {
        this.vaultDb
          .prepare("UPDATE execution_venues SET last_checked_at = ?, last_error = NULL WHERE venue_id = ?")
          .run(new Date().toISOString(), venueId);
      }
      return {
        ok: true,
        venueId,
        environment: port.environment,
        ...(equity ? { equity } : {}),
        openOrdersCount,
        latencyMs: Date.now() - t0,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (venueId !== "simulator") {
        this.vaultDb
          .prepare("UPDATE execution_venues SET last_checked_at = ?, last_error = ? WHERE venue_id = ?")
          .run(new Date().toISOString(), msg, venueId);
      }
      return { ok: false, venueId, latencyMs: Date.now() - t0, error: msg };
    }
  }

  listExecutionVenues(): ExecutionVenueView[] {
    const savedRows = this.vaultDb.prepare("SELECT * FROM execution_venues").all<VenueRow>();
    const byId = new Map(savedRows.map((r) => [r.venue_id, r]));

    const maskRow = (row?: VenueRow): Record<string, string> => {
      if (!row) return {};
      try {
        return maskCredentialRecord(this.vault.decryptJson(row.credentials_enc));
      } catch {
        return {};
      }
    };

    const alpacaRow = byId.get("alpaca");
    const binanceRow = byId.get("binance-testnet");
    const tradierRow = byId.get("tradier-sandbox");

    return [
      {
        id: "simulator",
        broker: "simulator",
        label: "Persistent Built-in Simulator",
        environment: "simulated",
        active: this.activeVenueId === "simulator",
        configured: true,
        maskedCredentials: {},
        capabilities: this.simulator.capabilities(),
        requiresLiveAcknowledgement: false,
        lastError: null,
      },
      {
        id: "alpaca",
        broker: "alpaca",
        label: "Alpaca Markets (Paper / Live)",
        environment: (alpacaRow?.environment as ExecutionVenueView["environment"]) ?? "paper",
        active: this.activeVenueId === "alpaca",
        configured: Boolean(alpacaRow),
        maskedCredentials: maskRow(alpacaRow),
        capabilities: {
          orderTypes: ["market", "limit"],
          brackets: false,
          trailing: false,
          notionalMarket: true,
          fractional: true,
        },
        requiresLiveAcknowledgement: true,
        ...(alpacaRow?.last_checked_at ? { lastCheckedAt: alpacaRow.last_checked_at } : {}),
        lastError: alpacaRow?.last_error ?? null,
      },
      {
        id: "binance-testnet",
        broker: "binance",
        label: "Binance Spot Testnet (Pinned Safe)",
        environment: "sandbox",
        active: this.activeVenueId === "binance-testnet",
        configured: Boolean(binanceRow),
        maskedCredentials: maskRow(binanceRow),
        capabilities: {
          orderTypes: ["market", "limit"],
          brackets: false,
          trailing: false,
          notionalMarket: false,
          fractional: true,
        },
        requiresLiveAcknowledgement: false,
        ...(binanceRow?.last_checked_at ? { lastCheckedAt: binanceRow.last_checked_at } : {}),
        lastError: binanceRow?.last_error ?? null,
      },
      {
        id: "tradier-sandbox",
        broker: "tradier",
        label: "Tradier Sandbox (Pinned Safe)",
        environment: "sandbox",
        active: this.activeVenueId === "tradier-sandbox",
        configured: Boolean(tradierRow),
        maskedCredentials: maskRow(tradierRow),
        capabilities: {
          orderTypes: ["market", "limit"],
          brackets: false,
          trailing: false,
          notionalMarket: false,
          fractional: false,
        },
        requiresLiveAcknowledgement: false,
        ...(tradierRow?.last_checked_at ? { lastCheckedAt: tradierRow.last_checked_at } : {}),
        lastError: tradierRow?.last_error ?? null,
      },
    ];
  }

  // ── 22-Broker Watch-Only Portfolio Hub (@luxalgo/broker-sdk) ───────────────

  async validateWatchCredentials(brokerId: BrokerId, credentials: Record<string, string>): Promise<BrokerSnapshot> {
    return this.watchAccounts.validateWatchCredentials(brokerId, credentials);
  }
  async addWatchAccount(input: { broker: BrokerId; label?: string; credentials: Record<string, string>; skipValidation?: boolean }): Promise<WatchAccountView> {
    return this.watchAccounts.addWatchAccount(input);
  }
  removeWatchAccount(id: string): boolean {
    return this.watchAccounts.removeWatchAccount(id);
  }
  async syncWatchAccount(id: string): Promise<{ ok: boolean; account?: WatchAccountView; error?: string }> {
    return this.watchAccounts.syncWatchAccount(id);
  }
  async syncAllWatchAccounts(): Promise<{ synced: number; failures: Array<{ id: string; broker: string; error: string }>; accounts: WatchAccountView[] }> {
    return this.watchAccounts.syncAllWatchAccounts();
  }
  listWatchAccounts(): WatchAccountView[] {
    return this.watchAccounts.listWatchAccounts();
  }
  getWatchAccountFills(id: string): ExecutionFillEvent[] {
    return this.watchAccounts.getWatchAccountFills(id);
  }


  // ── Core Order Execution & 9 Guardrails ────────────────────────────────────

  async submitOrder(input: SubmitOrderInput): Promise<SignalRecord> {
    const symbol = input.symbol.toUpperCase();
    const refPrice = input.price ?? this.simulator.lastPrice(symbol);
    const payload: Record<string, unknown> = {
      action: input.action,
      symbol,
      ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
      ...(input.notional !== undefined ? { notional: input.notional } : {}),
      ...(input.percentEquity !== undefined ? { percentEquity: input.percentEquity } : {}),
      ...(input.orderType ? { orderType: input.orderType } : {}),
      ...(input.limitPrice !== undefined ? { limitPrice: input.limitPrice } : {}),
      ...(input.stopPrice !== undefined ? { stopPrice: input.stopPrice } : {}),
      ...(input.trailPercent !== undefined ? { trailPercent: input.trailPercent } : {}),
      ...(input.takeProfit !== undefined ? { takeProfit: input.takeProfit } : {}),
      ...(input.stopLoss !== undefined ? { stopLoss: input.stopLoss } : {}),
      ...(refPrice !== undefined ? { price: refPrice } : {}),
      signalId: input.signalId ?? `sig-${randomUUID().slice(0, 8)}`,
    };

    const record = await this.engine.ingest(ENDPOINT_ID, JSON.stringify(payload), {
      sourceIp: input.source ?? "luxalgo-ai-terminal",
    });

    // If executing on a real broker venue (Alpaca / Binance Testnet / Tradier Sandbox),
    // mirror completed fills into the unified Journal EventBus automatically!
    if (this.activeVenueId !== "simulator" && record.status === "executed" && record.order) {
      this.handleOrderFill(record.order, this.activeVenueId);
    }

    if (record.status === "rejected" && refPrice !== undefined) {
      const failedRules = (record.decisions ?? [])
        .filter((d) => d.outcome === "reject")
        .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
        .join("; ");
      this.bus.emit("decisionMark", {
        id: randomUUID(),
        time: Date.now(),
        symbol,
        price: refPrice,
        action: "blocked",
        title: `GUARDRAIL BLOCKED ${input.action.toUpperCase()} ${symbol}`,
        summary: failedRules || record.error || "Rejected by trade-relay safety rails",
        source: "relay",
        signalId: record.id,
      });
    }

    this.bus.emit("executionUpdated", { reason: `signal_${record.status}`, symbol });
    return record;
  }

  /**
   * Direct TradingView Alert Webhook receiver supporting trade-relay JSON,
   * TradersPost JSON, and plain text alerts (via trade-relay `parser: "auto"`).
   */
  async ingestTradingViewWebhook(rawBody: string, sourceIp = "tradingview-webhook"): Promise<SignalRecord> {
    const record = await this.engine.ingest(ENDPOINT_ID, rawBody, { sourceIp });
    const symbol = record.signal?.symbol ?? "UNKNOWN";
    const refPrice = record.signal?.referencePrice ?? (symbol !== "UNKNOWN" ? this.simulator.lastPrice(symbol) : undefined);

    if (this.activeVenueId !== "simulator" && record.status === "executed" && record.order) {
      this.handleOrderFill(record.order, this.activeVenueId);
    }

    if (record.status === "rejected" && refPrice !== undefined) {
      const failedRules = (record.decisions ?? [])
        .filter((d) => d.outcome === "reject")
        .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
        .join("; ");
      this.bus.emit("decisionMark", {
        id: randomUUID(),
        time: Date.now(),
        symbol,
        price: refPrice,
        action: "blocked",
        title: `TV WEBHOOK BLOCKED ${symbol}`,
        summary: failedRules || record.error || "Rejected by trade-relay safety rails",
        source: "relay",
        signalId: record.id,
      });
    }

    this.bus.emit("executionUpdated", { reason: `tv_webhook_${record.status}`, symbol });
    return record;
  }

  async cancelOrder(orderId: string): Promise<void> {
    await this.activePort.cancelOrder(orderId);
    this.bus.emit("executionUpdated", { reason: "order_canceled" });
  }

  async modifyOrder(
    orderId: string,
    patch: { limitPrice?: number; stopPrice?: number; quantity?: number },
  ): Promise<PortOrder> {
    if (this.activeVenueId !== "simulator") {
      throw new Error(`Order modification is currently supported only on simulator venue (active: ${this.activeVenueId})`);
    }
    const updated = this.simulator.modifyOrder(orderId, patch);
    this.bus.emit("executionUpdated", { reason: "order_modified", symbol: updated.symbol });
    return updated;
  }

  async flattenAll(): Promise<{ canceled: number; orders: PortOrder[] }> {
    const result = await this.engine.flattenAll(this.activeVenueId);
    this.bus.emit("executionUpdated", { reason: "flatten_all" });
    return result;
  }

  setKillSwitch(on: boolean, reason: string): { on: boolean; reason?: string } {
    this.engine.setKillSwitch(on, reason);
    const ks = this.engine.status().killSwitch;
    this.bus.emit("killSwitch", ks);
    this.bus.emit("executionUpdated", { reason: on ? "kill_switch_on" : "kill_switch_off" });
    return ks;
  }

  setPaused(paused: boolean): { paused: boolean } {
    this.engine.setPaused(ENDPOINT_ID, paused);
    this.bus.emit("executionUpdated", { reason: paused ? "paused" : "resumed" });
    return { paused };
  }

  getGuardrails(): RiskConfig {
    return structuredClone(this.config.endpoints[0]!.risk);
  }

  updateGuardrails(update: GuardrailsUpdate): RiskConfig {
    const current = this.getGuardrails();
    const nextMaxPos = {
      ...(current.maxPositionSize ?? {}),
      ...(update.maxPositionNotional !== undefined ? { notional: update.maxPositionNotional } : {}),
      ...(update.maxPositionQuantity !== undefined ? { quantity: update.maxPositionQuantity } : {}),
    };
    const next: RiskConfig = {
      ...current,
      ...(update.allowAnySymbol !== undefined ? { allowAnySymbol: update.allowAnySymbol } : {}),
      ...(update.symbolAllowlist !== undefined ? { symbolAllowlist: update.symbolAllowlist } : {}),
      ...(update.maxOrdersPerDay !== undefined ? { maxOrdersPerDay: update.maxOrdersPerDay } : {}),
      ...(update.maxDailyLoss !== undefined ? { maxDailyLoss: update.maxDailyLoss } : {}),
      ...(update.noDailyLossLimit !== undefined ? { noDailyLossLimit: update.noDailyLossLimit } : {}),
      ...(update.unlimitedPositionSize !== undefined ? { unlimitedPositionSize: update.unlimitedPositionSize } : {}),
      ...(update.dedupeWindowSec !== undefined ? { dedupeWindowSec: update.dedupeWindowSec } : {}),
      ...(update.cooldownSec !== undefined ? { cooldownSec: update.cooldownSec } : {}),
      ...(Object.keys(nextMaxPos).length > 0 ? { maxPositionSize: nextMaxPos } : {}),
    };

    this.storage.kvSet("luxalgo_ai:guardrails", JSON.stringify(next));
    this.rebuildEngine();
    this.bus.emit("executionUpdated", { reason: "guardrails_updated" });
    return this.getGuardrails();
  }

  resetSimulator(startingEquity?: number): void {
    this.simulator.reset(startingEquity);
    this.bus.emit("executionUpdated", { reason: "simulator_reset" });
  }

  async getSnapshot(): Promise<{
    activeVenueId: ExecutionVenueId;
    activeEnvironment: string;
    brokerError: string | null;
    status: ReturnType<Engine["status"]>;
    equity: PortEquity;
    startingEquity: number;
    unrealizedPnl: number;
    positions: Array<PortPosition & { currentPrice: number; unrealizedPnl: number; unrealizedPnlPct: number }>;
    openOrders: PortOrder[];
    recentOrders: PortOrder[];
    guardrails: RiskConfig;
    accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null;
    venues: ExecutionVenueView[];
    watchAccounts: WatchAccountView[];
  }> {
    let brokerError: string | null = null;
    let equity: PortEquity = { equity: this.simulator.getStartingEquity(), cash: this.simulator.getStartingEquity(), currency: "USD" };
    let rawPositions: PortPosition[] = [];
    let openOrders: PortOrder[] = [];
    let recentOrders: PortOrder[] = [];
    let accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null = null;

    try {
      const [eq, pos, open, recent, stats] = await Promise.all([
        this.activePort.getEquity(),
        this.activePort.getPositions(),
        this.activePort.listOrders({ status: "open", limit: 100 }),
        this.activePort.listOrders({ status: "all", limit: 50 }).catch(() => []),
        tradeStatsForPort(this.activePort).catch(() => null),
      ]);
      equity = eq;
      rawPositions = pos;
      openOrders = open;
      recentOrders = recent;
      accountStats = stats;
    } catch (e) {
      brokerError = e instanceof Error ? e.message : String(e);
      if (this.activeVenueId !== "simulator") {
        // Still attempt to fetch open orders for read-limited sandboxes like Tradier
        openOrders = await this.activePort.listOrders({ status: "open", limit: 50 }).catch(() => []);
      }
    }

    let totalUnrealized = 0;
    const positions = rawPositions.map((pos) => {
      const avgEntry = pos.averageEntryPrice ?? 0;
      const currentPrice = this.simulator.lastPrice(pos.symbol) ?? avgEntry;
      const unrealizedPnl = Number(((currentPrice - avgEntry) * pos.quantity).toFixed(2));
      const costBasis = Math.abs(avgEntry * pos.quantity);
      const unrealizedPnlPct = costBasis > 0 ? Number(((unrealizedPnl / costBasis) * 100).toFixed(2)) : 0;
      totalUnrealized += unrealizedPnl;
      return {
        ...pos,
        averageEntryPrice: avgEntry,
        currentPrice,
        unrealizedPnl,
        unrealizedPnlPct,
      };
    });

    return {
      activeVenueId: this.activeVenueId,
      activeEnvironment: this.activePort.environment,
      brokerError,
      status: this.engine.status(),
      equity,
      startingEquity: this.activeVenueId === "simulator" ? this.simulator.getStartingEquity() : equity.equity,
      unrealizedPnl: Number(totalUnrealized.toFixed(2)),
      positions,
      openOrders,
      recentOrders,
      guardrails: this.getGuardrails(),
      accountStats,
      venues: this.listExecutionVenues(),
      watchAccounts: this.listWatchAccounts(),
    };
  }

  listSignals(limit = 40): SignalRecord[] {
    return this.storage.listSignals({ limit });
  }

  getSignal(id: string): SignalRecord | undefined {
    return this.storage.getSignal(id);
  }

  async replaySignal(id: string): Promise<SignalRecord> {
    const rec = await this.engine.replay(id);
    this.bus.emit("executionUpdated", { reason: "signal_replayed" });
    return rec;
  }

  listBrokerCatalog(): Array<BrokerInfo & { executionSupported: boolean; mode: "simulator" | "execute-ready" | "watch-only" }> {
    const execReady = new Set(["alpaca", "binance", "tradier"]);
    return listBrokers().map((b) => ({
      ...b,
      executionSupported: execReady.has(b.id),
      mode: execReady.has(b.id) ? "execute-ready" : "watch-only",
    }));
  }

  close(): void {
    this.simulator.closeDb();
    this.storage.close();
    this.vaultDb.close();
  }
}
