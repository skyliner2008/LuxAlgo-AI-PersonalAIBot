/**
 * Deterministic Dynamic ATR Stop-Floor / Cap & Minimum Net Reward-to-Risk Gate.
 * Enforces asset-class stop floors (crypto >= 0.25%, FX >= 0.10%, metals >= 0.15%, equity >= 0.20%),
 * hard stop cap (<= 5.0%), optional ATR expansion/clamping, and minimum net R:R (>= 1.5 after
 * estimated round-trip fees + slippage).
 * Exact parity with Mobile `AtrStopRrGuard.kt`.
 */

import {
  resolveAssetSlippageBps,
  resolveLiquidityAssetClass,
  type LiquidityAssetClass,
} from "./risk-guards.js";

export const MIN_STOP_PCT_CRYPTO = 0.25;
export const MIN_STOP_PCT_FX = 0.10;
export const MIN_STOP_PCT_METALS = 0.15;
export const MIN_STOP_PCT_EQUITY = 0.20;
export const MAX_STOP_DISTANCE_PCT = 5.0;
export const DEFAULT_MIN_NET_RR = 1.5;
export const DEFAULT_ROUND_TRIP_FEE_BPS = 8.0; // 4bp entry + 4bp exit taker fee
export const DEFAULT_ATR_STOP_MULTIPLIER = 1.5;

export type AtrStopRrRejectReason =
  | "INVALID_ORDER_GEOMETRY"
  | "STOP_BELOW_FLOOR"
  | "STOP_ABOVE_CAP"
  | "RR_BELOW_MIN_NET";

export interface AtrStopRrGuardResult {
  allowed: boolean;
  reason: AtrStopRrRejectReason | null;
  assetClass: LiquidityAssetClass;
  rawStopPct: number;
  effectiveStopPct: number;
  rewardPct: number;
  minStopPct: number;
  maxStopPct: number;
  effectiveStopPrice: number;
  roundTripCostPct: number;
  grossRr: number;
  netRr: number;
  clamped: boolean;
}

export function resolveMinStopPct(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return MIN_STOP_PCT_CRYPTO;
    case "fx":
      return MIN_STOP_PCT_FX;
    case "metals":
      return MIN_STOP_PCT_METALS;
    default:
      return MIN_STOP_PCT_EQUITY;
  }
}

