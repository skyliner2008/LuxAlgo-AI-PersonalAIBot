/**
 * Dynamic Volatility-Target Leverage Scaler.
 * Scales position risk strictly inside `[minScale, maxScale]` (default `[0.25x, 1.0x]`):
 *  - Realized vol below target -> capped at `1.0x` (**never upscales `> 1.0x`**)
 *  - Realized vol above target -> `targetAnnualVolPct / realizedAnnualVolPct` (`VOL_SCALED_DOWN`)
 *  - Extreme vol pushing ratio below `minScale` -> clamped to `0.25x` (`VOL_FLOOR_CLAMPED`)
 *  - `< minSamples` finite return observations -> `WARMUP_DEFAULT` (`1.0x`)
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Mobile `state/VolTargetScaler.kt`.
 */

export const VOL_TARGET_DEFAULT_ANNUAL_PCT = 15.0;
export const VOL_TARGET_DEFAULT_MIN_SCALE = 0.25;
export const VOL_TARGET_DEFAULT_MAX_SCALE = 1.0;
export const VOL_TARGET_DEFAULT_ANNUALIZATION_PERIODS = 252.0;
export const VOL_TARGET_DEFAULT_MIN_SAMPLES = 5;

export type VolTargetBand =
  | "EXIT_EXEMPT"
  | "INVALID_VOL_INPUT"
  | "WARMUP_DEFAULT"
  | "CLEAR_FULL"
  | "VOL_SCALED_DOWN"
  | "VOL_FLOOR_CLAMPED";

export type VolTargetReason =
  | "INVALID_VOLATILITY_INPUT"
  | "VOL_TARGET_SCALED_DOWN"
  | "VOL_TARGET_FLOOR_CLAMPED";

export interface VolTargetScalerInput {
  realizedDailyReturns?: readonly number[] | null;
  realizedAnnualVolPct?: number | null;
  targetAnnualVolPct?: number;
  annualizationPeriods?: number;
  minSamples?: number;
  minScale?: number;
  maxScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface VolTargetScalerResult {
  allowed: boolean;
  band: VolTargetBand;
  reason: VolTargetReason | null;
  realizedAnnualVolPct: number;
  targetAnnualVolPct: number;
  rawScale: number;
  scaleFactor: number;
  riskMultiplier: number;
  samplesUsed: number;
  scaledDown: boolean;
  floorClamped: boolean;
  exemptedExit: boolean;
}

function computeAnnualizedVolFromReturns(
  values: readonly number[],
  annualizationPeriods: number,
): { annualVolPct: number; count: number } {
  const clean: number[] = [];
  for (const v of values) {
    if (Number.isFinite(v)) clean.push(v);
  }
  const n = clean.length;
  if (n < 2) return { annualVolPct: 0, count: n };
  let sum = 0;
  for (const v of clean) sum += v;
  const mean = sum / n;
  let sumSq = 0;
  for (const v of clean) {
    const d = v - mean;
    sumSq += d * d;
  }
  const variance = sumSq / (n - 1);
  const stdDev = Math.sqrt(Math.max(0, variance));
  return {
    annualVolPct: stdDev * Math.sqrt(annualizationPeriods) * 100.0,
    count: n,
  };
}

export function evaluateVolTargetScaler(input: VolTargetScalerInput): VolTargetScalerResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTarget =
    input.targetAnnualVolPct !== undefined &&
    Number.isFinite(input.targetAnnualVolPct) &&
    input.targetAnnualVolPct > 0
      ? input.targetAnnualVolPct
      : VOL_TARGET_DEFAULT_ANNUAL_PCT;
  const safePeriods =
    input.annualizationPeriods !== undefined &&
    Number.isFinite(input.annualizationPeriods) &&
    input.annualizationPeriods > 0
      ? input.annualizationPeriods
      : VOL_TARGET_DEFAULT_ANNUALIZATION_PERIODS;
  const safeMinSamples =
    input.minSamples !== undefined && Number.isFinite(input.minSamples)
      ? Math.max(2, Math.floor(input.minSamples))
      : VOL_TARGET_DEFAULT_MIN_SAMPLES;
  const safeMinScale =
    input.minScale !== undefined &&
    Number.isFinite(input.minScale) &&
    input.minScale > 0 &&
    input.minScale <= 1
      ? input.minScale
      : VOL_TARGET_DEFAULT_MIN_SCALE;
  // Strict hard cap: never upscale above 1.0x.
  const rawMaxScale =
    input.maxScale !== undefined && Number.isFinite(input.maxScale) && input.maxScale > 0
      ? input.maxScale
      : VOL_TARGET_DEFAULT_MAX_SCALE;
  const safeMaxScale = Math.min(1.0, Math.max(safeMinScale, rawMaxScale));
  const isExit = input.isReduceOnly === true || input.isStopExit === true;

