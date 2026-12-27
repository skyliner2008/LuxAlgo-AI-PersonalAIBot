import { listBrokers, type BrokerInfo } from "@luxalgo/broker-sdk";
import {
  createSdkPort,
  parseConfig,
  type BrokerPort,
  type PortCapabilities,
  type PortPosition,
  type RelayConfig,
  type RiskConfig,
  type SignalRecord,
} from "@luxalgo/trade-relay";
import { createBinanceTestnetPort } from "./binance-port.js";
import type {
  ExecutionVenueId,
  ExecutionVenueView,
  GuardrailsUpdate,
  SubmitOrderInput,
} from "./index.js";
import { maskCredentialRecord } from "./vault.js";

export interface VenueRow {
  venue_id: string;
  credentials_enc: string;
  ack_live: string | null;
  environment: string;
  updated_at: string;
  last_checked_at: string | null;
  last_error: string | null;
}

export const DEFAULT_SYMBOLS = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "NVDA",
  "SPY",
  "AAPL",
  "TSLA",
  "QQQ",
];

export const ENDPOINT_ID = "terminal";

/**
 * Shared broker-port factory for non-simulator venues (used by both
 * `buildPortForVenue` and `configureExecutionVenue` to enforce identical
 * credential and live-acknowledgement validation).
 */
export function buildExternalVenuePort(params: {
  venueId: Exclude<ExecutionVenueId, "simulator">;
  credentials: Record<string, string>;
  acknowledgeLiveTrading?: string | null;
  priceLookup: (symbol: string) => number | undefined;
}): BrokerPort {
  const { venueId, credentials, acknowledgeLiveTrading, priceLookup } = params;
  if (venueId === "alpaca") {
    return createSdkPort({
      id: "alpaca",
      broker: "alpaca",
      credentials: { apiKey: credentials.apiKey ?? "", apiSecret: credentials.apiSecret ?? "" },
      ...(acknowledgeLiveTrading ? { acknowledgeLiveTrading } : {}),
    });
  }
  if (venueId === "tradier-sandbox") {
    return createSdkPort({
      id: "tradier-sandbox",
      broker: "tradier",
      credentials: {
        accessToken: credentials.accessToken ?? "",
        ...(credentials.accountId ? { accountId: credentials.accountId } : {}),
      },
    });
  }
  if (venueId === "binance-testnet") {
    return createBinanceTestnetPort({
      id: "binance-testnet",
      credentials: { apiKey: credentials.apiKey ?? "", apiSecret: credentials.apiSecret ?? "" },
      priceLookup,
    });
  }
  throw new Error(`Unsupported execution venue "${String(venueId)}"`);
}

export function buildRelayConfig(params: {
  savedRiskJson: string | undefined;
  activeVenueId: ExecutionVenueId;
  startingEquity: number;
  currency: string;
}): RelayConfig {
  let savedRisk: Partial<RiskConfig> | undefined;
  if (params.savedRiskJson) {
    try {
      savedRisk = JSON.parse(params.savedRiskJson) as Partial<RiskConfig>;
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
      startingEquity: params.startingEquity,
      defaultFillPrice: 100,
      currency: params.currency,
    },
  ];
  if (params.activeVenueId !== "simulator") {
    // Register the active venue ID as an execute route; actual BrokerPort is injected in buildEngine()
    accounts.push({
      id: params.activeVenueId,
      mode: "execute",
      broker: "simulator",
      startingEquity: params.startingEquity,
      defaultFillPrice: 100,
      currency: params.currency,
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
        account: params.activeVenueId,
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

export function buildExecutionVenueViews(params: {
  activeVenueId: ExecutionVenueId;
  simulatorCapabilities: PortCapabilities;
  savedRows: VenueRow[];
  decryptCredentials: (enc: string) => Record<string, string>;
}): ExecutionVenueView[] {
  const byId = new Map(params.savedRows.map((r) => [r.venue_id, r]));

  const maskRow = (row?: VenueRow): Record<string, string> => {
    if (!row) return {};
    try {
      return maskCredentialRecord(params.decryptCredentials(row.credentials_enc));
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
      active: params.activeVenueId === "simulator",
      configured: true,
      maskedCredentials: {},
      capabilities: params.simulatorCapabilities,
      requiresLiveAcknowledgement: false,
      lastError: null,
    },
    {
      id: "alpaca",
      broker: "alpaca",
      label: "Alpaca Markets (Paper / Live)",
      environment: (alpacaRow?.environment as ExecutionVenueView["environment"]) ?? "paper",
      active: params.activeVenueId === "alpaca",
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
      active: params.activeVenueId === "binance-testnet",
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
      active: params.activeVenueId === "tradier-sandbox",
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

export function buildOrderSubmitPayload(
  input: SubmitOrderInput,
  symbol: string,
  refPrice: number | undefined,
  fallbackSignalId: string,
): Record<string, unknown> {
  return {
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
    signalId: input.signalId ?? fallbackSignalId,
  };
}

export function buildBlockedDecisionSummary(record: SignalRecord): string {
  const failedRules = (record.decisions ?? [])
    .filter((d) => d.outcome === "reject")
    .map((d) => `${d.rule}: ${d.reason ?? "blocked"}`)
    .join("; ");
  return failedRules || record.error || "Rejected by trade-relay safety rails";
}

export function mergeGuardrailsConfig(current: RiskConfig, update: GuardrailsUpdate): RiskConfig {
  const nextMaxPos = {
    ...(current.maxPositionSize ?? {}),
    ...(update.maxPositionNotional !== undefined ? { notional: update.maxPositionNotional } : {}),
    ...(update.maxPositionQuantity !== undefined ? { quantity: update.maxPositionQuantity } : {}),
  };
  return {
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
}

export function computeMarkedPositions(
  rawPositions: PortPosition[],
  priceLookup: (symbol: string) => number | undefined,
): {
  positions: Array<PortPosition & { currentPrice: number; unrealizedPnl: number; unrealizedPnlPct: number }>;
  totalUnrealized: number;
} {
  let totalUnrealized = 0;
  const positions = rawPositions.map((pos) => {
    const avgEntry = pos.averageEntryPrice ?? 0;
    const currentPrice = priceLookup(pos.symbol) ?? avgEntry;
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
  return { positions, totalUnrealized: Number(totalUnrealized.toFixed(2)) };
}

export function buildBrokerCatalog(): Array<
  BrokerInfo & { executionSupported: boolean; mode: "simulator" | "execute-ready" | "watch-only" }
> {
  const execReady = new Set(["alpaca", "binance", "tradier"]);
  return listBrokers().map((b) => ({
    ...b,
    executionSupported: execReady.has(b.id),
    mode: execReady.has(b.id) ? "execute-ready" : "watch-only",
  }));
}
