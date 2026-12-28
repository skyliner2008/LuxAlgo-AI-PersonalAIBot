import { randomUUID } from "node:crypto";
import {
  simulatedBars,
  type PortBar,
  type PortBarRequest,
  type PortCapabilities,
  type PortEquity,
  type PortOrder,
  type PortOrderRequest,
  type PortPosition,
  type PriceAnchor,
  type SimulatorPort,
} from "@luxalgo/trade-relay";
import { openSqlite, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  CRYPTO_FUNDING_BPS_PER_INTERVAL,
  CRYPTO_FUNDING_INTERVAL_MS,
  FX_ROLLOVER_UTC_HOUR,
  FX_SWAP_BPS_PER_NIGHT,
  METALS_SWAP_BPS_PER_NIGHT,
  computeCarryCostUsd,
  countCryptoFundingEvents,
  countOvernightRolloverUnits,
  resolveCarryAssetClass,
  type CarryAssetClass,
  type CarryCostResult,
} from "./carry-math.js";
import {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS,
  DEFAULT_SPREAD_SLIPPAGE_WEIGHT,
  MAX_SCALED_SLIPPAGE_BPS,
  PARTIAL_TP_FRACTION,
  applySlippageToFillPrice,
  computeBreakevenRunnerStop,
  computePartialTp1Level,
  computeScaledSlippage,
  evaluateOrderFillAndTif,
  evaluateQuantizedTrailingStop,
  resolveAssetSlippageBps,
  splitQuantityForPartialTp,
  DEFAULT_OCO_MIN_DISTANCE_BPS, evaluateNonWideningStopReprice, validateOcoBracketInvariant, type OcoBracketLeg, type OcoBracketRejectReason, type OcoBracketValidationResult, type StopRepriceRejectReason, type StopRepriceResult,
  type OrderFillEvaluationResult,
  type OrderFillOrderType,
  type OrderFillStatus,
  type OrderTimeInForce,
  type QuantizedTrailingStopResult,
  type ScaledSlippageResult,
} from "./bracket-math.js";
import {
  TRAILING_RATCHET_DEFAULT_ATR_MULT,
  TRAILING_RATCHET_DEFAULT_BE_TRIGGER_R,
  TRAILING_RATCHET_DEFAULT_FEE_BUFFER_BPS,
  TRAILING_RATCHET_DEFAULT_STEP_ATR_FRACTION,
  evaluateTrailingStopRatchet,
  type TrailingRatchetAction,
  type TrailingStopRatchetInput,
  type TrailingStopRatchetResult,
} from "./trailing-ratchet.js";
import {
  DEFAULT_MIN_NOTIONAL_USD,
  getInstrumentPrecisionSpec,
  normalizeOrderPrecisionWithSpec,
  roundPriceToTickSize,
  roundQuantityToLotStep,
  type InstrumentPrecisionSpec,
  type OrderPrecisionResult,
  type PrecisionAssetClass,
  type PrecisionRejectReason,
} from "./instrument-precision.js";
import {
  MAX_ANCHORS_PER_SYMBOL,
  buildPersistedSimSnapshot,
  computeSimFillPriceAt,
  healSimBootState,
  publicSimOrder,
  reconcileOcoAndRunnerLegs,
  spawnSimBracketLegs,
  syncSimParentLegs,
  validateAndApplyOrderPatch,
  type MakeSimOrderRequest,
  type PersistedSimSnapshot,
  type SimOrder,
  type SimPosition,
} from "./simulator-helpers.js";

