/**
 * Pure bracket TP1/runner & liquidity slippage pricing math extracted from `persistent-simulator.ts`.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine`.
 */

import { resolveCarryAssetClass } from "./carry-math.js";

export const PARTIAL_TP_FRACTION = 0.5;
export const BREAKEVEN_RUNNER_BUFFER_BPS = 8.0;

/** Computes TP1 price partway between entry and final TP2 (exact parity with Mobile `QuantPaperEngine`). */
export function computePartialTp1Level(
  side: "buy" | "sell",
  entryPrice: number,
  finalTpPrice: number,
  fraction = PARTIAL_TP_FRACTION,
): number {
  if (!Number.isFinite(entryPrice) || !Number.isFinite(finalTpPrice) || entryPrice <= 0 || finalTpPrice <= 0) {
    return finalTpPrice;
  }
  const f = Math.max(0.05, Math.min(0.95, Number.isFinite(fraction) ? fraction : PARTIAL_TP_FRACTION));
  const raw = entryPrice + (finalTpPrice - entryPrice) * f;
  return side === "buy" ? Math.min(finalTpPrice, raw) : Math.max(finalTpPrice, raw);
}

/** Computes fee-covered breakeven stop for the remaining runner (`+8bp` default; exact parity with Mobile). */
export function computeBreakevenRunnerStop(
  side: "buy" | "sell",
  entryPrice: number,
  feeBufferBps = BREAKEVEN_RUNNER_BUFFER_BPS,
): number {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return entryPrice;
  const bps = Number.isFinite(feeBufferBps) && feeBufferBps >= 0 ? feeBufferBps : BREAKEVEN_RUNNER_BUFFER_BPS;
  const mult = bps / 10_000;
  return side === "buy" ? entryPrice * (1 + mult) : entryPrice * (1 - mult);
}

/** Splits quantity into `[tp1Qty, runnerQty]` rounded to 8dp with zero rounding dust. */
export function splitQuantityForPartialTp(
  quantity: number,
  fraction = PARTIAL_TP_FRACTION,
): [number, number] {
  if (!Number.isFinite(quantity) || quantity <= 0) return [0, 0];
  const f = Math.max(0.05, Math.min(0.95, Number.isFinite(fraction) ? fraction : PARTIAL_TP_FRACTION));
  const tp1Qty = Number((quantity * f).toFixed(8));
  const runnerQty = Number((quantity - tp1Qty).toFixed(8));
  return [tp1Qty, runnerQty];
}

/** Asset-class liquidity slippage profile matching `@luxalgo-ai/llm-router` & Mobile `QuantPaperEngine`. */
export function resolveAssetSlippageBps(rawSymbol: string): number {
  switch (resolveCarryAssetClass(rawSymbol)) {
    case "fx":
      return 1.0;
    case "crypto":
      return 3.0;
    case "metals":
      return 2.5;
    case "equity":
      return 2.0;
  }
}

export function applySlippageToFillPrice(price: number, side: "buy" | "sell", slippageBps: number): number {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(slippageBps) || slippageBps <= 0) return price;
  const rate = slippageBps / 10_000;
  return side === "buy" ? price * (1 + rate) : price * (1 - rate);
}

export const MAX_SCALED_SLIPPAGE_BPS = 50.0;
export const DEFAULT_SPREAD_SLIPPAGE_WEIGHT = 0.5;
export const DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS = 100.0;

export interface ScaledSlippageResult {
  assetClass: ReturnType<typeof resolveCarryAssetClass>;
  baseSlippageBps: number;
  spreadMultiple: number;
  spreadEscalationBps: number;
  participationRatio: number;
  liquidityImpactBps: number;
  rawTotalSlippageBps: number;
  effectiveSlippageBps: number;
  maxSlippageBps: number;
  capped: boolean;
  adjustedFillPrice: number | null;
}