  let invalidVol = false;
  let hasVol = false;
  let annualVolPct = 0;
  let samplesUsed = 0;

  if (input.realizedAnnualVolPct !== undefined && input.realizedAnnualVolPct !== null) {
    if (!Number.isFinite(input.realizedAnnualVolPct) || input.realizedAnnualVolPct < 0) {
      invalidVol = true;
    } else {
      annualVolPct = input.realizedAnnualVolPct;
      samplesUsed = 1;
      hasVol = true;
    }
  } else if (input.realizedDailyReturns !== undefined && input.realizedDailyReturns !== null) {
    const stats = computeAnnualizedVolFromReturns(input.realizedDailyReturns, safePeriods);
    samplesUsed = stats.count;
    if (stats.count >= safeMinSamples) {
      annualVolPct = stats.annualVolPct;
      hasVol = true;
    }
  }

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      realizedAnnualVolPct: annualVolPct,
      targetAnnualVolPct: safeTarget,
      rawScale: 1.0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      samplesUsed,
      scaledDown: false,
      floorClamped: false,
      exemptedExit: true,
    };
  }
  if (invalidVol) {
    return {
      allowed: false,
      band: "INVALID_VOL_INPUT",
      reason: "INVALID_VOLATILITY_INPUT",
      realizedAnnualVolPct: 0,
      targetAnnualVolPct: safeTarget,
      rawScale: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      samplesUsed,
      scaledDown: false,
      floorClamped: false,
      exemptedExit: false,
    };
  }
  if (!hasVol) {
    return {
      allowed: true,
      band: "WARMUP_DEFAULT",
      reason: null,
      realizedAnnualVolPct: 0,
      targetAnnualVolPct: safeTarget,
      rawScale: 0,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      samplesUsed,
      scaledDown: false,
      floorClamped: false,
      exemptedExit: false,
    };
  }
  if (annualVolPct <= 1e-9) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      realizedAnnualVolPct: 0,
      targetAnnualVolPct: safeTarget,
      rawScale: safeMaxScale,
      scaleFactor: safeMaxScale,
      riskMultiplier: safeBase * safeMaxScale,
      samplesUsed,
      scaledDown: false,
      floorClamped: false,
      exemptedExit: false,
    };
  }

  const rawScale = safeTarget / annualVolPct;
  if (rawScale >= safeMaxScale - 1e-9) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      realizedAnnualVolPct: annualVolPct,
      targetAnnualVolPct: safeTarget,
      rawScale,
      scaleFactor: safeMaxScale,
      riskMultiplier: safeBase * safeMaxScale,
      samplesUsed,
      scaledDown: false,
      floorClamped: false,
      exemptedExit: false,
    };
  }
  if (rawScale <= safeMinScale + 1e-9) {
    return {
      allowed: true,
      band: "VOL_FLOOR_CLAMPED",
      reason: "VOL_TARGET_FLOOR_CLAMPED",
      realizedAnnualVolPct: annualVolPct,
      targetAnnualVolPct: safeTarget,
      rawScale,
      scaleFactor: safeMinScale,
      riskMultiplier: safeBase * safeMinScale,
      samplesUsed,
      scaledDown: true,
      floorClamped: true,
      exemptedExit: false,
    };
  }
  return {
    allowed: true,
    band: "VOL_SCALED_DOWN",
    reason: "VOL_TARGET_SCALED_DOWN",
    realizedAnnualVolPct: annualVolPct,
    targetAnnualVolPct: safeTarget,
    rawScale,
    scaleFactor: rawScale,
    riskMultiplier: safeBase * rawScale,
    samplesUsed,
    scaledDown: true,
    floorClamped: false,
    exemptedExit: false,
  };
}