export {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  CRYPTO_FUNDING_BPS_PER_INTERVAL,
  CRYPTO_FUNDING_INTERVAL_MS,
  DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS,
  DEFAULT_MIN_NOTIONAL_USD,
  DEFAULT_SPREAD_SLIPPAGE_WEIGHT,
  FX_ROLLOVER_UTC_HOUR,
  FX_SWAP_BPS_PER_NIGHT,
  MAX_SCALED_SLIPPAGE_BPS,
  METALS_SWAP_BPS_PER_NIGHT,
  PARTIAL_TP_FRACTION,
  applySlippageToFillPrice,
  computeBreakevenRunnerStop,
  computeCarryCostUsd,
  computePartialTp1Level,
  computeScaledSlippage,
  countCryptoFundingEvents,
  countOvernightRolloverUnits,
  evaluateOrderFillAndTif,
  evaluateQuantizedTrailingStop,
  getInstrumentPrecisionSpec,
  resolveAssetSlippageBps,
  resolveCarryAssetClass,
  roundPriceToTickSize,
  roundQuantityToLotStep,
  splitQuantityForPartialTp,
  type CarryAssetClass,
  type CarryCostResult,
  DEFAULT_OCO_MIN_DISTANCE_BPS, evaluateNonWideningStopReprice, validateOcoBracketInvariant, type OcoBracketLeg, type OcoBracketRejectReason, type OcoBracketValidationResult, type StopRepriceRejectReason, type StopRepriceResult,
  type OrderFillEvaluationResult,
  type OrderFillOrderType,
  type OrderFillStatus,
  type OrderTimeInForce,
  type ScaledSlippageResult,
  type InstrumentPrecisionSpec,
  type OrderPrecisionResult,
  type PrecisionAssetClass,
  type PrecisionRejectReason,
  type QuantizedTrailingStopResult,
  TRAILING_RATCHET_DEFAULT_ATR_MULT,
  TRAILING_RATCHET_DEFAULT_BE_TRIGGER_R,
  TRAILING_RATCHET_DEFAULT_FEE_BUFFER_BPS,
  TRAILING_RATCHET_DEFAULT_STEP_ATR_FRACTION,
  evaluateTrailingStopRatchet,
  type TrailingRatchetAction,
  type TrailingStopRatchetInput,
  type TrailingStopRatchetResult,
};

export interface PersistentSimulatorOptions {
  id: string;
  dbPath: string;
  startingEquity: number;
  defaultFillPrice: number;
  currency: string;
  /** When true, market/stop/trailing_stop fills apply adverse asset-class liquidity slippage (Crypto 3bp, Metals 2.5bp, FX 1bp, Equity 2bp). */
  enableLiquiditySlippage?: boolean;
  /** When true, bracket orders split TP into 50% TP1 (moves SL to +8bp breakeven on remaining 50%) + 50% TP2 runner. */
  enablePartialTp1Runner?: boolean;
  /** When true, `applyCarryCosts(nowMs)` debits/credits 8h crypto funding & 22:00 UTC triple-Wednesday FX/metals swap. */
  enableCarryCosts?: boolean;
  /** When true, `placeOrder`/`modifyOrder`/`applyFill` enforce deterministic asset-class tick-size, lot-step & `$10` min-notional rounding. */
  enableInstrumentPrecision?: boolean;
  onFill?: (order: PortOrder) => void;
}

/** Resolves asset-class tick-size, lot-step & min-notional spec (exact parity with Mobile `QuantPaperEngine`). */
export function resolveInstrumentPrecision(rawSymbol: string): InstrumentPrecisionSpec {
  return getInstrumentPrecisionSpec(resolveCarryAssetClass(rawSymbol));
}

/** Rounds price to nearest instrument tick using half-up parity with Kotlin. */
export function roundPriceToTick(rawSymbol: string, price: number): number {
  return roundPriceToTickSize(price, resolveInstrumentPrecision(rawSymbol));
}

/** Floors quantity to instrument lot-step with exact IEEE-754 parity with Kotlin. */
export function roundQuantityToLot(rawSymbol: string, quantity: number): number {
  return roundQuantityToLotStep(quantity, resolveInstrumentPrecision(rawSymbol));
}