/**
 * Deterministic spread-multiple + bar-volume participation slippage escalation (bounded `<= 50bp`).
 * Never discounts below baseline asset-class slippage and never exceeds `maxSlippageBps`.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine.computeScaledSlippage`.
 */
export function computeScaledSlippage(params: {
  symbol: string;
  price?: number | null;
  side?: "buy" | "sell" | "long" | "short";
  spreadBps?: number | null;
  baselineSpreadBps?: number | null;
  orderNotionalUsd?: number | null;
  rollingBarNotionalUsd?: number | null;
  spreadWeight?: number;
  impactCoeffBps?: number;
  maxSlippageBps?: number;
}): ScaledSlippageResult {
  const assetClass = resolveCarryAssetClass(params.symbol);
  const baseSlippageBps = resolveAssetSlippageBps(params.symbol);
  const safeWeight =
    typeof params.spreadWeight === "number" && Number.isFinite(params.spreadWeight) && params.spreadWeight >= 0
      ? params.spreadWeight
      : DEFAULT_SPREAD_SLIPPAGE_WEIGHT;
  const safeImpactCoeff =
    typeof params.impactCoeffBps === "number" && Number.isFinite(params.impactCoeffBps) && params.impactCoeffBps >= 0
      ? params.impactCoeffBps
      : DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS;
  const maxSlippageBps =
    typeof params.maxSlippageBps === "number" && Number.isFinite(params.maxSlippageBps) && params.maxSlippageBps > 0
      ? params.maxSlippageBps
      : MAX_SCALED_SLIPPAGE_BPS;
  const refSpreadBps =
    typeof params.baselineSpreadBps === "number" && Number.isFinite(params.baselineSpreadBps) && params.baselineSpreadBps > 0
      ? params.baselineSpreadBps
      : baseSlippageBps;
  const spreadMultiple =
    typeof params.spreadBps === "number" && Number.isFinite(params.spreadBps) && params.spreadBps > 0 && refSpreadBps > 0
      ? params.spreadBps / refSpreadBps
      : 1.0;
  const spreadEscalationBps =
    spreadMultiple > 1.0 ? baseSlippageBps * (spreadMultiple - 1.0) * safeWeight : 0.0;
  const participationRatio =
    typeof params.orderNotionalUsd === "number" &&
    typeof params.rollingBarNotionalUsd === "number" &&
    Number.isFinite(params.orderNotionalUsd) &&
    Number.isFinite(params.rollingBarNotionalUsd) &&
    params.orderNotionalUsd > 0 &&
    params.rollingBarNotionalUsd > 0
      ? params.orderNotionalUsd / params.rollingBarNotionalUsd
      : 0.0;
  const liquidityImpactBps = participationRatio * safeImpactCoeff;
  const rawTotalSlippageBps = baseSlippageBps + spreadEscalationBps + liquidityImpactBps;
  const effectiveSlippageBps = Math.min(maxSlippageBps, Math.max(0.0, rawTotalSlippageBps));
  const capped = rawTotalSlippageBps > maxSlippageBps + 1e-9;

  let adjustedFillPrice: number | null = null;
  if (typeof params.price === "number" && Number.isFinite(params.price) && params.price > 0 && params.side) {
    const normalized = params.side.trim().toLowerCase();
    const fillSide = normalized === "buy" || normalized === "long" ? "buy" : "sell";
    adjustedFillPrice = applySlippageToFillPrice(params.price, fillSide, effectiveSlippageBps);
  }

  return {
    assetClass,
    baseSlippageBps,
    spreadMultiple,
    spreadEscalationBps,
    participationRatio,
    liquidityImpactBps,
    rawTotalSlippageBps,
    effectiveSlippageBps,
    maxSlippageBps,
    capped,
    adjustedFillPrice,
  };
}

export interface QuantizedTrailingStopResult {
  activated: boolean;
  updated: boolean;
  nextStopPrice: number;
  nextHighWaterPrice: number;
  quantizedStepsMoved: number;
}

