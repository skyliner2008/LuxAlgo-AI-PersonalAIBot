/**
 * Walk-Forward In-Sample vs Out-of-Sample (IS/OOS) Overfit-Decay Calibration Guard.
 * Detects regime decay when OOS expectancy or profit-factor degrades below
 * `minDecayRatio` (default `0.60`, i.e. `OOS / IS >= 0.60`) once minimum sample
 * counts are met, applies an automatic `0.5x` risk taper on decay, and blocks
 * new entries when IS or OOS expectancy turns non-positive.
 * Exact `<= 1e-6` parity with Mobile `state/WalkForwardGuard.kt`.
 */

export const DEFAULT_WF_MIN_IS_SAMPLES = 20;
export const DEFAULT_WF_MIN_OOS_SAMPLES = 10;
export const DEFAULT_WF_MIN_DECAY_RATIO = 0.6;
export const DEFAULT_WF_TAPER_MULTIPLIER = 0.5;

export type WalkForwardDecayReason =
  | "INSUFFICIENT_SAMPLE"
  | "IS_NON_POSITIVE_EDGE"
  | "OOS_NEGATIVE_EDGE"
  | "OVERFIT_DECAY_TAPER";

export interface WalkForwardSampleStats {
  count: number;
  winRate: number;
  expectancyR: number;
  grossWinR: number;
  grossLossR: number;
  profitFactor: number | null;
  pfIsInfinite: boolean;
}

export interface WalkForwardDecayResult {
  inSample: WalkForwardSampleStats;
  outOfSample: WalkForwardSampleStats;
  sampleSufficient: boolean;
  expectancyDecayRatio: number | null;
  pfDecayRatio: number | null;
  expectancyDecayed: boolean;
  pfDecayed: boolean;
  overfitDetected: boolean;
  taperApplied: boolean;
  allowNewEntries: boolean;
  riskMultiplier: number;
  reason: WalkForwardDecayReason | null;
}

function summarizeRMultiples(values: readonly number[]): WalkForwardSampleStats {
  let count = 0;
  let wins = 0;
  let sumR = 0;
  let grossWinR = 0;
  let grossLossR = 0;
  for (const raw of values) {
    if (!Number.isFinite(raw)) continue;
    count += 1;
    sumR += raw;
    if (raw > 0) {
      wins += 1;
      grossWinR += raw;
    } else if (raw < 0) {
      grossLossR += -raw;
    }
  }
  const winRate = count > 0 ? wins / count : 0;
  const expectancyR = count > 0 ? sumR / count : 0;
  const pfIsInfinite = grossLossR <= 0 && grossWinR > 0;
  const profitFactor = grossLossR > 0 ? grossWinR / grossLossR : pfIsInfinite ? null : 0;
  return { count, winRate, expectancyR, grossWinR, grossLossR, profitFactor, pfIsInfinite };
}