export function evaluateAtrStopAndMinRrGuard(params: {
  symbol: string;
  side: string;
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  atrValue?: number;
  atrMultiplier?: number;
  minRrRatio?: number;
  roundTripFeeBps?: number;
  roundTripSlippageBps?: number;
  maxStopPct?: number;
  autoClampStop?: boolean;
}): AtrStopRrGuardResult {
  const assetClass = resolveLiquidityAssetClass(params.symbol);
  const minStopPct = resolveMinStopPct(params.symbol);
  const maxStopPct =
    typeof params.maxStopPct === "number" && Number.isFinite(params.maxStopPct) && params.maxStopPct > minStopPct
      ? params.maxStopPct
      : MAX_STOP_DISTANCE_PCT;
  const minRr =
    typeof params.minRrRatio === "number" && Number.isFinite(params.minRrRatio) && params.minRrRatio > 0
      ? params.minRrRatio
      : DEFAULT_MIN_NET_RR;
  const feeBps =
    typeof params.roundTripFeeBps === "number" && Number.isFinite(params.roundTripFeeBps) && params.roundTripFeeBps >= 0
      ? params.roundTripFeeBps
      : DEFAULT_ROUND_TRIP_FEE_BPS;
  const slipBps =
    typeof params.roundTripSlippageBps === "number" && Number.isFinite(params.roundTripSlippageBps) && params.roundTripSlippageBps >= 0
      ? params.roundTripSlippageBps
      : 2.0 * resolveAssetSlippageBps(params.symbol);
  const roundTripCostPct = (feeBps + slipBps) / 100.0;

  const sideNorm = params.side.trim().toLowerCase();
  const isLong = sideNorm === "long" || sideNorm === "buy";
  const isShort = sideNorm === "short" || sideNorm === "sell";
  const { entryPrice, stopLossPrice, takeProfitPrice } = params;

  const invalidResult = (): AtrStopRrGuardResult => ({
    allowed: false,
    reason: "INVALID_ORDER_GEOMETRY",
    assetClass,
    rawStopPct: 0,
    effectiveStopPct: 0,
    rewardPct: 0,
    minStopPct,
    maxStopPct,
    effectiveStopPrice: Number.isFinite(stopLossPrice) ? stopLossPrice : 0,
    roundTripCostPct,
    grossRr: 0,
    netRr: 0,
    clamped: false,
  });

  if (
    (!isLong && !isShort) ||
    !Number.isFinite(entryPrice) || entryPrice <= 0 ||
    !Number.isFinite(stopLossPrice) || stopLossPrice <= 0 ||
    !Number.isFinite(takeProfitPrice) || takeProfitPrice <= 0
  ) {
    return invalidResult();
  }
  if (isLong && (stopLossPrice >= entryPrice || takeProfitPrice <= entryPrice)) {
    return invalidResult();
  }
  if (isShort && (stopLossPrice <= entryPrice || takeProfitPrice >= entryPrice)) {
    return invalidResult();
  }

  const rawStopPct = (Math.abs(entryPrice - stopLossPrice) / entryPrice) * 100.0;
  const rewardPct = (Math.abs(takeProfitPrice - entryPrice) / entryPrice) * 100.0;
  const autoClamp = params.autoClampStop === true;

  let effectiveStopPct = rawStopPct;
  let clamped = false;
  if (autoClamp) {
    const atrMult =
      typeof params.atrMultiplier === "number" && Number.isFinite(params.atrMultiplier) && params.atrMultiplier > 0
        ? params.atrMultiplier
        : DEFAULT_ATR_STOP_MULTIPLIER;
    const atrStopPct =
      typeof params.atrValue === "number" && Number.isFinite(params.atrValue) && params.atrValue > 0
        ? (params.atrValue / entryPrice) * 100.0 * atrMult
        : 0.0;
    const targetPct = Math.max(rawStopPct, atrStopPct);
    effectiveStopPct = Math.min(maxStopPct, Math.max(minStopPct, targetPct));
    clamped = Math.abs(effectiveStopPct - rawStopPct) > 1e-9;
  }

  const effectiveStopPrice = clamped
    ? isLong
      ? entryPrice * (1.0 - effectiveStopPct / 100.0)
      : entryPrice * (1.0 + effectiveStopPct / 100.0)
    : stopLossPrice;

  const grossRr = effectiveStopPct > 0 ? rewardPct / effectiveStopPct : 0;
  const netRewardPct = Math.max(0, rewardPct - roundTripCostPct);
  const netRiskPct = effectiveStopPct + roundTripCostPct;
  const netRr = netRiskPct > 0 ? netRewardPct / netRiskPct : 0;

  let reason: AtrStopRrRejectReason | null = null;
  if (!autoClamp && rawStopPct + 1e-9 < minStopPct) {
    reason = "STOP_BELOW_FLOOR";
  } else if (!autoClamp && rawStopPct - 1e-9 > maxStopPct) {
    reason = "STOP_ABOVE_CAP";
  } else if (netRr + 1e-9 < minRr) {
    reason = "RR_BELOW_MIN_NET";
  }

  return {
    allowed: reason === null,
    reason,
    assetClass,
    rawStopPct,
    effectiveStopPct,
    rewardPct,
    minStopPct,
    maxStopPct,
    effectiveStopPrice,
    roundTripCostPct,
    grossRr,
    netRr,
    clamped,
  };
}

export const KELLY_MIN_SAMPLE_TRADES = 20;
export const KELLY_MIN_RISK_PCT = 0.25;
export const KELLY_MAX_RISK_PCT = 2.0;
export const KELLY_DEFAULT_FRACTION = 0.5;
export const KELLY_DEFAULT_FIXED_RISK_PCT = 0.75;

export type HalfKellyMode =
  | "HALF_KELLY"
  | "FALLBACK_LOW_SAMPLE"
  | "FALLBACK_NEGATIVE_EXPECTANCY"
  | "FALLBACK_INVALID_STATS";

export interface HalfKellyRiskCapResult {
  mode: HalfKellyMode;
  effectiveRiskPct: number;
  rawKellyFraction: number;
  halfKellyPct: number;
  payoffRatio: number;
  usedFallback: boolean;
  clampedToFloor: boolean;
  clampedToCeiling: boolean;
}

