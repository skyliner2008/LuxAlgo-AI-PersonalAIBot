/**
 * Margin-Utilization & Liquidation-Buffer Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/MarginBufferGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or invalid bounds (`margin < 0`, `equity/entry/liq/stop <= 0`, `stopDist <= 0`)
 *    fail closed (`INVALID_MARGIN_INPUT`, `0x`).
 *  - Post-order margin utilization % and liquidation-to-stop distance multiple:
 *    - `utilizationPct > 80` -> `MARGIN_BUFFER_BLOCKED` (`MARGIN_UTILIZATION_EXCEEDED`, `0x`).
 *    - `liqBufferMultiple < 1.25` -> `MARGIN_BUFFER_BLOCKED` (`LIQUIDATION_BUFFER_TOO_TIGHT`, `0x`).
 *    - `utilizationPct > 60` -> `MARGIN_BUFFER_TAPER_HALF` (`MARGIN_UTILIZATION_TAPER`, capped `<= 1.0x`).
 *    - `liqBufferMultiple < 2.0` -> `MARGIN_BUFFER_TAPER_HALF` (`LIQUIDATION_BUFFER_TAPER`, capped `<= 1.0x`).
 *    - Otherwise -> `CLEAR_FULL` (`1.0x`).
 */

export const MARGIN_BUFFER_TAPER_UTIL_PCT = 60.0;
export const MARGIN_BUFFER_BLOCK_UTIL_PCT = 80.0;
export const MARGIN_BUFFER_TAPER_LIQ_MULTIPLE = 2.0;
export const MARGIN_BUFFER_BLOCK_LIQ_MULTIPLE = 1.25;
export const MARGIN_BUFFER_DEFAULT_TAPER_SCALE = 0.5;
const MARGIN_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type MarginBufferBand =
  | "EXIT_EXEMPT"
  | "INVALID_MARGIN_INPUT"
  | "CLEAR_FULL"
  | "MARGIN_BUFFER_TAPER_HALF"
  | "MARGIN_BUFFER_BLOCKED";

export type MarginBufferReason =
  | "INVALID_MARGIN_PARAMS"
  | "MARGIN_UTILIZATION_EXCEEDED"
  | "LIQUIDATION_BUFFER_TOO_TIGHT"
  | "MARGIN_UTILIZATION_TAPER"
  | "LIQUIDATION_BUFFER_TAPER";

export interface MarginBufferInput {
  postOrderMarginUsedUsd: number;
  equityUsd: number;
  entryPrice: number;
  liquidationPrice: number;
  stopLossPrice: number;
  side?: "long" | "short";
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface MarginBufferResult {
  allowed: boolean;
  band: MarginBufferBand;
  reason: MarginBufferReason | null;
  utilizationPct: number;
  stopDistance: number;
  liquidationDistance: number;
  liqBufferMultiple: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateMarginBufferGuard(input: MarginBufferInput): MarginBufferResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : MARGIN_BUFFER_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      utilizationPct: 0,
      stopDistance: 0,
      liquidationDistance: 0,
      liqBufferMultiple: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  if (
    !Number.isFinite(input.postOrderMarginUsedUsd) ||
    !Number.isFinite(input.equityUsd) ||
    !Number.isFinite(input.entryPrice) ||
    !Number.isFinite(input.liquidationPrice) ||
    !Number.isFinite(input.stopLossPrice) ||
    input.postOrderMarginUsedUsd < 0 ||
    input.equityUsd <= 0 ||
    input.entryPrice <= 0 ||
    input.liquidationPrice <= 0 ||
    input.stopLossPrice <= 0
  ) {
    return {
      allowed: false,
      band: "INVALID_MARGIN_INPUT",
      reason: "INVALID_MARGIN_PARAMS",
      utilizationPct: 0,
      stopDistance: 0,
      liquidationDistance: 0,
      liqBufferMultiple: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const stopDistance = Math.abs(input.entryPrice - input.stopLossPrice);
  if (stopDistance <= 0) {
    return {
      allowed: false,
      band: "INVALID_MARGIN_INPUT",
      reason: "INVALID_MARGIN_PARAMS",
      utilizationPct: 0,
      stopDistance: 0,
      liquidationDistance: 0,
      liqBufferMultiple: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const utilizationPct = (input.postOrderMarginUsedUsd / input.equityUsd) * 100.0;
  const cleanSide =
    typeof input.side === "string"
      ? input.side.replace(MARGIN_HIDDEN_CHARS_RE, "").trim().toLowerCase()
      : "long";
  const liquidationDistance =
    cleanSide === "short"
      ? input.liquidationPrice - input.entryPrice
      : input.entryPrice - input.liquidationPrice;
  const liqBufferMultiple = liquidationDistance <= 0 ? 0 : liquidationDistance / stopDistance;
  if (!Number.isFinite(utilizationPct) || !Number.isFinite(liqBufferMultiple)) {
    return {
      allowed: false,
      band: "INVALID_MARGIN_INPUT",
      reason: "INVALID_MARGIN_PARAMS",
      utilizationPct: 0,
      stopDistance: 0,
      liquidationDistance: 0,
      liqBufferMultiple: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (utilizationPct > MARGIN_BUFFER_BLOCK_UTIL_PCT) {
    return {
      allowed: false,
      band: "MARGIN_BUFFER_BLOCKED",
      reason: "MARGIN_UTILIZATION_EXCEEDED",
      utilizationPct,
      stopDistance,
      liquidationDistance,
      liqBufferMultiple,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (liqBufferMultiple < MARGIN_BUFFER_BLOCK_LIQ_MULTIPLE) {
    return {
      allowed: false,
      band: "MARGIN_BUFFER_BLOCKED",
      reason: "LIQUIDATION_BUFFER_TOO_TIGHT",
      utilizationPct,
      stopDistance,
      liquidationDistance,
      liqBufferMultiple,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (utilizationPct > MARGIN_BUFFER_TAPER_UTIL_PCT) {
    return {
      allowed: true,
      band: "MARGIN_BUFFER_TAPER_HALF",
      reason: "MARGIN_UTILIZATION_TAPER",
      utilizationPct,
      stopDistance,
      liquidationDistance,
      liqBufferMultiple,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  if (liqBufferMultiple < MARGIN_BUFFER_TAPER_LIQ_MULTIPLE) {
    return {
      allowed: true,
      band: "MARGIN_BUFFER_TAPER_HALF",
      reason: "LIQUIDATION_BUFFER_TAPER",
      utilizationPct,
      stopDistance,
      liquidationDistance,
      liqBufferMultiple,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FULL",
    reason: null,
    utilizationPct,
    stopDistance,
    liquidationDistance,
    liqBufferMultiple,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
