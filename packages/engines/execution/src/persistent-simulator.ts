import { randomUUID } from "node:crypto";
import {
  simulatedBars,
  type BracketSpec,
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
};

interface SimPosition {
  quantity: number;
  avgEntryPrice: number;
}

type SimOrder = PortOrder & {
  timeInForce: string;
  watermark?: number;
  trailAmount?: number;
  trailPercent?: number;
  ocoSiblingId?: string;
  ocoCancelIds?: string[];
  runnerStopOrderId?: string;
  runnerQty?: number;
  runnerBeStopPrice?: number;
  parentId?: string;
  bracketSpec?: BracketSpec | undefined;
};

interface PersistedSimSnapshot {
  startingEquity: number;
  cash: number;
  positions: Array<[string, SimPosition]>;
  orders: Array<[string, SimOrder]>;
  byClientId: Array<[string, string]>;
  prices: Array<[string, number]>;
  anchors: Array<[string, PriceAnchor[]]>;
  lastCarryAtMs?: number;
  accruedCarryUsd?: number;
}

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

export type PersistentSimulatorPort = SimulatorPort & {
  reset: (newStartingEquity?: number) => void;
  getStartingEquity: () => number;
  modifyOrder: (orderId: string, patch: ModifyOrderPatch) => PortOrder;
  getRawOrderMeta: (orderId: string) => { parentId?: string; ocoSiblingId?: string } | undefined;
  applyCarryCosts: (nowMs: number, seedFromMs?: number) => number;
  getCarryAccruedUsd: () => number;
  closeDb: () => void;
};

const CAPABILITIES: PortCapabilities = {
  orderTypes: ["market", "limit", "stop", "stop_limit", "trailing_stop"],
  brackets: true,
  trailing: true,
  notionalMarket: true,
  fractional: true,
};