/** Validates & normalizes order price, quantity, and min-notional before admission. */
export function normalizeOrderPrecision(
  rawSymbol: string,
  rawQuantity: number,
  rawPrice: number,
): OrderPrecisionResult {
  return normalizeOrderPrecisionWithSpec(resolveInstrumentPrecision(rawSymbol), rawQuantity, rawPrice);
}

export interface ModifyOrderPatch {
  limitPrice?: number;
  stopPrice?: number;
  quantity?: number;
}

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

export type PersistentSimulatorPort = SimulatorPort & {
  reset: (newStartingEquity?: number) => void;
  getStartingEquity: () => number;
  modifyOrder: (orderId: string, patch: ModifyOrderPatch) => PortOrder;
  getRawOrderMeta: (orderId: string) => { parentId?: string; ocoSiblingId?: string } | undefined;
  applyCarryCosts: (nowMs: number, seedFromMs?: number) => number;
  getCarryAccruedUsd: () => number;
  applyTrailingRatchet: (
    symbol: string,
    atrValue: number,
    ratchetOptions?: TrailingRatchetSyncOptions,
  ) => TrailingRatchetSyncResult[];
  closeDb: () => void;
};

const CAPABILITIES: PortCapabilities = {
  orderTypes: ["market", "limit", "stop", "stop_limit", "trailing_stop"],
  brackets: true,
  trailing: true,
  notionalMarket: true,
  fractional: true,
};