export function evaluateWalkForwardOverfitDecay(params: {
  inSampleRMultiples: readonly number[];
  outOfSampleRMultiples: readonly number[];
  baseRiskMultiplier?: number;
  minIsSamples?: number;
  minOosSamples?: number;
  minDecayRatio?: number;
  taperMultiplier?: number;
  blockOnNegativeOos?: boolean;
}): WalkForwardDecayResult {
  const safeBase =
    params.baseRiskMultiplier !== undefined && Number.isFinite(params.baseRiskMultiplier) && params.baseRiskMultiplier >= 0
      ? params.baseRiskMultiplier
      : 1;
  const safeMinIs =
    params.minIsSamples !== undefined && Number.isFinite(params.minIsSamples) && params.minIsSamples > 0
      ? Math.floor(params.minIsSamples)
      : DEFAULT_WF_MIN_IS_SAMPLES;
  const safeMinOos =
    params.minOosSamples !== undefined && Number.isFinite(params.minOosSamples) && params.minOosSamples > 0
      ? Math.floor(params.minOosSamples)
      : DEFAULT_WF_MIN_OOS_SAMPLES;
  const safeMinDecay =
    params.minDecayRatio !== undefined && Number.isFinite(params.minDecayRatio) && params.minDecayRatio > 0
      ? params.minDecayRatio
      : DEFAULT_WF_MIN_DECAY_RATIO;
  const safeTaper =
    params.taperMultiplier !== undefined &&
    Number.isFinite(params.taperMultiplier) &&
    params.taperMultiplier > 0 &&
    params.taperMultiplier <= 1
      ? params.taperMultiplier
      : DEFAULT_WF_TAPER_MULTIPLIER;
  const blockOnNegativeOos = params.blockOnNegativeOos ?? true;
  const epsilon = 1e-9;

  const inSample = summarizeRMultiples(params.inSampleRMultiples);
  const outOfSample = summarizeRMultiples(params.outOfSampleRMultiples);
  const sampleSufficient = inSample.count >= safeMinIs && outOfSample.count >= safeMinOos;

  const expectancyDecayRatio = inSample.expectancyR > 0 ? outOfSample.expectancyR / inSample.expectancyR : null;
  const pfDecayRatio =
    inSample.profitFactor !== null && inSample.profitFactor > 0 && outOfSample.profitFactor !== null
      ? outOfSample.profitFactor / inSample.profitFactor
      : null;

  const expectancyDecayed =
    sampleSufficient && expectancyDecayRatio !== null && expectancyDecayRatio + epsilon < safeMinDecay;
  const pfDecayed =
    sampleSufficient &&
    !outOfSample.pfIsInfinite &&
    pfDecayRatio !== null &&
    pfDecayRatio + epsilon < safeMinDecay;

  let reason: WalkForwardDecayReason | null = null;
  let overfitDetected = false;
  let taperApplied = false;
  let allowNewEntries = true;
  let riskMultiplier = safeBase;

  if (!sampleSufficient) {
    reason = "INSUFFICIENT_SAMPLE";
  } else if (inSample.expectancyR <= epsilon) {
    reason = "IS_NON_POSITIVE_EDGE";
    overfitDetected = true;
    allowNewEntries = false;
    riskMultiplier = 0;
  } else if (blockOnNegativeOos && outOfSample.expectancyR <= epsilon) {
    reason = "OOS_NEGATIVE_EDGE";
    overfitDetected = true;
    allowNewEntries = false;
    riskMultiplier = 0;
  } else if (expectancyDecayed || pfDecayed) {
    reason = "OVERFIT_DECAY_TAPER";
    overfitDetected = true;
    taperApplied = true;
    riskMultiplier = safeBase * safeTaper;
  }

  return {
    inSample,
    outOfSample,
    sampleSufficient,
    expectancyDecayRatio,
    pfDecayRatio,
    expectancyDecayed,
    pfDecayed,
    overfitDetected,
    taperApplied,
    allowNewEntries,
    riskMultiplier,
    reason,
  };
}

export const DEFAULT_ECMA_WINDOW_TRADES = 10;
export const DEFAULT_ECMA_TAPER_MULTIPLIER = 0.5;

export type EcmaRegimeState =
  | "WARMUP_INSUFFICIENT"
  | "REDUCE_ONLY_EXEMPT"
  | "BELOW_ECMA_TAPER"
  | "RECLAIMED_NORMAL"
  | "ABOVE_ECMA_NORMAL";
export type EcmaFilterReason = "ECMA_BELOW_MA_TAPER" | "ECMA_RECLAIMED";

export interface EquityCurveMaResult {
  sampleSufficient: boolean;
  windowTrades: number;
  validPointCount: number;
  currentEquity: number;
  movingAverage: number | null;
  spreadPct: number | null;
  belowMa: boolean;
  reclaimed: boolean;
  taperApplied: boolean;
  allowOrder: boolean;
  riskMultiplier: number;
  regime: EcmaRegimeState;
  reason: EcmaFilterReason | null;
}

/**
 * Rolling-N-trade Equity-Curve Moving-Average (ECMA) Regime Filter.
 * Tapers risk to `0.5x` below ECMA, restores `1.0x` on reclaim, and exempts
 * `reduceOnly` closes. Exact `<= 1e-6` parity with Mobile `state/WalkForwardGuard.kt`.
 */
