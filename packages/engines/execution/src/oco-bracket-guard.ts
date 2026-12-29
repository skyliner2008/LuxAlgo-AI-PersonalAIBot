/**
 * Deterministic OCO bracket geometry, mark-price min-distance, sibling-cancel atomicity,
 * and monotonic non-widening stop-loss reprice guards.
 * Extracted from `packages/engines/execution/src/bracket-math.ts` (Wave 87, Cycle 498).
 * Exact `<= 1e-6` parity with Mobile `state/OcoBracketGuard.kt`.
 */

function round8HalfUp(value: number): number {
  return Math.floor(value * 1e8 + 0.5) / 1e8;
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
