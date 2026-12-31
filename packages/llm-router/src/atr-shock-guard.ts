/**
 * Intraday-Volatility Spike & ATR-Expansion Shock Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/AtrShockGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or non-positive `currentAtr` / baseline sample, or invalid bounds
 *    (`minBaselineSamples < 1`, `taperRatio <= 0`, `blockRatio <= 0`, `taperRatio > blockRatio`)
 *    fail closed (`INVALID_ATR_INPUT`, `INVALID_ATR_PARAMS`, `0x`).
 *  - Fewer than `minBaselineSamples` (default `3`) -> `BASELINE_WARMUP` (`1.0x`).
 *  - Compares `currentAtr` vs rolling median of `baselineAtrs`:
 *      - `> blockRatio` (default `3.5x`) -> `ATR_SHOCK_BLOCKED` (`ATR_SHOCK_BLOCKED`, `0x`).
 *      - `> taperRatio` (default `2.0x`) -> `ATR_EXPANSION_TAPER_HALF` (`ATR_EXPANSION_TAPER`, capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_NORMAL_ATR` (`1.0x`).
 */

export const ATR_SHOCK_DEFAULT_MIN_BASELINE_SAMPLES = 3;
export const ATR_SHOCK_DEFAULT_TAPER_RATIO = 2.0;
export const ATR_SHOCK_DEFAULT_BLOCK_RATIO = 3.5;
export const ATR_SHOCK_DEFAULT_TAPER_SCALE = 0.5;

export type AtrShockBand =
  | "EXIT_EXEMPT"
  | "INVALID_ATR_INPUT"
  | "BASELINE_WARMUP"
  | "ATR_SHOCK_BLOCKED"
  | "ATR_EXPANSION_TAPER_HALF"
  | "CLEAR_NORMAL_ATR";

export type AtrShockReason =
  | "INVALID_ATR_PARAMS"
  | "ATR_SHOCK_BLOCKED"
  | "ATR_EXPANSION_TAPER";

export interface AtrShockInput {
  currentAtr: number;
  baselineAtrs: readonly number[];
  minBaselineSamples?: number;
  taperRatio?: number;
  blockRatio?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface AtrShockResult {
  allowed: boolean;
  band: AtrShockBand;
  reason: AtrShockReason | null;
  baselineMedian: number;
  expansionRatio: number;
  sampleCount: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateAtrShockGuard(input: AtrShockInput): AtrShockResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : ATR_SHOCK_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      baselineMedian: 0,
      expansionRatio: 0,
      sampleCount: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const minSamples = input.minBaselineSamples ?? ATR_SHOCK_DEFAULT_MIN_BASELINE_SAMPLES;
  const taperRatio = input.taperRatio ?? ATR_SHOCK_DEFAULT_TAPER_RATIO;
  const blockRatio = input.blockRatio ?? ATR_SHOCK_DEFAULT_BLOCK_RATIO;

  if (
    !Number.isFinite(input.currentAtr) ||
    input.currentAtr <= 0 ||
    !Number.isFinite(minSamples) ||
    minSamples < 1 ||
    !Number.isFinite(taperRatio) ||
    !Number.isFinite(blockRatio) ||
    taperRatio <= 0 ||
    blockRatio <= 0 ||
    taperRatio > blockRatio
  ) {
    return {
      allowed: false,
      band: "INVALID_ATR_INPUT",
      reason: "INVALID_ATR_PARAMS",
      baselineMedian: 0,
      expansionRatio: 0,
      sampleCount: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (!Array.isArray(input.baselineAtrs)) {
    return {
      allowed: false,
      band: "INVALID_ATR_INPUT",
      reason: "INVALID_ATR_PARAMS",
      baselineMedian: 0,
      expansionRatio: 0,
      sampleCount: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  for (const v of input.baselineAtrs) {
    if (!Number.isFinite(v) || v <= 0) {
      return {
        allowed: false,
        band: "INVALID_ATR_INPUT",
        reason: "INVALID_ATR_PARAMS",
        baselineMedian: 0,
        expansionRatio: 0,
        sampleCount: 0,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
  }

  const sampleCount = input.baselineAtrs.length;
  if (sampleCount < Math.floor(minSamples)) {
    return {
      allowed: true,
      band: "BASELINE_WARMUP",
      reason: null,
      baselineMedian: 0,
      expansionRatio: 0,
      sampleCount,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      exemptedExit: false,
    };
  }

  const sorted = [...input.baselineAtrs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const midVal = sorted[mid] ?? 0;
  const prevVal = sorted[mid - 1] ?? midVal;
  const baselineMedian = sorted.length % 2 === 1 ? midVal : prevVal / 2.0 + midVal / 2.0;
  const expansionRatio = input.currentAtr / baselineMedian;
  if (!Number.isFinite(baselineMedian) || baselineMedian <= 0 || !Number.isFinite(expansionRatio)) {
    return {
      allowed: false,
      band: "INVALID_ATR_INPUT",
      reason: "INVALID_ATR_PARAMS",
      baselineMedian: 0,
      expansionRatio: 0,
      sampleCount,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (expansionRatio > blockRatio) {
    return {
      allowed: false,
      band: "ATR_SHOCK_BLOCKED",
      reason: "ATR_SHOCK_BLOCKED",
      baselineMedian,
      expansionRatio,
      sampleCount,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (expansionRatio > taperRatio) {
    return {
      allowed: true,
      band: "ATR_EXPANSION_TAPER_HALF",
      reason: "ATR_EXPANSION_TAPER",
      baselineMedian,
      expansionRatio,
      sampleCount,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_NORMAL_ATR",
    reason: null,
    baselineMedian,
    expansionRatio,
    sampleCount,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
