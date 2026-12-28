/**
 * Drawdown-Adaptive Kelly Fractional Decay Guard.
 * Scales position risk strictly inside `[minScale, maxScale]` (default `[0.25x, 1.0x]`):
 *  - Half-Kelly (`kellyFraction = 0.5`) normalized against `referenceFullKelly = 0.20`
 *    (strictly capped at `<= 1.0x` — never upscales!).
 *  - Multiplied by smooth quadratic drawdown decay `max(0, 1 - (dd / maxDd)^2)`.
 *  - `< minTrades` (default `10`) closed trades -> `WARMUP_DEFAULT` (`1.0x`).
 *  - Non-positive expectancy (`fullKelly <= 1e-9`) -> `NEGATIVE_EXPECTANCY_BLOCK` (`0x`,
 *    or `KELLY_FLOOR_CLAMPED` when `blockOnNegativeExpectancy = false`).
 *  - Invalid inputs fail closed (`INVALID_KELLY_INPUT`, `0x`).
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Zero imports — strict acyclic DAG. Exact `<= 1e-6` parity with Mobile `AdaptiveKellyGuard.kt`.
 */

export const ADAPTIVE_KELLY_DEFAULT_FRACTION = 0.5;
export const ADAPTIVE_KELLY_DEFAULT_REF_FRACTION = 0.20;
export const ADAPTIVE_KELLY_DEFAULT_MIN_TRADES = 10;
export const ADAPTIVE_KELLY_DEFAULT_MAX_DD_PCT = 10.0;
export const ADAPTIVE_KELLY_DEFAULT_MIN_SCALE = 0.25;
export const ADAPTIVE_KELLY_DEFAULT_MAX_SCALE = 1.0;

export type AdaptiveKellyBand =
  | "EXIT_EXEMPT"
  | "INVALID_KELLY_INPUT"
  | "WARMUP_DEFAULT"
  | "NEGATIVE_EXPECTANCY_BLOCK"
  | "CLEAR_FULL"
  | "KELLY_DECAY_SCALED"
  | "KELLY_FLOOR_CLAMPED";

export type AdaptiveKellyReason =
  | "INVALID_KELLY_PARAMS"
  | "NEGATIVE_KELLY_EXPECTANCY"
  | "KELLY_DRAWDOWN_DECAYED"
  | "KELLY_FLOOR_CLAMPED";

