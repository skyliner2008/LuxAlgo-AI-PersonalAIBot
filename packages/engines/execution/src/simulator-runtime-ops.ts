import { openSqlite, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import type { PortOrderRequest } from "@luxalgo/trade-relay";
import { computeCarryCostUsd, resolveCarryAssetClass } from "./carry-math.js";
import {
  getInstrumentPrecisionSpec,
  normalizeOrderPrecisionWithSpec,
  roundPriceToTickSize,
} from "./instrument-precision.js";
import { evaluateTrailingStopRatchet, type TrailingRatchetAction } from "./trailing-ratchet.js";
import type { PersistedSimSnapshot, SimOrder, SimPosition } from "./simulator-helpers.js";

export interface TrailingRatchetSyncOptions {
  breakevenTriggerR?: number;
  feeBufferBps?: number;
  trailAtrMultiplier?: number;
  stepAtrFraction?: number;
  tickSize?: number | null;
}

export interface TrailingRatchetSyncResult {
  orderId: string;
  symbol: string;
  action: TrailingRatchetAction;
  updated: boolean;
  breakevenLocked: boolean;
  nextStopPrice: number;
  nextHighWaterPrice: number;
  rMultiple: number;
}

export interface SimStoreContext {
  startingEquity: number;
  cash: number;
  lastCarryAtMs: number;
  accruedCarryUsd: number;
  hadSaved: boolean;
}

export function initAndLoadSimDb(
  dbPath: string,
  simId: string,
  defaultStartingEquity: number,
  positions: Map<string, SimPosition>,
  orders: Map<string, SimOrder>,
  byClientId: Map<string, string>,
  prices: Map<string, number>,
  anchors: Map<string, { time: number; price: number }[]>,
): { db: NodeSqliteDatabase; state: SimStoreContext } {
  const db: NodeSqliteDatabase = openSqlite(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulator_state (
      id TEXT PRIMARY KEY,
      snapshot_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const state: SimStoreContext = {
    startingEquity: defaultStartingEquity,
    cash: defaultStartingEquity,
    lastCarryAtMs: 0,
    accruedCarryUsd: 0,
    hadSaved: false,
  };
  const saved = db
    .prepare("SELECT snapshot_json FROM simulator_state WHERE id = ?")
    .get<{ snapshot_json: string }>(simId);
  if (saved?.snapshot_json) {
    state.hadSaved = true;
    try {
      const parsed = JSON.parse(saved.snapshot_json) as PersistedSimSnapshot;
      if (typeof parsed.startingEquity === "number") state.startingEquity = parsed.startingEquity;
      if (typeof parsed.cash === "number") state.cash = parsed.cash;
      for (const [k, v] of parsed.positions ?? []) positions.set(k, v);
      for (const [k, v] of parsed.orders ?? []) orders.set(k, v);
      for (const [k, v] of parsed.byClientId ?? []) byClientId.set(k, v);
      for (const [k, v] of parsed.prices ?? []) prices.set(k, v);
      for (const [k, v] of parsed.anchors ?? []) anchors.set(k, v);
      if (typeof parsed.lastCarryAtMs === "number" && Number.isFinite(parsed.lastCarryAtMs)) {
        state.lastCarryAtMs = parsed.lastCarryAtMs;
      }
      if (typeof parsed.accruedCarryUsd === "number" && Number.isFinite(parsed.accruedCarryUsd)) {
        state.accruedCarryUsd = parsed.accruedCarryUsd;
      }
    } catch {
      // Ignore corrupt snapshot and fall back to fresh equity
    }
  }
  return { db, state };
}

export function validateAndNormalizeSimOrder(
  request: PortOrderRequest,
  price: number,
  enableInstrumentPrecision?: boolean,
): PortOrderRequest {
  if ((request.type === "limit" || request.type === "stop_limit") && !(request.limitPrice! > 0)) {
    throw new Error(`simulator: ${request.type} orders need a positive limitPrice`);
  }
  if ((request.type === "stop" || request.type === "stop_limit") && !(request.stopPrice! > 0)) {
    throw new Error(`simulator: ${request.type} orders need a positive stopPrice`);
  }
  if (request.type === "trailing_stop" && !(request.trailAmount! > 0) && !(request.trailPercent! > 0)) {
    throw new Error("simulator: trailing_stop orders need trailAmount or trailPercent");
  }
  if ((request.quantity === undefined) === (request.notional === undefined)) {
    throw new Error("simulator: provide exactly one of quantity or notional");
  }
  if (request.notional !== undefined && request.type !== "market") {
    throw new Error("simulator: notional sizing is only supported for market orders");
  }
  if (!enableInstrumentPrecision) return request;

  const spec = getInstrumentPrecisionSpec(resolveCarryAssetClass(request.symbol));
  const refPrice = request.limitPrice ?? request.stopPrice ?? price;
  const rawQty = request.quantity ?? (request.notional !== undefined ? request.notional / refPrice : 0);
  const prec = normalizeOrderPrecisionWithSpec(spec, rawQty, refPrice);
  if (!prec.allowed) {
    throw new Error(
      `simulator: ${prec.reason} (${request.symbol}: qty=${prec.roundedQuantity}, notional=$${prec.notionalUsd.toFixed(2)}, min=$${prec.spec.minNotionalUsd.toFixed(2)})`,
    );
  }
  const { notional: _dropNotional, ...restReq } = request;
  return {
    ...restReq,
    quantity: prec.roundedQuantity,
    ...(request.limitPrice !== undefined ? { limitPrice: roundPriceToTickSize(request.limitPrice, spec) } : {}),
    ...(request.stopPrice !== undefined ? { stopPrice: roundPriceToTickSize(request.stopPrice, spec) } : {}),
  };
}

export function computeSimCarryDelta(
  positions: Map<string, SimPosition>,
  prices: Map<string, number>,
  fromMs: number,
  toMs: number,
): number {
  let totalCashDelta = 0;
  for (const [symbol, pos] of positions.entries()) {
    if (!Number.isFinite(pos.quantity) || Math.abs(pos.quantity) <= 1e-8) continue;
    const markPx = prices.get(symbol) ?? pos.avgEntryPrice;
    const notional = Math.abs(pos.quantity) * markPx;
    const res = computeCarryCostUsd({
      symbol,
      side: pos.quantity >= 0 ? "buy" : "sell",
      notionalUsd: notional,
      fromMs,
      toMs,
    });
    totalCashDelta += res.signedCashDeltaUsd;
  }
  return totalCashDelta;
}

export function applySimTrailingRatchet(params: {
  symbol: string;
  atrValue: number;
  prices: Map<string, number>;
  positions: Map<string, SimPosition>;
  orders: Map<string, SimOrder>;
  ratchetOptions?: TrailingRatchetSyncOptions;
  syncParentLegs: (order: SimOrder) => void;
}): { results: TrailingRatchetSyncResult[]; dirty: boolean } {
  const { symbol, atrValue, prices, positions, orders, ratchetOptions, syncParentLegs } = params;
  const results: TrailingRatchetSyncResult[] = [];
  const currentPrice = prices.get(symbol);
  if (currentPrice === undefined || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return { results, dirty: false };
  }
  const pos = positions.get(symbol);
  let dirty = false;
  for (const order of orders.values()) {
    if (order.symbol !== symbol) continue;
    if (order.status !== "open" && order.status !== "pending") continue;
    if (order.type !== "stop" && order.type !== "stop_limit") continue;
    const currentStop = order.stopPrice;
    if (currentStop === undefined || !Number.isFinite(currentStop) || currentStop <= 0) continue;
    const entryPrice = order.ratchetEntryPrice ?? pos?.avgEntryPrice;
    if (entryPrice === undefined || !Number.isFinite(entryPrice) || entryPrice <= 0) continue;
    const isLongPos = order.side === "sell";
    const initialStop = order.initialStopPrice ?? currentStop;
    const highWater = order.ratchetHighWater ?? entryPrice;
    if (order.initialStopPrice === undefined) {
      order.initialStopPrice = initialStop;
      dirty = true;
    }
    if (order.ratchetEntryPrice === undefined) {
      order.ratchetEntryPrice = entryPrice;
      dirty = true;
    }
    const res = evaluateTrailingStopRatchet({
      side: isLongPos ? "long" : "short",
      entryPrice,
      initialStopPrice: initialStop,
      currentStopPrice: currentStop,
      highWaterPrice: highWater,
      currentPrice,
      atrValue,
      ...(ratchetOptions?.breakevenTriggerR !== undefined ? { breakevenTriggerR: ratchetOptions.breakevenTriggerR } : {}),
      ...(ratchetOptions?.feeBufferBps !== undefined ? { feeBufferBps: ratchetOptions.feeBufferBps } : {}),
      ...(ratchetOptions?.trailAtrMultiplier !== undefined ? { trailAtrMultiplier: ratchetOptions.trailAtrMultiplier } : {}),
      ...(ratchetOptions?.stepAtrFraction !== undefined ? { stepAtrFraction: ratchetOptions.stepAtrFraction } : {}),
      ...(ratchetOptions?.tickSize !== undefined ? { tickSize: ratchetOptions.tickSize } : {}),
    });
    if (Math.abs(res.nextHighWaterPrice - highWater) > 1e-12) {
      order.ratchetHighWater = res.nextHighWaterPrice;
      dirty = true;
    } else if (order.ratchetHighWater === undefined) {
      order.ratchetHighWater = res.nextHighWaterPrice;
      dirty = true;
    }
    if (res.updated) {
      // Strict monotonic non-widening guard before mutating OCO SL & syncing parent bracket legs.
      const monotonicStop = isLongPos
        ? Math.max(currentStop, res.nextStopPrice)
        : Math.min(currentStop, res.nextStopPrice);
      order.stopPrice = monotonicStop;
      syncParentLegs(order);
      dirty = true;
    }
    results.push({
      orderId: order.id,
      symbol: order.symbol,
      action: res.action,
      updated: res.updated,
      breakevenLocked: res.breakevenLocked,
      nextStopPrice: order.stopPrice ?? currentStop,
      nextHighWaterPrice: res.nextHighWaterPrice,
      rMultiple: res.rMultiple,
    });
  }
  return { results, dirty };
}