const MAX_ANCHORS_PER_SYMBOL = 600;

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
    const trimmedAnchors: Array<[string, PriceAnchor[]]> = [];
    for (const [sym, list] of anchors.entries()) {
      trimmedAnchors.push([sym, list.slice(-MAX_ANCHORS_PER_SYMBOL)]);
    }
    const openOrders: Array<[string, SimOrder]> = [];
    const closedOrders: Array<[string, SimOrder]> = [];
    for (const entry of orders.entries()) {
      const status = entry[1].status;
      if (status === "open" || status === "pending") openOrders.push(entry);
      else closedOrders.push(entry);
    }
    // Always retain EVERY live open/pending order (prevents silently dropping older GTC OCO/SL legs
    // once historical closed fills pass 1,000), plus the latest 1,000 closed orders.
    const persistedOrders = [...closedOrders.slice(-1000), ...openOrders];
    const persistedOrderIds = new Set(persistedOrders.map(([id]) => id));
    const persistedClientIds: Array<[string, string]> = [];
    const seenClientIds = new Set<string>();
    for (const [, ord] of persistedOrders) {
      if (ord.clientOrderId && !seenClientIds.has(ord.clientOrderId)) {
        seenClientIds.add(ord.clientOrderId);
        persistedClientIds.push([ord.clientOrderId, ord.id]);
      }
    }
    for (const [cid, oid] of byClientId.entries()) {
      if (persistedOrderIds.has(oid) && !seenClientIds.has(cid)) {
        seenClientIds.add(cid);
        persistedClientIds.push([cid, oid]);
      }
    }
    const snapshot: PersistedSimSnapshot = {
      startingEquity,
      cash,
      positions: [...positions.entries()],
      orders: persistedOrders,
      byClientId: persistedClientIds,
      prices: [...prices.entries()],
      anchors: trimmedAnchors,
      lastCarryAtMs,
      accruedCarryUsd,
    };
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

  const publicOrder = (order: SimOrder): PortOrder => {
    const {
      timeInForce: _t,
      watermark: _w,
      trailAmount: _ta,
      trailPercent: _tp,
      ocoSiblingId: _o,
      parentId: _p,
      bracketSpec: _b,
      ...pub
    } = order;
    return structuredClone(pub);
  };

  const syncParentLegs = (order: SimOrder): void => {
    if (!order.parentId) return;
    const parent = orders.get(order.parentId);
    if (!parent?.legs) return;
    parent.legs = parent.legs.map((leg) => (leg.id === order.id ? publicOrder(order) : leg));
  };

  // Boot crash-recovery reconciliation: restore missing clientOrderId indexes and cancel
  // orphaned open child bracket legs left behind when a symbol already went flat.
  if (saved?.snapshot_json) {
    let healed = false;
    for (const order of orders.values()) {
      if (order.clientOrderId && !byClientId.has(order.clientOrderId)) {
        byClientId.set(order.clientOrderId, order.id);
        healed = true;
      }
      if (
        order.parentId !== undefined &&
        (order.status === "open" || order.status === "pending") &&
        !positions.has(order.symbol)
      ) {
        order.status = "canceled";
        syncParentLegs(order);
        healed = true;
      }
    }
    if (healed) persist();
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

  type MakeRequest = Omit<PortOrderRequest, "clientOrderId" | "timeInForce"> & {
    clientOrderId?: string;
    timeInForce: string;
  };

  const makeOrder = (request: MakeRequest, parentId?: string): SimOrder => {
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

  const spawnBracketLegs = (parent: SimOrder): void => {
    if (!parent.bracketSpec) return;
    const spec = parent.bracketSpec;
    parent.bracketSpec = undefined;
    const exitSide = parent.side === "buy" ? "sell" : "buy";
    const quantity = parent.filledQuantity;
    const entryRef = parent.filledAvgPrice ?? prices.get(parent.symbol) ?? options.defaultFillPrice;
    const legs: SimOrder[] = [];

    if (
      options.enablePartialTp1Runner &&
      spec.takeProfitPrice !== undefined &&
      spec.stopLossPrice !== undefined &&
      entryRef > 0
    ) {
      const [tp1Qty, runnerQty] = splitQuantityForPartialTp(quantity, PARTIAL_TP_FRACTION);
      if (tp1Qty > 1e-8 && runnerQty > 1e-8) {
        const tp1Price = Number(
          computePartialTp1Level(parent.side, entryRef, spec.takeProfitPrice, PARTIAL_TP_FRACTION).toFixed(8),
        );
        const beStopPrice = Number(
          computeBreakevenRunnerStop(parent.side, entryRef, BREAKEVEN_RUNNER_BUFFER_BPS).toFixed(8),
        );
        const tp1Leg = makeOrder(
          {
            symbol: parent.symbol,
            side: exitSide,
            type: "limit",
            quantity: tp1Qty,
            limitPrice: tp1Price,
            timeInForce: "gtc",
            clientOrderId: `${parent.clientOrderId ?? parent.id}:tp1`,
          },
          parent.id,
        );
        const tp2Leg = makeOrder(
          {
            symbol: parent.symbol,
            side: exitSide,
            type: "limit",
            quantity: runnerQty,
            limitPrice: spec.takeProfitPrice,
            timeInForce: "gtc",
            clientOrderId: `${parent.clientOrderId ?? parent.id}:tp2`,
          },
          parent.id,
        );
        const slLeg = makeOrder(
          {
            symbol: parent.symbol,
            side: exitSide,
            type: spec.stopLossLimitPrice !== undefined ? "stop_limit" : "stop",
            quantity,
            stopPrice: spec.stopLossPrice,
            ...(spec.stopLossLimitPrice !== undefined ? { limitPrice: spec.stopLossLimitPrice } : {}),
            timeInForce: "gtc",
            clientOrderId: `${parent.clientOrderId ?? parent.id}:sl`,
          },
          parent.id,
        );
        tp1Leg.runnerStopOrderId = slLeg.id;
        tp1Leg.runnerQty = runnerQty;
        tp1Leg.runnerBeStopPrice = beStopPrice;
        tp2Leg.ocoSiblingId = slLeg.id;
        slLeg.ocoSiblingId = tp2Leg.id;
        slLeg.ocoCancelIds = [tp1Leg.id, tp2Leg.id];
        legs.push(tp1Leg, tp2Leg, slLeg);
        parent.legs = legs.map(publicOrder);
        return;
      }
    }

    if (spec.takeProfitPrice !== undefined) {
      legs.push(
        makeOrder(
          {
            symbol: parent.symbol,
            side: exitSide,
            type: "limit",
            quantity,
            limitPrice: spec.takeProfitPrice,
            timeInForce: "gtc",
            clientOrderId: `${parent.clientOrderId ?? parent.id}:tp`,
          },
          parent.id,
        ),
      );
    }
    if (spec.stopLossPrice !== undefined) {
      legs.push(
        makeOrder(
          {
            symbol: parent.symbol,
            side: exitSide,
            type: spec.stopLossLimitPrice !== undefined ? "stop_limit" : "stop",
            quantity,
            stopPrice: spec.stopLossPrice,
            ...(spec.stopLossLimitPrice !== undefined ? { limitPrice: spec.stopLossLimitPrice } : {}),
            timeInForce: "gtc",
            clientOrderId: `${parent.clientOrderId ?? parent.id}:sl`,
          },
          parent.id,
        ),
      );
    }
    if (legs.length === 2) {
      legs[0]!.ocoSiblingId = legs[1]!.id;
      legs[1]!.ocoSiblingId = legs[0]!.id;
    }
    parent.legs = legs.map(publicOrder);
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

    if (order.ocoSiblingId) {
      const sibling = orders.get(order.ocoSiblingId);
      if (sibling && (sibling.status === "open" || sibling.status === "pending")) {
        sibling.status = "canceled";
        syncParentLegs(sibling);
      }
    }
    if (order.ocoCancelIds && order.ocoCancelIds.length > 0) {
      for (const cancelId of order.ocoCancelIds) {
        const target = orders.get(cancelId);
        if (target && (target.status === "open" || target.status === "pending")) {
          target.status = "canceled";
          syncParentLegs(target);
        }
      }
    }
    if (order.runnerStopOrderId) {
      const slOrder = orders.get(order.runnerStopOrderId);
      if (slOrder && (slOrder.status === "open" || slOrder.status === "pending")) {
        if (order.runnerQty !== undefined && order.runnerQty > 0) {
          slOrder.quantity = order.runnerQty;
        }
        if (order.runnerBeStopPrice !== undefined && order.runnerBeStopPrice > 0) {
          const prevStop = slOrder.stopPrice;
          if (slOrder.side === "sell") {
            slOrder.stopPrice = prevStop !== undefined ? Math.max(prevStop, order.runnerBeStopPrice) : order.runnerBeStopPrice;
          } else {
            slOrder.stopPrice = prevStop !== undefined ? Math.min(prevStop, order.runnerBeStopPrice) : order.runnerBeStopPrice;
          }
        }
        // Once TP1 fills, SL only guards the remaining runner alongside TP2
        slOrder.ocoCancelIds = slOrder.ocoSiblingId ? [slOrder.ocoSiblingId] : undefined;
        syncParentLegs(slOrder);
      }
    }
    // If a manual close/reversal flattened the symbol, cancel any remaining open child bracket legs
    // immediately so they can never phantom-fill on a flat account after ticks or restart.
    if (wentFlat) {
      for (const candidate of orders.values()) {
        if (
          candidate.id !== order.id &&
          candidate.parentId !== undefined &&
          candidate.symbol === order.symbol &&
          (candidate.status === "open" || candidate.status === "pending")
        ) {
          candidate.status = "canceled";
          syncParentLegs(candidate);
        }
      }
    }
    syncParentLegs(order);
    spawnBracketLegs(order);
    persist();
    options.onFill?.(publicOrder(order));
  };

  const fillPriceAt = (order: SimOrder, price: number): number | undefined => {
    const withSlip = (px: number): number =>
      options.enableLiquiditySlippage
        ? applySlippageToFillPrice(px, order.side, resolveAssetSlippageBps(order.symbol))
        : px;
    switch (order.type) {
      case "market":
        return withSlip(price);
      case "limit": {
        const limit = order.limitPrice!;
        if (order.side === "buy" ? price <= limit : price >= limit) return price;
        return undefined;
      }
      case "stop": {
        const stop = order.stopPrice!;
        if (order.side === "buy" ? price >= stop : price <= stop) return withSlip(price);
        return undefined;
      }
      case "stop_limit": {
        const stop = order.stopPrice!;
        const limit = order.limitPrice!;
        const triggered = order.side === "buy" ? price >= stop : price <= stop;
        if (!triggered) return undefined;
        if (order.side === "buy" ? price <= limit : price >= limit) return price;
        return undefined;
      }
      case "trailing_stop": {
        if (order.watermark === undefined) order.watermark = price;
        order.watermark = order.side === "sell" ? Math.max(order.watermark, price) : Math.min(order.watermark, price);
        const distance = order.trailAmount ?? (order.watermark * (order.trailPercent ?? 0)) / 100;
        const stop = order.side === "sell" ? order.watermark - distance : order.watermark + distance;
        order.stopPrice = Number(stop.toFixed(8));
        if (order.side === "sell" ? price <= stop : price >= stop) return withSlip(price);
        return undefined;
      }
    }
  };

  const sweep = (symbol: string, price: number): PortOrder[] => {
    const filled: PortOrder[] = [];
    for (const order of orders.values()) {
      if (order.symbol !== symbol || order.status !== "open") continue;
      const fillPrice = fillPriceAt(order, price);
      if (fillPrice !== undefined) {
        applyFill(order, fillPrice);
        filled.push(publicOrder(order));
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
      if (existingId) return publicOrder(orders.get(existingId)!);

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
      return publicOrder(order);
    },

    getOrder: async (orderId) => {
      const order = orders.get(orderId);
      if (!order) throw new Error(`simulator: no order ${orderId}`);
      return publicOrder(order);
    },

    listOrders: async (listOptions) => {
      const status = listOptions?.status ?? "open";
      const all = [...orders.values()].reverse();
      const matching = all.filter((order) =>
        status === "all" ? true : status === "open" ? order.status === "open" : order.status !== "open",
      );
      return matching.slice(0, listOptions?.limit ?? 100).map(publicOrder);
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
      let changed = false;
      if (patch.limitPrice !== undefined) {
        if (!Number.isFinite(patch.limitPrice) || patch.limitPrice <= 0) {
          throw new Error("simulator: limitPrice must be a positive finite number");
        }
        if (order.type !== "limit" && order.type !== "stop_limit") {
          throw new Error(`simulator: ${order.type} order does not accept limitPrice`);
        }
        order.limitPrice = options.enableInstrumentPrecision
          ? roundPriceToTick(order.symbol, patch.limitPrice)
          : Number(patch.limitPrice.toFixed(8));
        changed = true;
      }
      if (patch.stopPrice !== undefined) {
        if (!Number.isFinite(patch.stopPrice) || patch.stopPrice <= 0) {
          throw new Error("simulator: stopPrice must be a positive finite number");
        }
        if (order.type !== "stop" && order.type !== "stop_limit" && order.type !== "trailing_stop") {
          throw new Error(`simulator: ${order.type} order does not accept stopPrice`);
        }
        order.stopPrice = options.enableInstrumentPrecision
          ? roundPriceToTick(order.symbol, patch.stopPrice)
          : Number(patch.stopPrice.toFixed(8));
        changed = true;
      }
      if (patch.quantity !== undefined) {
        if (!Number.isFinite(patch.quantity) || patch.quantity <= 0) {
          throw new Error("simulator: quantity must be a positive finite number");
        }
        if (options.enableInstrumentPrecision) {
          const refPx = order.limitPrice ?? order.stopPrice ?? prices.get(order.symbol) ?? options.defaultFillPrice;
          const prec = normalizeOrderPrecision(order.symbol, patch.quantity, refPx);
          if (!prec.allowed) {
            throw new Error(`simulator: ${prec.reason} (${order.symbol}: qty=${prec.roundedQuantity}, notional=$${prec.notionalUsd.toFixed(2)})`);
          }
          order.quantity = prec.roundedQuantity;
        } else {
          order.quantity = Number(patch.quantity.toFixed(8));
        }
        changed = true;
      }
      if (!changed) {
        throw new Error("simulator: provide at least one of limitPrice, stopPrice, or quantity");
      }
      syncParentLegs(order);
      persist();
      return publicOrder(order);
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
