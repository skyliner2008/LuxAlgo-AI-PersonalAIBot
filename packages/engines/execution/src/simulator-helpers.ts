/**
 * Pure state/order helper delegates extracted from `persistent-simulator.ts`
 * (Wave 69, Cycle 405) to keep simulator orchestration concise (`< 700` lines)
 * with zero API or behavior changes.
 */
import type {
  BracketSpec,
  PortOrder,
  PortOrderRequest,
  PriceAnchor,
} from "@luxalgo/trade-relay";
import {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  PARTIAL_TP_FRACTION,
  applySlippageToFillPrice,
  computeBreakevenRunnerStop,
  computePartialTp1Level,
  resolveAssetSlippageBps,
  splitQuantityForPartialTp,
} from "./bracket-math.js";
import { resolveCarryAssetClass } from "./carry-math.js";
import {
  getInstrumentPrecisionSpec,
  normalizeOrderPrecisionWithSpec,
  roundPriceToTickSize,
} from "./instrument-precision.js";

export const MAX_ANCHORS_PER_SYMBOL = 600;

export interface SimPosition {
  quantity: number;
  avgEntryPrice: number;
}

export type SimOrder = PortOrder & {
  timeInForce: string;
  watermark?: number;
  trailAmount?: number;
  trailPercent?: number;
  ocoSiblingId?: string;
  ocoCancelIds?: string[];
  runnerStopOrderId?: string;
  runnerQty?: number;
  runnerBeStopPrice?: number;
  initialStopPrice?: number;
  ratchetEntryPrice?: number;
  ratchetHighWater?: number;
  parentId?: string;
  bracketSpec?: BracketSpec | undefined;
};

export interface PersistedSimSnapshot {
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

export type MakeSimOrderRequest = Omit<PortOrderRequest, "clientOrderId" | "timeInForce"> & {
  clientOrderId?: string;
  timeInForce: string;
};

export interface ModifyOrderPatchInput {
  limitPrice?: number;
  stopPrice?: number;
  quantity?: number;
}

export function publicSimOrder(order: SimOrder): PortOrder {
  const {
    timeInForce: _t,
    watermark: _w,
    trailAmount: _ta,
    trailPercent: _tp,
    ocoSiblingId: _o,
    initialStopPrice: _isp,
    ratchetEntryPrice: _rep,
    ratchetHighWater: _rhw,
    parentId: _p,
    bracketSpec: _b,
    ...pub
  } = order;
  return structuredClone(pub);
}

export function syncSimParentLegs(orders: Map<string, SimOrder>, order: SimOrder): void {
  if (!order.parentId) return;
  const parent = orders.get(order.parentId);
  if (!parent?.legs) return;
  parent.legs = parent.legs.map((leg) => (leg.id === order.id ? publicSimOrder(order) : leg));
}

export function buildPersistedSimSnapshot(params: {
  startingEquity: number;
  cash: number;
  positions: Map<string, SimPosition>;
  orders: Map<string, SimOrder>;
  byClientId: Map<string, string>;
  prices: Map<string, number>;
  anchors: Map<string, PriceAnchor[]>;
  lastCarryAtMs: number;
  accruedCarryUsd: number;
}): PersistedSimSnapshot {
  const trimmedAnchors: Array<[string, PriceAnchor[]]> = [];
  for (const [sym, list] of params.anchors.entries()) {
    trimmedAnchors.push([sym, list.slice(-MAX_ANCHORS_PER_SYMBOL)]);
  }
  const openOrders: Array<[string, SimOrder]> = [];
  const closedOrders: Array<[string, SimOrder]> = [];
  for (const entry of params.orders.entries()) {
    const status = entry[1].status;
    if (status === "open" || status === "pending") openOrders.push(entry);
    else closedOrders.push(entry);
  }
  // Always retain EVERY live open/pending order plus the latest 1,000 closed orders.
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
  for (const [cid, oid] of params.byClientId.entries()) {
    if (persistedOrderIds.has(oid) && !seenClientIds.has(cid)) {
      seenClientIds.add(cid);
      persistedClientIds.push([cid, oid]);
    }
  }
  return {
    startingEquity: params.startingEquity,
    cash: params.cash,
    positions: [...params.positions.entries()],
    orders: persistedOrders,
    byClientId: persistedClientIds,
    prices: [...params.prices.entries()],
    anchors: trimmedAnchors,
    lastCarryAtMs: params.lastCarryAtMs,
    accruedCarryUsd: params.accruedCarryUsd,
  };
}

/**
 * Boot crash-recovery reconciliation: restores missing `clientOrderId` indexes and
 * cancels orphaned open child bracket legs when a symbol already went flat.
 */
export function healSimBootState(
  orders: Map<string, SimOrder>,
  byClientId: Map<string, string>,
  positions: Map<string, SimPosition>,
): boolean {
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
      syncSimParentLegs(orders, order);
      healed = true;
    }
  }
  return healed;
}