/**
 * Deterministic trailing-stop activation threshold + minimum step-increment quantization.
 * Avoids sub-tick stop thrashing while guaranteeing strict monotonicity & no cross-market stop placement.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateQuantizedTrailingStop`.
 */
export function evaluateQuantizedTrailingStop(params: {
  side: "buy" | "sell" | "long" | "short";
  entryPrice: number;
  highWaterPrice: number;
  currentPrice: number;
  currentStopPrice: number;
  trailDistance: number;
  activationDistance: number;
  minStepIncrement: number;
  tickSize?: number;
}): QuantizedTrailingStopResult {
  const {
    entryPrice,
    highWaterPrice,
    currentPrice,
    currentStopPrice,
    trailDistance,
    activationDistance,
    minStepIncrement,
    tickSize,
  } = params;
  if (
    !Number.isFinite(entryPrice) || !Number.isFinite(currentPrice) ||
    !Number.isFinite(currentStopPrice) || !Number.isFinite(trailDistance) ||
    !Number.isFinite(minStepIncrement) ||
    entryPrice <= 0 || currentPrice <= 0 || trailDistance <= 0 || minStepIncrement <= 0
  ) {
    return {
      activated: false,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: highWaterPrice,
      quantizedStepsMoved: 0,
    };
  }
  const s = params.side.trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  const baseHwm = Number.isFinite(highWaterPrice) && highWaterPrice > 0 ? highWaterPrice : entryPrice;
  const nextHwm = isLong ? Math.max(baseHwm, currentPrice) : Math.min(baseHwm, currentPrice);
  const safeAct = Number.isFinite(activationDistance) && activationDistance > 0 ? activationDistance : 0;
  const excursion = isLong ? nextHwm - entryPrice : entryPrice - nextHwm;
  if (excursion + 1e-9 < safeAct) {
    return {
      activated: false,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }

  const rawCandidate = isLong ? nextHwm - trailDistance : nextHwm + trailDistance;
  const rawGain = isLong ? rawCandidate - currentStopPrice : currentStopPrice - rawCandidate;
  if (rawGain + 1e-9 < minStepIncrement) {
    return {
      activated: true,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }
  const steps = Math.floor(rawGain / minStepIncrement + 1e-9);
  let candidate = isLong
    ? currentStopPrice + steps * minStepIncrement
    : currentStopPrice - steps * minStepIncrement;
  if (typeof tickSize === "number" && Number.isFinite(tickSize) && tickSize > 0) {
    candidate = Math.floor(candidate / tickSize + 0.5 + 1e-9) * tickSize;
  }

  const validTighten = isLong
    ? candidate > currentStopPrice + 1e-9 && candidate < currentPrice - 1e-9
    : candidate < currentStopPrice - 1e-9 && candidate > currentPrice + 1e-9;
  if (!validTighten || steps <= 0) {
    return {
      activated: true,
      updated: false,
      nextStopPrice: currentStopPrice,
      nextHighWaterPrice: nextHwm,
      quantizedStepsMoved: 0,
    };
  }
  return {
    activated: true,
    updated: true,
    nextStopPrice: candidate,
    nextHighWaterPrice: nextHwm,
    quantizedStepsMoved: steps,
  };
}

export type OrderTimeInForce = "GTC" | "IOC" | "FOK";
export type OrderFillOrderType = "limit" | "stop" | "market";
export type OrderFillStatus =
  | "FILLED"
  | "PARTIAL_RESTING"
  | "PARTIAL_CANCELED"
  | "UNFILLED_RESTING"
  | "UNFILLED_CANCELED"
  | "REJECTED_FOK"
  | "INVALID_ORDER";

export interface OrderFillEvaluationResult {
  status: OrderFillStatus;
  timeInForce: OrderTimeInForce;
  triggered: boolean;
  requestedQty: number;
  filledQty: number;
  restingQty: number;
  canceledQty: number;
  fillRatio: number;
  fillPrice: number | null;
  reason: string | null;
}

function round8HalfUp(value: number): number {
  return Math.floor(value * 1e8 + 0.5) / 1e8;
}

/**
 * Deterministic limit/stop/market partial-fill & Time-In-Force (`GTC / IOC / FOK`) evaluator:
 * - `GTC` rests unfilled residual cleanly
 * - `IOC` cancels unfilled residual immediately after partial/zero fill
 * - `FOK` rejects the entire order whenever bar liquidity `< 100%` or order is untriggered
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateOrderFillAndTif`.
 */
export function evaluateOrderFillAndTif(params: {
  side: "buy" | "sell" | "long" | "short";
  orderType?: OrderFillOrderType;
  timeInForce?: OrderTimeInForce;
  requestedQty: number;
  limitPrice: number;
  barOpen: number;
  barHigh: number;
  barLow: number;
  availableLiquidityQty?: number | null;
}): OrderFillEvaluationResult {
  const tifRaw = (params.timeInForce ?? "GTC").trim().toUpperCase();
  const timeInForce: OrderTimeInForce = tifRaw === "IOC" || tifRaw === "FOK" ? tifRaw : "GTC";
  const orderType: OrderFillOrderType = params.orderType ?? "limit";
  const s = params.side.trim().toLowerCase();
  const isBuy = s === "buy" || s === "long";
  const { requestedQty, limitPrice, barOpen, barHigh, barLow } = params;

  const invalid = (): OrderFillEvaluationResult => ({
    status: "INVALID_ORDER",
    timeInForce,
    triggered: false,
    requestedQty: Number.isFinite(requestedQty) ? requestedQty : 0,
    filledQty: 0,
    restingQty: 0,
    canceledQty: 0,
    fillRatio: 0,
    fillPrice: null,
    reason: "INVALID_ORDER_PARAMS",
  });

  if (
    !Number.isFinite(requestedQty) || requestedQty <= 0 ||
    !Number.isFinite(barHigh) || !Number.isFinite(barLow) || barHigh <= 0 || barLow <= 0 || barHigh + 1e-9 < barLow ||
    (orderType !== "market" && (!Number.isFinite(limitPrice) || limitPrice <= 0))
  ) {
    return invalid();
  }

  const req = round8HalfUp(requestedQty);
  const hasOpen = Number.isFinite(barOpen) && barOpen > 0;
  let triggered = false;
  let fillPrice: number | null = null;
  if (orderType === "market") {
    triggered = true;
    fillPrice = hasOpen ? barOpen : (Number.isFinite(limitPrice) && limitPrice > 0 ? limitPrice : barHigh);
  } else if (orderType === "limit") {
    if (isBuy && barLow <= limitPrice + 1e-9) {
      triggered = true;
      fillPrice = hasOpen ? Math.min(limitPrice, barOpen) : limitPrice;
    } else if (!isBuy && barHigh >= limitPrice - 1e-9) {
      triggered = true;
      fillPrice = hasOpen ? Math.max(limitPrice, barOpen) : limitPrice;
    }
  } else {
    if (isBuy && barHigh >= limitPrice - 1e-9) {
      triggered = true;
      fillPrice = hasOpen ? Math.max(limitPrice, barOpen) : limitPrice;
    } else if (!isBuy && barLow <= limitPrice + 1e-9) {
      triggered = true;
      fillPrice = hasOpen ? Math.min(limitPrice, barOpen) : limitPrice;
    }
  }

  if (!triggered) {
    if (timeInForce === "FOK") {
      return { status: "REJECTED_FOK", timeInForce, triggered: false, requestedQty: req, filledQty: 0, restingQty: 0, canceledQty: req, fillRatio: 0, fillPrice: null, reason: "FOK_NOT_TRIGGERED" };
    }
    if (timeInForce === "IOC") {
      return { status: "UNFILLED_CANCELED", timeInForce, triggered: false, requestedQty: req, filledQty: 0, restingQty: 0, canceledQty: req, fillRatio: 0, fillPrice: null, reason: "IOC_NOT_TRIGGERED" };
    }
    return { status: "UNFILLED_RESTING", timeInForce, triggered: false, requestedQty: req, filledQty: 0, restingQty: req, canceledQty: 0, fillRatio: 0, fillPrice: null, reason: null };
  }

  const avail =
    typeof params.availableLiquidityQty === "number" && Number.isFinite(params.availableLiquidityQty) && params.availableLiquidityQty >= 0
      ? round8HalfUp(params.availableLiquidityQty)
      : req;
  const fillable = round8HalfUp(Math.min(req, avail));

  if (fillable + 1e-9 >= req) {
    return { status: "FILLED", timeInForce, triggered: true, requestedQty: req, filledQty: req, restingQty: 0, canceledQty: 0, fillRatio: 1, fillPrice, reason: null };
  }
  const residual = round8HalfUp(Math.max(0, req - fillable));
  if (timeInForce === "FOK") {
    return { status: "REJECTED_FOK", timeInForce, triggered: true, requestedQty: req, filledQty: 0, restingQty: 0, canceledQty: req, fillRatio: 0, fillPrice: null, reason: "FOK_INSUFFICIENT_LIQUIDITY" };
  }
  if (timeInForce === "IOC") {
    if (fillable > 0) {
      return { status: "PARTIAL_CANCELED", timeInForce, triggered: true, requestedQty: req, filledQty: fillable, restingQty: 0, canceledQty: residual, fillRatio: fillable / req, fillPrice, reason: "IOC_RESIDUAL_CANCELED" };
    }
    return { status: "UNFILLED_CANCELED", timeInForce, triggered: true, requestedQty: req, filledQty: 0, restingQty: 0, canceledQty: req, fillRatio: 0, fillPrice: null, reason: "IOC_NO_LIQUIDITY" };
  }
  if (fillable > 0) {
    return { status: "PARTIAL_RESTING", timeInForce, triggered: true, requestedQty: req, filledQty: fillable, restingQty: residual, canceledQty: 0, fillRatio: fillable / req, fillPrice, reason: null };
  }
  return { status: "UNFILLED_RESTING", timeInForce, triggered: true, requestedQty: req, filledQty: 0, restingQty: req, canceledQty: 0, fillRatio: 0, fillPrice: null, reason: null };
}

export const DEFAULT_OCO_MIN_DISTANCE_BPS = 5.0;

export type OcoBracketLeg = "tp" | "sl";
export type OcoBracketRejectReason =
  | "INVALID_BRACKET_INPUT"
  | "INVALID_BRACKET_PRICE"
  | "MISSING_BRACKET_LEG"
  | "TP_WRONG_SIDE_OF_ENTRY"
  | "SL_WRONG_SIDE_OF_ENTRY"
  | "TP_TOO_CLOSE_TO_MARK"
  | "SL_TOO_CLOSE_TO_MARK";

export interface OcoBracketValidationResult {
  valid: boolean;
  reason: OcoBracketRejectReason | null;
  rewardToRisk: number | null;
  stopDistanceBps: number | null;
  takeProfitDistanceBps: number | null;
  shouldCancelSibling: boolean;
  siblingLegToCancel: OcoBracketLeg | null;
  siblingNextQty: number;
}

export type StopRepriceRejectReason =
  | "INVALID_STOP_PRICE"
  | "STOP_WIDENING_FORBIDDEN"
  | "STOP_WRONG_SIDE_OF_MARK"
  | "STOP_TOO_CLOSE_TO_MARK";

export interface StopRepriceResult {
  allowed: boolean;
  changed: boolean;
  effectiveStopPrice: number;
  improvementUsdPerUnit: number;
  reason: StopRepriceRejectReason | null;
}

/**
 * Deterministic OCO bracket geometry, mark-price min-distance & sibling-cancel atomicity guard.
 * Exact `<= 1e-6` parity with Mobile `state/OcoBracketGuard.kt`.
 */
export function validateOcoBracketInvariant(params: {
  side: "buy" | "sell" | "long" | "short";
  entryPrice: number;
  markPrice: number;
  quantity?: number;
  takeProfitPrice?: number | null;
  stopLossPrice?: number | null;
  minDistanceBps?: number;
  triggeredLeg?: OcoBracketLeg | null;
  triggeredFillQty?: number;
}): OcoBracketValidationResult {
  const invalid = (reason: OcoBracketRejectReason): OcoBracketValidationResult => ({
    valid: false,
    reason,
    rewardToRisk: null,
    stopDistanceBps: null,
    takeProfitDistanceBps: null,
    shouldCancelSibling: false,
    siblingLegToCancel: null,
    siblingNextQty: 0,
  });

  const qty = params.quantity ?? 1.0;
  if (
    !Number.isFinite(params.entryPrice) || params.entryPrice <= 0 ||
    !Number.isFinite(params.markPrice) || params.markPrice <= 0 ||
    !Number.isFinite(qty) || qty <= 0
  ) {
    return invalid("INVALID_BRACKET_INPUT");
  }
  const hasTp = params.takeProfitPrice !== undefined && params.takeProfitPrice !== null;
  const hasSl = params.stopLossPrice !== undefined && params.stopLossPrice !== null;
  const tp = hasTp ? params.takeProfitPrice! : 0;
  const sl = hasSl ? params.stopLossPrice! : 0;
  if ((hasTp && (!Number.isFinite(tp) || tp <= 0)) || (hasSl && (!Number.isFinite(sl) || sl <= 0))) {
    return invalid("INVALID_BRACKET_PRICE");
  }
  if (!hasTp && !hasSl) {
    return invalid("MISSING_BRACKET_LEG");
  }

  const s = params.side.trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  const safeMinBps =
    params.minDistanceBps !== undefined && Number.isFinite(params.minDistanceBps) && params.minDistanceBps >= 0
      ? params.minDistanceBps
      : DEFAULT_OCO_MIN_DISTANCE_BPS;
  const minDistPrice = params.markPrice * (safeMinBps / 10_000);
  const epsilon = params.markPrice * 1e-9;

  const triggeredLeg = params.triggeredLeg ?? null;
  if (triggeredLeg === null) {
    if (hasTp) {
      if (isLong ? tp <= params.entryPrice + epsilon : tp >= params.entryPrice - epsilon) {
        return invalid("TP_WRONG_SIDE_OF_ENTRY");
      }
    }
    if (hasSl) {
      if (isLong ? sl >= params.entryPrice - epsilon : sl <= params.entryPrice + epsilon) {
        return invalid("SL_WRONG_SIDE_OF_ENTRY");
      }
    }
    if (hasTp && (isLong ? tp < params.markPrice + minDistPrice - epsilon : tp > params.markPrice - minDistPrice + epsilon)) {
      return invalid("TP_TOO_CLOSE_TO_MARK");
    }
    if (hasSl && (isLong ? sl > params.markPrice - minDistPrice + epsilon : sl < params.markPrice + minDistPrice - epsilon)) {
      return invalid("SL_TOO_CLOSE_TO_MARK");
    }
  }

  const rewardToRisk =
    hasTp && hasSl ? Math.abs(tp - params.entryPrice) / Math.abs(params.entryPrice - sl) : null;
  const stopDistanceBps = hasSl ? (Math.abs(params.markPrice - sl) / params.markPrice) * 10_000 : null;
  const takeProfitDistanceBps = hasTp ? (Math.abs(tp - params.markPrice) / params.markPrice) * 10_000 : null;

  let shouldCancelSibling = false;
  let siblingLegToCancel: OcoBracketLeg | null = null;
  let siblingNextQty = qty;
  if (triggeredLeg !== null) {
    const rawFill =
      params.triggeredFillQty !== undefined && Number.isFinite(params.triggeredFillQty) && params.triggeredFillQty > 0
        ? params.triggeredFillQty
        : qty;
    const clampedFill = Math.min(qty, rawFill);
    const remainingQty = Math.max(0, round8HalfUp(qty - clampedFill));
    siblingLegToCancel = triggeredLeg === "tp" ? "sl" : "tp";
    shouldCancelSibling = remainingQty <= 1e-9;
    siblingNextQty = remainingQty;
  }

  return {
    valid: true,
    reason: null,
    rewardToRisk,
    stopDistanceBps,
    takeProfitDistanceBps,
    shouldCancelSibling,
    siblingLegToCancel,
    siblingNextQty,
  };
}

/**
 * Strict monotonic non-widening stop-loss reprice guard.
 * Exact `<= 1e-6` parity with Mobile `state/OcoBracketGuard.kt`.
 */
export function evaluateNonWideningStopReprice(params: {
  side: "buy" | "sell" | "long" | "short";
  currentStopPrice: number;
  proposedStopPrice: number;
  markPrice: number;
  minDistanceBps?: number;
}): StopRepriceResult {
  const { currentStopPrice, proposedStopPrice, markPrice } = params;
  const safeCurrent = Number.isFinite(currentStopPrice) ? currentStopPrice : 0;
  if (
    !Number.isFinite(currentStopPrice) || currentStopPrice <= 0 ||
    !Number.isFinite(proposedStopPrice) || proposedStopPrice <= 0 ||
    !Number.isFinite(markPrice) || markPrice <= 0
  ) {
    return { allowed: false, changed: false, effectiveStopPrice: safeCurrent, improvementUsdPerUnit: 0, reason: "INVALID_STOP_PRICE" };
  }

  const s = params.side.trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  const safeMinBps =
    params.minDistanceBps !== undefined && Number.isFinite(params.minDistanceBps) && params.minDistanceBps >= 0
      ? params.minDistanceBps
      : DEFAULT_OCO_MIN_DISTANCE_BPS;
  const minDistPrice = markPrice * (safeMinBps / 10_000);
  const epsilon = markPrice * 1e-9;

  if (Math.abs(proposedStopPrice - currentStopPrice) <= epsilon) {
    return { allowed: true, changed: false, effectiveStopPrice: currentStopPrice, improvementUsdPerUnit: 0, reason: null };
  }
  if (isLong ? proposedStopPrice < currentStopPrice - epsilon : proposedStopPrice > currentStopPrice + epsilon) {
    return { allowed: false, changed: false, effectiveStopPrice: currentStopPrice, improvementUsdPerUnit: 0, reason: "STOP_WIDENING_FORBIDDEN" };
  }
  if (isLong ? proposedStopPrice >= markPrice - epsilon : proposedStopPrice <= markPrice + epsilon) {
    return { allowed: false, changed: false, effectiveStopPrice: currentStopPrice, improvementUsdPerUnit: 0, reason: "STOP_WRONG_SIDE_OF_MARK" };
  }
  if (isLong ? proposedStopPrice > markPrice - minDistPrice + epsilon : proposedStopPrice < markPrice + minDistPrice - epsilon) {
    return { allowed: false, changed: false, effectiveStopPrice: currentStopPrice, improvementUsdPerUnit: 0, reason: "STOP_TOO_CLOSE_TO_MARK" };
  }
  return {
    allowed: true,
    changed: true,
    effectiveStopPrice: proposedStopPrice,
    improvementUsdPerUnit: Math.abs(proposedStopPrice - currentStopPrice),
    reason: null,
  };
}
