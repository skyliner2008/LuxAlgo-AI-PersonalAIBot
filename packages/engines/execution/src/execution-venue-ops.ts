import { randomUUID } from "node:crypto";
import type { PortCapabilities, PortEquity, PortOrder } from "@luxalgo/trade-relay";
import type { ExecutionFillEvent, KernelEventBus, NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  buildExternalVenuePort,
  type VenueRow,
} from "./execution-helpers.js";
import type { LocalSecretVault } from "./vault.js";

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

export function ensureExecutionVaultSchema(vaultDb: NodeSqliteDatabase): void {
  vaultDb.exec(`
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
}

export function seedExecutionVenuesFromEnv(
  vaultDb: NodeSqliteDatabase,
  vault: LocalSecretVault,
): void {
  const now = new Date().toISOString();
  const alpacaKey = process.env.ALPACA_API_KEY?.trim();
  const alpacaSecret = process.env.ALPACA_API_SECRET?.trim();
  if (alpacaKey && alpacaSecret) {
    const exists = vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("alpaca");
    if (!exists) {
      const env = alpacaKey.startsWith("PK") ? "paper" : "live";
      vaultDb
        .prepare(
          `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run("alpaca", vault.encryptJson({ apiKey: alpacaKey, apiSecret: alpacaSecret }), null, env, now);
    }
  }

  const binKey = process.env.BINANCE_TESTNET_API_KEY?.trim();
  const binSecret = process.env.BINANCE_TESTNET_API_SECRET?.trim();
  if (binKey && binSecret) {
    const exists = vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("binance-testnet");
    if (!exists) {
      vaultDb
        .prepare(
          `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run("binance-testnet", vault.encryptJson({ apiKey: binKey, apiSecret: binSecret }), null, "sandbox", now);
    }
  }

  const tradierToken = process.env.TRADIER_ACCESS_TOKEN?.trim();
  if (tradierToken) {
    const exists = vaultDb.prepare("SELECT venue_id FROM execution_venues WHERE venue_id = ?").get("tradier-sandbox");
    if (!exists) {
      vaultDb
        .prepare(
          `INSERT INTO execution_venues (venue_id, credentials_enc, ack_live, environment, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run("tradier-sandbox", vault.encryptJson({ accessToken: tradierToken }), null, "sandbox", now);
    }
  }
}

export function emitOrderFillEvents(
  bus: KernelEventBus,
  order: PortOrder,
  venueId: ExecutionVenueId,
): void {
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
  bus.emit("fill", fillEvent);
  bus.emit("executionUpdated", { reason: "fill", symbol: symbolUpper });
  bus.emit("decisionMark", {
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

export function upsertConfiguredVenue(
  vaultDb: NodeSqliteDatabase,
  vault: LocalSecretVault,
  input: {
    venueId: Exclude<ExecutionVenueId, "simulator">;
    credentials: Record<string, string>;
    acknowledgeLiveTrading?: string;
    activate?: boolean;
  },
  priceLookup: (sym: string) => number | undefined,
) {
  const cleanCreds: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.credentials)) {
    if (typeof v === "string" && v.trim()) cleanCreds[k] = v.trim();
  }
  const port = buildExternalVenuePort({
    venueId: input.venueId,
    credentials: cleanCreds,
    acknowledgeLiveTrading: input.acknowledgeLiveTrading,
    priceLookup,
  });
  const now = new Date().toISOString();
  vaultDb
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
    .run(input.venueId, vault.encryptJson(cleanCreds), input.acknowledgeLiveTrading ?? null, port.environment, now);
  if (input.activate) {
    vaultDb
      .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("active_venue_id", input.venueId);
  }
  return port;
}

export function buildVenuePortFromVault(
  venueId: Exclude<ExecutionVenueId, "simulator">,
  vaultDb: NodeSqliteDatabase,
  vault: LocalSecretVault,
  priceLookup: (sym: string) => number | undefined,
) {
  const row = vaultDb.prepare("SELECT * FROM execution_venues WHERE venue_id = ?").get<VenueRow>(venueId);
  if (!row) throw new Error(`Execution venue "${venueId}" is not configured yet.`);
  return buildExternalVenuePort({
    venueId,
    credentials: vault.decryptJson(row.credentials_enc),
    acknowledgeLiveTrading: row.ack_live,
    priceLookup,
  });
}

export async function testVenueConnection(
  venueId: ExecutionVenueId,
  vaultDb: NodeSqliteDatabase,
  buildPort: (id: ExecutionVenueId) => {
    environment: string;
    getEquity: () => Promise<PortEquity>;
    listOrders: (opts: { status: "open"; limit: number }) => Promise<PortOrder[]>;
  },
): Promise<{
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
    const port = buildPort(venueId);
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
      vaultDb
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
      vaultDb
        .prepare("UPDATE execution_venues SET last_checked_at = ?, last_error = ? WHERE venue_id = ?")
        .run(new Date().toISOString(), msg, venueId);
    }
    return { ok: false, venueId, latencyMs: Date.now() - t0, error: msg };
  }
}