export function computeSimFillPriceAt(
  order: SimOrder,
  price: number,
  enableLiquiditySlippage?: boolean,
): number | undefined {
  const withSlip = (px: number): number =>
    enableLiquiditySlippage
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
}

export function reconcileOcoAndRunnerLegs(
  orders: Map<string, SimOrder>,
  order: SimOrder,
  wentFlat: boolean,
): void {
  if (order.ocoSiblingId) {
    const sibling = orders.get(order.ocoSiblingId);
    if (sibling && (sibling.status === "open" || sibling.status === "pending")) {
      sibling.status = "canceled";
      syncSimParentLegs(orders, sibling);
    }
  }
  if (order.ocoCancelIds && order.ocoCancelIds.length > 0) {
    for (const cancelId of order.ocoCancelIds) {
      const target = orders.get(cancelId);
      if (target && (target.status === "open" || target.status === "pending")) {
        target.status = "canceled";
        syncSimParentLegs(orders, target);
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
      syncSimParentLegs(orders, slOrder);
    }
  }
  if (wentFlat) {
    for (const candidate of orders.values()) {
      if (
        candidate.id !== order.id &&
        candidate.parentId !== undefined &&
        candidate.symbol === order.symbol &&
        (candidate.status === "open" || candidate.status === "pending")
      ) {
        candidate.status = "canceled";
        syncSimParentLegs(orders, candidate);
      }
    }
  }
}

export function spawnSimBracketLegs(params: {
  parent: SimOrder;
  prices: Map<string, number>;
  defaultFillPrice: number;
  enablePartialTp1Runner?: boolean;
  makeOrder: (req: MakeSimOrderRequest, parentId?: string) => SimOrder;
}): void {
  const { parent, prices, defaultFillPrice, enablePartialTp1Runner, makeOrder } = params;
  if (!parent.bracketSpec) return;
  const spec = parent.bracketSpec;
  parent.bracketSpec = undefined;
  const exitSide = parent.side === "buy" ? "sell" : "buy";
  const quantity = parent.filledQuantity;
  const entryRef = parent.filledAvgPrice ?? prices.get(parent.symbol) ?? defaultFillPrice;
  const legs: SimOrder[] = [];

  if (
    enablePartialTp1Runner &&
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
      slLeg.initialStopPrice = spec.stopLossPrice;
      slLeg.ratchetEntryPrice = entryRef;
      slLeg.ratchetHighWater = entryRef;
      legs.push(tp1Leg, tp2Leg, slLeg);
      parent.legs = legs.map(publicSimOrder);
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
    slLeg.initialStopPrice = spec.stopLossPrice;
    slLeg.ratchetEntryPrice = entryRef;
    slLeg.ratchetHighWater = entryRef;
    legs.push(slLeg);
  }
  if (legs.length === 2) {
    legs[0]!.ocoSiblingId = legs[1]!.id;
    legs[1]!.ocoSiblingId = legs[0]!.id;
  }
  parent.legs = legs.map(publicSimOrder);
}

export function validateAndApplyOrderPatch(params: {
  order: SimOrder;
  patch: ModifyOrderPatchInput;
  prices: Map<string, number>;
  defaultFillPrice: number;
  enableInstrumentPrecision?: boolean;
}): void {
  const { order, patch, prices, defaultFillPrice, enableInstrumentPrecision } = params;
  const spec = getInstrumentPrecisionSpec(resolveCarryAssetClass(order.symbol));
  let changed = false;
  if (patch.limitPrice !== undefined) {
    if (!Number.isFinite(patch.limitPrice) || patch.limitPrice <= 0) {
      throw new Error("simulator: limitPrice must be a positive finite number");
    }
    if (order.type !== "limit" && order.type !== "stop_limit") {
      throw new Error(`simulator: ${order.type} order does not accept limitPrice`);
    }
    order.limitPrice = enableInstrumentPrecision
      ? roundPriceToTickSize(patch.limitPrice, spec)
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
    order.stopPrice = enableInstrumentPrecision
      ? roundPriceToTickSize(patch.stopPrice, spec)
      : Number(patch.stopPrice.toFixed(8));
    changed = true;
  }
  if (patch.quantity !== undefined) {
    if (!Number.isFinite(patch.quantity) || patch.quantity <= 0) {
      throw new Error("simulator: quantity must be a positive finite number");
    }
    if (enableInstrumentPrecision) {
      const refPx = order.limitPrice ?? order.stopPrice ?? prices.get(order.symbol) ?? defaultFillPrice;
      const prec = normalizeOrderPrecisionWithSpec(spec, patch.quantity, refPx);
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
}