export function createPersistentSimulator(options: PersistentSimulatorOptions): PersistentSimulatorPort {
  const db: NodeSqliteDatabase = openSqlite(options.dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulator_state (
      id TEXT PRIMARY KEY,
      snapshot_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  let startingEquity = options.startingEquity;
  let cash = options.startingEquity;
  const positions = new Map<string, SimPosition>();
  const orders = new Map<string, SimOrder>();
  const byClientId = new Map<string, string>();
  const prices = new Map<string, number>();
  const anchors = new Map<string, PriceAnchor[]>();
  let lastPricePersistAt = 0;
  let lastCarryAtMs = 0;
  let accruedCarryUsd = 0;

  const persist = (): void => {
    const snapshot = buildPersistedSimSnapshot({
      startingEquity,
      cash,
      positions,
      orders,
      byClientId,
      prices,
      anchors,
      lastCarryAtMs,
      accruedCarryUsd,
    });
    db.prepare(
      `INSERT INTO simulator_state (id, snapshot_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET snapshot_json = excluded.snapshot_json, updated_at = excluded.updated_at`,
    ).run(options.id, JSON.stringify(snapshot), new Date().toISOString());
  };

  // Restore saved state from SQLite on boot so paper positions & brackets survive restarts!
  const saved = db
    .prepare("SELECT snapshot_json FROM simulator_state WHERE id = ?")
    .get<{ snapshot_json: string }>(options.id);
  if (saved?.snapshot_json) {
    try {
      const parsed = JSON.parse(saved.snapshot_json) as PersistedSimSnapshot;
      if (typeof parsed.startingEquity === "number") startingEquity = parsed.startingEquity;
      if (typeof parsed.cash === "number") cash = parsed.cash;
      for (const [k, v] of parsed.positions ?? []) positions.set(k, v);
      for (const [k, v] of parsed.orders ?? []) orders.set(k, v);
      for (const [k, v] of parsed.byClientId ?? []) byClientId.set(k, v);
      for (const [k, v] of parsed.prices ?? []) prices.set(k, v);
      for (const [k, v] of parsed.anchors ?? []) anchors.set(k, v);
      if (typeof parsed.lastCarryAtMs === "number" && Number.isFinite(parsed.lastCarryAtMs)) {
        lastCarryAtMs = parsed.lastCarryAtMs;
      }
      if (typeof parsed.accruedCarryUsd === "number" && Number.isFinite(parsed.accruedCarryUsd)) {
        accruedCarryUsd = parsed.accruedCarryUsd;
      }
    } catch {
      // Ignore corrupt snapshot and fall back to fresh equity
    }
  } else {
    persist();
  }

  const syncParentLegs = (order: SimOrder): void => syncSimParentLegs(orders, order);

  // Boot crash-recovery reconciliation: restore missing clientOrderId indexes and cancel
  // orphaned open child bracket legs left behind when a symbol already went flat.
  if (saved?.snapshot_json && healSimBootState(orders, byClientId, positions)) {
    persist();
  }

  const mark = (symbol: string, price: number): void => {
    prices.set(symbol, price);
    const list = anchors.get(symbol) ?? [];
    list.push({ time: Date.now(), price });
    if (list.length > MAX_ANCHORS_PER_SYMBOL) list.splice(0, list.length - MAX_ANCHORS_PER_SYMBOL);
    anchors.set(symbol, list);
  };

  const priceFor = (symbol: string, reference?: number): number => {
    if (reference !== undefined) mark(symbol, reference);
    return prices.get(symbol) ?? options.defaultFillPrice;
  };

  const makeOrder = (request: MakeSimOrderRequest, parentId?: string): SimOrder => {
    const order: SimOrder = {
      id: randomUUID(),
      ...(request.clientOrderId ? { clientOrderId: request.clientOrderId } : {}),
      symbol: request.symbol,
      side: request.side,
      type: request.type,
      status: "open",
      ...(request.quantity !== undefined ? { quantity: request.quantity } : {}),
      ...(request.notional !== undefined ? { notional: request.notional } : {}),
      ...(request.limitPrice !== undefined ? { limitPrice: request.limitPrice } : {}),
      ...(request.stopPrice !== undefined ? { stopPrice: request.stopPrice } : {}),
      filledQuantity: 0,
      submittedAt: new Date().toISOString(),
      timeInForce: request.timeInForce,
      ...(request.trailAmount !== undefined ? { trailAmount: request.trailAmount } : {}),
      ...(request.trailPercent !== undefined ? { trailPercent: request.trailPercent } : {}),
      ...(parentId ? { parentId } : {}),
    };
    orders.set(order.id, order);
    if (order.clientOrderId) byClientId.set(order.clientOrderId, order.id);
    return order;
  };

  const applyFill = (order: SimOrder, rawFillPrice: number): void => {
    const fillPrice = options.enableInstrumentPrecision
      ? roundPriceToTick(order.symbol, rawFillPrice)
      : rawFillPrice;
    const rawQty = order.quantity ?? (order.notional !== undefined ? order.notional / fillPrice : 0);
    const quantity = options.enableInstrumentPrecision
      ? roundQuantityToLot(order.symbol, rawQty)
      : Number(rawQty.toFixed(8));
    const signed = order.side === "buy" ? quantity : -quantity;
    const existing = positions.get(order.symbol) ?? { quantity: 0, avgEntryPrice: 0 };

    const increasing = existing.quantity === 0 || Math.sign(existing.quantity) === Math.sign(signed);
    const next = existing.quantity + signed;
    if (increasing) {
      const totalCost = existing.avgEntryPrice * Math.abs(existing.quantity) + fillPrice * Math.abs(signed);
      existing.avgEntryPrice = Math.abs(next) > 0 ? totalCost / Math.abs(next) : fillPrice;
    } else if (Math.sign(next) !== Math.sign(existing.quantity) && next !== 0) {
      existing.avgEntryPrice = fillPrice;
    }
    existing.quantity = Number(next.toFixed(8));
    const wentFlat = Math.abs(existing.quantity) < 1e-8;
    if (wentFlat) positions.delete(order.symbol);
    else positions.set(order.symbol, existing);

    cash -= signed * fillPrice;
    if (prices.get(order.symbol) !== fillPrice) mark(order.symbol, fillPrice);
    order.status = "filled";
    order.filledQuantity = quantity;
    order.filledAvgPrice = fillPrice;
    if (order.quantity === undefined) order.quantity = quantity;

    reconcileOcoAndRunnerLegs(orders, order, wentFlat);
    syncParentLegs(order);
    spawnSimBracketLegs({
      parent: order,
      prices,
      defaultFillPrice: options.defaultFillPrice,
      enablePartialTp1Runner: options.enablePartialTp1Runner,
      makeOrder,
    });
    persist();
    options.onFill?.(publicSimOrder(order));
  };

  const fillPriceAt = (order: SimOrder, price: number): number | undefined =>
    computeSimFillPriceAt(order, price, options.enableLiquiditySlippage);

  const sweep = (symbol: string, price: number): PortOrder[] => {
    const filled: PortOrder[] = [];
    for (const order of orders.values()) {
      if (order.symbol !== symbol || order.status !== "open") continue;
      const fillPrice = fillPriceAt(order, price);
      if (fillPrice !== undefined) {
        applyFill(order, fillPrice);
        filled.push(publicSimOrder(order));
      }
    }
    return filled;
  };

  return {
    id: options.id,
    broker: "simulator",
    environment: "simulated",
    capabilities: () => ({ ...CAPABILITIES, orderTypes: [...CAPABILITIES.orderTypes] }),

    placeOrder: async (request) => {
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
      const existingId = byClientId.get(request.clientOrderId);
      if (existingId) return publicSimOrder(orders.get(existingId)!);

      const price = priceFor(request.symbol, request.referencePrice);
      let normalizedReq: PortOrderRequest = request;
      if (options.enableInstrumentPrecision) {
        const refPrice = request.limitPrice ?? request.stopPrice ?? price;
        const rawQty = request.quantity ?? (request.notional !== undefined ? request.notional / refPrice : 0);
        const prec = normalizeOrderPrecision(request.symbol, rawQty, refPrice);
        if (!prec.allowed) {
          throw new Error(
            `simulator: ${prec.reason} (${request.symbol}: qty=${prec.roundedQuantity}, notional=$${prec.notionalUsd.toFixed(2)}, min=$${prec.spec.minNotionalUsd.toFixed(2)})`,
          );
        }
        const { notional: _dropNotional, ...restReq } = request;
        normalizedReq = {
          ...restReq,
          quantity: prec.roundedQuantity,
          ...(request.limitPrice !== undefined ? { limitPrice: roundPriceToTick(request.symbol, request.limitPrice) } : {}),
          ...(request.stopPrice !== undefined ? { stopPrice: roundPriceToTick(request.symbol, request.stopPrice) } : {}),
        };
      }
      const order = makeOrder(normalizedReq);
      if (normalizedReq.bracket) order.bracketSpec = normalizedReq.bracket;

      const fillPrice = fillPriceAt(order, price);
      if (fillPrice !== undefined) {
        applyFill(order, fillPrice);
      } else {
        persist();
      }
      return publicSimOrder(order);
    },

    getOrder: async (orderId) => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      return publicSimOrder(order);
    },

    listOrders: async (listOptions) => {
      const status = listOptions?.status ?? "open";
      const all = [...orders.values()].reverse();
      const matching = all.filter((order) =>
        status === "all" ? true : status === "open" ? order.status === "open" : order.status !== "open",
      );
      return matching.slice(0, listOptions?.limit ?? 100).map(publicSimOrder);
    },

    cancelOrder: async (orderId) => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      if (order.status === "open" || order.status === "pending") {
        order.status = "canceled";
        syncParentLegs(order);
        persist();
      }
    },

    modifyOrder: (orderId: string, patch: ModifyOrderPatch): PortOrder => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      if (order.status !== "open" && order.status !== "pending") {
        throw new Error(`simulator: cannot modify ${order.status} order ${orderId}`);
      }
      validateAndApplyOrderPatch({
        order,
        patch,
        prices,
        defaultFillPrice: options.defaultFillPrice,
        enableInstrumentPrecision: options.enableInstrumentPrecision,
      });
      syncParentLegs(order);
      persist();
      return publicSimOrder(order);
    },

    cancelAllOrders: async () => {
      let count = 0;
      for (const order of orders.values()) {
        if (order.status === "open" || order.status === "pending") {
          order.status = "canceled";
          syncParentLegs(order);
          count += 1;
        }
      }
      if (count > 0) persist();
      return count;
    },

    getPositions: async () =>
      [...positions.entries()].map(([symbol, position]): PortPosition => ({
        symbol,
        quantity: position.quantity,
        marketValue: Number((position.quantity * (prices.get(symbol) ?? position.avgEntryPrice)).toFixed(2)),
        averageEntryPrice: Number(position.avgEntryPrice.toFixed(4)),
      })),

    getEquity: async (): Promise<PortEquity> => {
      let value = cash;
      for (const [symbol, position] of positions) {
        value += position.quantity * (prices.get(symbol) ?? position.avgEntryPrice);
      }
      return {
        equity: Number(value.toFixed(2)),
        currency: options.currency,
        cash: Number(cash.toFixed(2)),
      };
    },

    getTrades: async () =>
      [...orders.values()]
        .filter((order) => order.status === "filled" && order.filledAvgPrice !== undefined && order.filledQuantity > 0)
        .map((order) => ({
          symbol: order.symbol,
          side: order.side,
          quantity: order.filledQuantity,
          price: order.filledAvgPrice!,
          ...(order.submittedAt ? { executedAt: order.submittedAt } : {}),
        })),

    getBars: async (symbol: string, request: PortBarRequest): Promise<PortBar[]> =>
      simulatedBars(symbol, anchors.get(symbol) ?? [], request),

    updatePrice: (symbol, price) => {
      mark(symbol, price);
      const filled = sweep(symbol, price);
      const nowMs = Date.now();
      if (filled.length === 0 && nowMs - lastPricePersistAt > 15_000) {
        lastPricePersistAt = nowMs;
        persist();
      }
      return filled;
    },

    lastPrice: (symbol) => prices.get(symbol),

    reset: (newStartingEquity?: number) => {
      if (newStartingEquity && newStartingEquity > 0) {
        startingEquity = newStartingEquity;
      }
      cash = startingEquity;
      positions.clear();
      orders.clear();
      byClientId.clear();
      lastCarryAtMs = 0;
      accruedCarryUsd = 0;
      persist();
    },

    getStartingEquity: () => startingEquity,

    applyCarryCosts: (nowMs: number, seedFromMs?: number): number => {
      if (!options.enableCarryCosts || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
      const fromMs = lastCarryAtMs > 0 ? lastCarryAtMs : typeof seedFromMs === "number" && Number.isFinite(seedFromMs) && seedFromMs > 0 ? seedFromMs : nowMs;
      if (nowMs <= fromMs) return 0;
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
          toMs: nowMs,
        });
        totalCashDelta += res.signedCashDeltaUsd;
      }
      lastCarryAtMs = nowMs;
      if (Math.abs(totalCashDelta) > 0) {
        cash += totalCashDelta;
        accruedCarryUsd += -totalCashDelta;
      }
      persist();
      return totalCashDelta;
    },

    getCarryAccruedUsd: () => accruedCarryUsd,

    applyTrailingRatchet: (
      symbol: string,
      atrValue: number,
      ratchetOptions?: TrailingRatchetSyncOptions,
    ): TrailingRatchetSyncResult[] => {
      const results: TrailingRatchetSyncResult[] = [];
      const currentPrice = prices.get(symbol);
      if (currentPrice === undefined || !Number.isFinite(currentPrice) || currentPrice <= 0) {
        return results;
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
      if (dirty) persist();
      return results;
    },

    getRawOrderMeta: (orderId: string) => {
      const o = orders.get(orderId);
      if (!o) return undefined;
      return {
        ...(o.parentId ? { parentId: o.parentId } : {}),
        ...(o.ocoSiblingId ? { ocoSiblingId: o.ocoSiblingId } : {}),
      };
    },

    closeDb: () => {
      persist();
      db.close();
    },
  };
}