/**
 * Bounded Half-Kelly adaptive position-risk cap (`minSample >= 20`, floor `0.25%`, ceiling `2.0%`).
 * Falls back cleanly to fixed risk when sample size is insufficient, stats are invalid, or
 * expectancy is non-positive (`f* <= 0`). Exact parity with Mobile `AtrStopRrGuard.kt`.
 */
export function computeHalfKellyRiskCap(params: {
  winRate: number;
  avgWinR: number;
  avgLossR: number;
  sampleSize: number;
  fixedRiskPct?: number;
  kellyFraction?: number;
  minSampleTrades?: number;
  minRiskPct?: number;
  maxRiskPct?: number;
}): HalfKellyRiskCapResult {
  const minRiskPct =
    typeof params.minRiskPct === "number" && Number.isFinite(params.minRiskPct) && params.minRiskPct > 0
      ? params.minRiskPct
      : KELLY_MIN_RISK_PCT;
  const maxRiskPct =
    typeof params.maxRiskPct === "number" && Number.isFinite(params.maxRiskPct) && params.maxRiskPct >= minRiskPct
      ? params.maxRiskPct
      : KELLY_MAX_RISK_PCT;
  const rawFixed =
    typeof params.fixedRiskPct === "number" && Number.isFinite(params.fixedRiskPct) && params.fixedRiskPct > 0
      ? params.fixedRiskPct
      : KELLY_DEFAULT_FIXED_RISK_PCT;
  const safeFixed = Math.min(maxRiskPct, Math.max(minRiskPct, rawFixed));
  const minSample =
    typeof params.minSampleTrades === "number" && Number.isFinite(params.minSampleTrades) && params.minSampleTrades >= 1
      ? Math.floor(params.minSampleTrades)
      : KELLY_MIN_SAMPLE_TRADES;
  const fraction =
    typeof params.kellyFraction === "number" && Number.isFinite(params.kellyFraction) && params.kellyFraction > 0
      ? Math.min(1.0, params.kellyFraction)
      : KELLY_DEFAULT_FRACTION;
  const sample = Number.isFinite(params.sampleSize) ? Math.floor(params.sampleSize) : 0;

  if (
    !Number.isFinite(params.winRate) || params.winRate < 0 || params.winRate > 1 ||
    !Number.isFinite(params.avgWinR) || params.avgWinR <= 0 ||
    !Number.isFinite(params.avgLossR) || params.avgLossR <= 0
  ) {
    return {
      mode: "FALLBACK_INVALID_STATS",
      effectiveRiskPct: safeFixed,
      rawKellyFraction: 0,
      halfKellyPct: 0,
      payoffRatio: 0,
      usedFallback: true,
      clampedToFloor: false,
      clampedToCeiling: false,
    };
  }

  const payoffRatio = params.avgWinR / params.avgLossR;
  const rawKellyFraction = params.winRate - (1.0 - params.winRate) / payoffRatio;

  if (sample < minSample) {
    return {
      mode: "FALLBACK_LOW_SAMPLE",
      effectiveRiskPct: safeFixed,
      rawKellyFraction,
      halfKellyPct: 0,
      payoffRatio,
      usedFallback: true,
      clampedToFloor: false,
      clampedToCeiling: false,
    };
  }
  if (rawKellyFraction <= 0) {
    return {
      mode: "FALLBACK_NEGATIVE_EXPECTANCY",
      effectiveRiskPct: safeFixed,
      rawKellyFraction,
      halfKellyPct: 0,
      payoffRatio,
      usedFallback: true,
      clampedToFloor: false,
      clampedToCeiling: false,
    };
  }

  const halfKellyPct = rawKellyFraction * fraction * 100.0;
  const clampedToFloor = halfKellyPct + 1e-9 < minRiskPct;
  const clampedToCeiling = halfKellyPct - 1e-9 > maxRiskPct;
  const effectiveRiskPct = Math.min(maxRiskPct, Math.max(minRiskPct, halfKellyPct));
  return {
    mode: "HALF_KELLY",
    effectiveRiskPct,
    rawKellyFraction,
    halfKellyPct,
    payoffRatio,
    usedFallback: false,
    clampedToFloor,
    clampedToCeiling,
  };
}

export {
  computeMultiCurrencyPipSizing,
  type MultiCurrencyPipSizingResult,
} from "./pip-sizing.js";
