/**
 * Spread-Expansion Velocity Spike Guard.
 * Compares the live bid/ask spread (in bps) against the rolling median baseline spread:
 *  - `> 2.5x` median -> `VELOCITY_SPIKE_TAPER` (`0.5x` risk multiplier)
 *  - `> 4.5x` median -> `VELOCITY_SPIKE_BLOCK` (`0x`, entry blocked)
 *  - `< minBaselineSamples` finite positive baseline samples -> `BASELINE_WARMUP` (allowed)
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Mobile `state/SpreadVelocityGuard.kt`.
 */

export const SPREAD_VELOCITY_TAPER_RATIO = 2.5;
export const SPREAD_VELOCITY_BLOCK_RATIO = 4.5;
export const SPREAD_VELOCITY_DEFAULT_TAPER_MULTIPLIER = 0.5;
export const SPREAD_VELOCITY_MIN_BASELINE_SAMPLES = 3;

export type SpreadVelocityBand =
  | "EXIT_EXEMPT"
  | "INVALID_SPREAD_BLOCK"
  | "BASELINE_WARMUP"
  | "VELOCITY_SPIKE_BLOCK"
  | "VELOCITY_SPIKE_TAPER"
  | "CLEAR";

export type SpreadVelocityReason =
  | "INVALID_LIVE_SPREAD"
  | "SPREAD_VELOCITY_SPIKE_BLOCK"
  | "SPREAD_VELOCITY_SPIKE_TAPER";

export interface SpreadVelocityGuardInput {
  liveSpreadBps: number;
  baselineSpreadsBps: readonly number[];
  baseRiskMultiplier?: number;
  taperRatio?: number;
  blockRatio?: number;
  taperMultiplier?: number;
  minBaselineSamples?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface SpreadVelocityGuardResult {
  allowed: boolean;
  band: SpreadVelocityBand;
  reason: SpreadVelocityReason | null;
  liveSpreadBps: number;
  medianSpreadBps: number;
  expansionRatio: number;
  baselineSamplesUsed: number;
  inSpikeBlock: boolean;
  inSpikeTaper: boolean;
  taperApplied: boolean;
  exemptedExit: boolean;
  riskMultiplier: number;
}

function computeMedianPositive(values: readonly number[]): { median: number; count: number } {
  if (!Array.isArray(values)) return { median: 0, count: 0 };
  const clean: number[] = [];
  for (const v of values) {
    if (Number.isFinite(v) && v > 0) clean.push(v);
  }
  const n = clean.length;
  if (n === 0) return { median: 0, count: 0 };
  clean.sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const lo = clean[mid - 1] ?? 0;
  const hi = clean[mid] ?? 0;
  const median = n % 2 === 1 ? hi : lo / 2 + hi / 2;
  return { median, count: n };
}

export function evaluateSpreadVelocityGuard(input: SpreadVelocityGuardInput): SpreadVelocityGuardResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperRatio =
    input.taperRatio !== undefined && Number.isFinite(input.taperRatio) && input.taperRatio > 0
      ? input.taperRatio
      : SPREAD_VELOCITY_TAPER_RATIO;
  const rawBlockRatio =
    input.blockRatio !== undefined && Number.isFinite(input.blockRatio) && input.blockRatio > 0
      ? input.blockRatio
      : SPREAD_VELOCITY_BLOCK_RATIO;
  const safeBlockRatio = Math.max(safeTaperRatio, rawBlockRatio);
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : SPREAD_VELOCITY_DEFAULT_TAPER_MULTIPLIER;
  const safeMinSamples =
    input.minBaselineSamples !== undefined && Number.isFinite(input.minBaselineSamples)
      ? Math.max(1, Math.floor(input.minBaselineSamples))
      : SPREAD_VELOCITY_MIN_BASELINE_SAMPLES;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;

  const liveValid = Number.isFinite(input.liveSpreadBps) && input.liveSpreadBps >= 0;
  const safeLive = liveValid ? input.liveSpreadBps : 0;
  const { median, count } = computeMedianPositive(input.baselineSpreadsBps);
  const hasBaseline = count >= safeMinSamples && median > 0;
  const ratio = liveValid && hasBaseline ? safeLive / median : 0;
  const ratioInvalid = liveValid && hasBaseline && (!Number.isFinite(median) || !Number.isFinite(ratio));
  const inSpikeBlock = liveValid && hasBaseline && !ratioInvalid && ratio > safeBlockRatio + 1e-9;
  const inSpikeTaper = liveValid && hasBaseline && !ratioInvalid && !inSpikeBlock && ratio > safeTaperRatio + 1e-9;

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      liveSpreadBps: safeLive,
      medianSpreadBps: median,
      expansionRatio: ratio,
      baselineSamplesUsed: count,
      inSpikeBlock,
      inSpikeTaper,
      taperApplied: false,
      exemptedExit: true,
      riskMultiplier: 1,
    };
  }
  if (!liveValid || ratioInvalid) {
    return {
      allowed: false,
      band: "INVALID_SPREAD_BLOCK",
      reason: "INVALID_LIVE_SPREAD",
      liveSpreadBps: 0,
      medianSpreadBps: median,
      expansionRatio: 0,
      baselineSamplesUsed: count,
      inSpikeBlock: true,
      inSpikeTaper: false,
      taperApplied: false,
      exemptedExit: false,
      riskMultiplier: 0,
    };
  }
  if (!hasBaseline) {
    return {
      allowed: true,
      band: "BASELINE_WARMUP",
      reason: null,
      liveSpreadBps: safeLive,
      medianSpreadBps: median,
      expansionRatio: 0,
      baselineSamplesUsed: count,
      inSpikeBlock: false,
      inSpikeTaper: false,
      taperApplied: false,
      exemptedExit: false,
      riskMultiplier: safeBase,
    };
  }
  if (inSpikeBlock) {
    return {
      allowed: false,
      band: "VELOCITY_SPIKE_BLOCK",
      reason: "SPREAD_VELOCITY_SPIKE_BLOCK",
      liveSpreadBps: safeLive,
      medianSpreadBps: median,
      expansionRatio: ratio,
      baselineSamplesUsed: count,
      inSpikeBlock: true,
      inSpikeTaper: false,
      taperApplied: false,
      exemptedExit: false,
      riskMultiplier: 0,
    };
  }
  if (inSpikeTaper) {
    return {
      allowed: true,
      band: "VELOCITY_SPIKE_TAPER",
      reason: "SPREAD_VELOCITY_SPIKE_TAPER",
      liveSpreadBps: safeLive,
      medianSpreadBps: median,
      expansionRatio: ratio,
      baselineSamplesUsed: count,
      inSpikeBlock: false,
      inSpikeTaper: true,
      taperApplied: true,
      exemptedExit: false,
      riskMultiplier: safeBase * safeTaperMult,
    };
  }
  return {
    allowed: true,
    band: "CLEAR",
    reason: null,
    liveSpreadBps: safeLive,
    medianSpreadBps: median,
    expansionRatio: ratio,
    baselineSamplesUsed: count,
    inSpikeBlock: false,
    inSpikeTaper: false,
    taperApplied: false,
    exemptedExit: false,
    riskMultiplier: safeBase,
  };
}