export function evaluateEquityCurveMaFilter(params: {
  equityCurve: readonly number[];
  windowTrades?: number;
  baseRiskMultiplier?: number;
  taperMultiplier?: number;
  priorBelowMa?: boolean;
  isReduceOnly?: boolean;
}): EquityCurveMaResult {
  const safeWindow =
    params.windowTrades !== undefined && Number.isFinite(params.windowTrades) && params.windowTrades > 0
      ? Math.floor(params.windowTrades)
      : DEFAULT_ECMA_WINDOW_TRADES;
  const safeBase =
    params.baseRiskMultiplier !== undefined && Number.isFinite(params.baseRiskMultiplier) && params.baseRiskMultiplier >= 0
      ? params.baseRiskMultiplier
      : 1;
  const safeTaper =
    params.taperMultiplier !== undefined &&
    Number.isFinite(params.taperMultiplier) &&
    params.taperMultiplier > 0 &&
    params.taperMultiplier <= 1
      ? params.taperMultiplier
      : DEFAULT_ECMA_TAPER_MULTIPLIER;
  const priorBelowMa = params.priorBelowMa ?? false;
  const isReduceOnly = params.isReduceOnly ?? false;

  const clean = params.equityCurve.filter((v) => Number.isFinite(v) && v > 0);
  if (clean.length < safeWindow) {
    return {
      sampleSufficient: false,
      windowTrades: safeWindow,
      validPointCount: clean.length,
      currentEquity: clean.length > 0 ? clean[clean.length - 1]! : 0,
      movingAverage: null,
      spreadPct: null,
      belowMa: false,
      reclaimed: false,
      taperApplied: false,
      allowOrder: true,
      riskMultiplier: safeBase,
      regime: "WARMUP_INSUFFICIENT",
      reason: null,
    };
  }

  const slice = clean.slice(-safeWindow);
  const currentEquity = slice[slice.length - 1]!;
  let sum = 0;
  for (const v of slice) sum += v;
  const movingAverage = sum / safeWindow;
  const spreadPct = ((currentEquity - movingAverage) / movingAverage) * 100;
  const epsilon = movingAverage * 1e-9;
  const belowMa = currentEquity + epsilon < movingAverage;
  const reclaimed = priorBelowMa && !belowMa;

  if (isReduceOnly) {
    return {
      sampleSufficient: true,
      windowTrades: safeWindow,
      validPointCount: clean.length,
      currentEquity,
      movingAverage,
      spreadPct,
      belowMa,
      reclaimed,
      taperApplied: false,
      allowOrder: true,
      riskMultiplier: safeBase,
      regime: "REDUCE_ONLY_EXEMPT",
      reason: null,
    };
  }
  if (belowMa) {
    return {
      sampleSufficient: true,
      windowTrades: safeWindow,
      validPointCount: clean.length,
      currentEquity,
      movingAverage,
      spreadPct,
      belowMa: true,
      reclaimed: false,
      taperApplied: true,
      allowOrder: true,
      riskMultiplier: safeBase * safeTaper,
      regime: "BELOW_ECMA_TAPER",
      reason: "ECMA_BELOW_MA_TAPER",
    };
  }
  if (reclaimed) {
    return {
      sampleSufficient: true,
      windowTrades: safeWindow,
      validPointCount: clean.length,
      currentEquity,
      movingAverage,
      spreadPct,
      belowMa: false,
      reclaimed: true,
      taperApplied: false,
      allowOrder: true,
      riskMultiplier: safeBase,
      regime: "RECLAIMED_NORMAL",
      reason: "ECMA_RECLAIMED",
    };
  }
  return {
    sampleSufficient: true,
    windowTrades: safeWindow,
    validPointCount: clean.length,
    currentEquity,
    movingAverage,
    spreadPct,
    belowMa: false,
    reclaimed: false,
    taperApplied: false,
    allowOrder: true,
    riskMultiplier: safeBase,
    regime: "ABOVE_ECMA_NORMAL",
    reason: null,
  };
}