export interface AdaptiveKellyInput {
  winRate: number;
  payoffRatio: number;
  closedTrades: number;
  drawdownPct: number;
  kellyFraction?: number;
  referenceFullKelly?: number;
  minTrades?: number;
  maxDrawdownPct?: number;
  minScale?: number;
  maxScale?: number;
  blockOnNegativeExpectancy?: boolean;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface AdaptiveKellyResult {
  allowed: boolean;
  band: AdaptiveKellyBand;
  reason: AdaptiveKellyReason | null;
  fullKelly: number;
  fractionalKelly: number;
  baseKellyScale: number;
  drawdownDecay: number;
  rawScale: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateAdaptiveKellyDecay(input: AdaptiveKellyInput): AdaptiveKellyResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeFraction =
    input.kellyFraction !== undefined &&
    Number.isFinite(input.kellyFraction) &&
    input.kellyFraction > 0 &&
    input.kellyFraction <= 1.0
      ? input.kellyFraction
      : ADAPTIVE_KELLY_DEFAULT_FRACTION;
  const safeRef =
    input.referenceFullKelly !== undefined &&
    Number.isFinite(input.referenceFullKelly) &&
    input.referenceFullKelly > 0
      ? input.referenceFullKelly
      : ADAPTIVE_KELLY_DEFAULT_REF_FRACTION;
  const safeMinTrades =
    input.minTrades !== undefined && Number.isFinite(input.minTrades)
      ? Math.max(1, Math.floor(input.minTrades))
      : ADAPTIVE_KELLY_DEFAULT_MIN_TRADES;
  const safeMaxDd =
    input.maxDrawdownPct !== undefined &&
    Number.isFinite(input.maxDrawdownPct) &&
    input.maxDrawdownPct > 0
      ? input.maxDrawdownPct
      : ADAPTIVE_KELLY_DEFAULT_MAX_DD_PCT;
  const safeMinScale =
    input.minScale !== undefined &&
    Number.isFinite(input.minScale) &&
    input.minScale > 0 &&
    input.minScale <= 1.0
      ? input.minScale
      : ADAPTIVE_KELLY_DEFAULT_MIN_SCALE;
  const rawMaxScale =
    input.maxScale !== undefined && Number.isFinite(input.maxScale) && input.maxScale > 0
      ? input.maxScale
      : ADAPTIVE_KELLY_DEFAULT_MAX_SCALE;
  const safeMaxScale = Math.min(1.0, Math.max(safeMinScale, rawMaxScale));
  const blockOnNegative = input.blockOnNegativeExpectancy !== false;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      fullKelly: 0,
      fractionalKelly: 0,
      baseKellyScale: 1.0,
      drawdownDecay: 1.0,
      rawScale: 1.0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const invalid =
    !Number.isFinite(input.winRate) ||
    input.winRate < 0 ||
    input.winRate > 1 ||
    !Number.isFinite(input.payoffRatio) ||
    input.payoffRatio <= 0 ||
    !Number.isFinite(input.closedTrades) ||
    input.closedTrades < 0 ||
    !Number.isFinite(input.drawdownPct) ||
    input.drawdownPct < 0;

  if (invalid) {
    return {
      allowed: false,
      band: "INVALID_KELLY_INPUT",
      reason: "INVALID_KELLY_PARAMS",
      fullKelly: 0,
      fractionalKelly: 0,
      baseKellyScale: 0,
      drawdownDecay: 0,
      rawScale: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const trades = Math.floor(input.closedTrades);
  if (trades < safeMinTrades) {
    return {
      allowed: true,
      band: "WARMUP_DEFAULT",
      reason: null,
      fullKelly: 0,
      fractionalKelly: 0,
      baseKellyScale: 1.0,
      drawdownDecay: 1.0,
      rawScale: 1.0,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      exemptedExit: false,
    };
  }

  const fullKelly = input.winRate - (1.0 - input.winRate) / input.payoffRatio;
  if (fullKelly <= 1e-9) {
    if (blockOnNegative) {
      return {
        allowed: false,
        band: "NEGATIVE_EXPECTANCY_BLOCK",
        reason: "NEGATIVE_KELLY_EXPECTANCY",
        fullKelly,
        fractionalKelly: 0,
        baseKellyScale: 0,
        drawdownDecay: 0,
        rawScale: 0,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
    return {
      allowed: true,
      band: "KELLY_FLOOR_CLAMPED",
      reason: "KELLY_FLOOR_CLAMPED",
      fullKelly,
      fractionalKelly: 0,
      baseKellyScale: safeMinScale,
      drawdownDecay: 0,
      rawScale: 0,
      scaleFactor: safeMinScale,
      riskMultiplier: safeBase * safeMinScale,
      exemptedExit: false,
    };
  }

  const fractionalKelly = fullKelly * safeFraction;
  const baseKellyScale = Math.min(safeMaxScale, fractionalKelly / safeRef);
  const ddRatio = Math.max(0.0, Math.min(1.0, input.drawdownPct / safeMaxDd));
  const drawdownDecay = Math.max(0.0, 1.0 - ddRatio * ddRatio);
  const rawScale = baseKellyScale * drawdownDecay;

  if (rawScale >= safeMaxScale - 1e-9) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      fullKelly,
      fractionalKelly,
      baseKellyScale,
      drawdownDecay,
      rawScale,
      scaleFactor: safeMaxScale,
      riskMultiplier: safeBase * safeMaxScale,
      exemptedExit: false,
    };
  }
  if (rawScale <= safeMinScale + 1e-9) {
    return {
      allowed: true,
      band: "KELLY_FLOOR_CLAMPED",
      reason: "KELLY_FLOOR_CLAMPED",
      fullKelly,
      fractionalKelly,
      baseKellyScale,
      drawdownDecay,
      rawScale,
      scaleFactor: safeMinScale,
      riskMultiplier: safeBase * safeMinScale,
      exemptedExit: false,
    };
  }
  return {
    allowed: true,
    band: "KELLY_DECAY_SCALED",
    reason: "KELLY_DRAWDOWN_DECAYED",
    fullKelly,
    fractionalKelly,
    baseKellyScale,
    drawdownDecay,
    rawScale,
    scaleFactor: rawScale,
    riskMultiplier: safeBase * rawScale,
    exemptedExit: false,
  };
}
