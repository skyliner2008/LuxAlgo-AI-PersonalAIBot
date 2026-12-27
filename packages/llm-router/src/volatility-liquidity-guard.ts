/**
 * Deterministic ATR-expansion risk tapering & rolling bar-notional participation cap.
 *  - `atrPct / baselineAtrPct > 2.0` -> `0.70x` (`ELEVATED_VOLATILITY`)
 *  - `atrPct / baselineAtrPct > 3.0` -> `0.45x` (`EXTREME_VOLATILITY`)
 *  - Rolling bar-notional participation limit: `<= 5%` (`BAR_PARTICIPATION_CAP_EXCEEDED`)
 *    unless `autoClampNotional: true` clamps down cleanly or `isReduceOnly: true` exempts exits.
 *
 * Exact <= 1e-6 parity with Mobile `VolatilityLiquidityGuard.kt`.
 */

import { resolveBaselineAtrPct } from "./risk-guards.js";

export const VOL_TAPER_MODERATE_RATIO = 2.0;
export const VOL_TAPER_EXTREME_RATIO = 3.0;
export const VOL_TAPER_MODERATE_MULTIPLIER = 0.7;
export const VOL_TAPER_EXTREME_MULTIPLIER = 0.45;
export const DEFAULT_MAX_BAR_PARTICIPATION_PCT = 5.0;

export type VolatilityTaperRegime =
  | "NORMAL"
  | "ELEVATED_VOLATILITY"
  | "EXTREME_VOLATILITY";

export interface VolatilityLiquidityGuardResult {
  allowed: boolean;
  reason: "BAR_PARTICIPATION_CAP_EXCEEDED" | null;
  volatilityRegime: VolatilityTaperRegime;
  atrRatio: number;
  volatilityMultiplier: number;
  proposedNotionalUsd: number;
  taperedNotionalUsd: number;
  finalNotionalUsd: number;
  barParticipationPct: number | null;
  maxAllowedNotionalUsd: number | null;
  clampedToLiquidityCap: boolean;
  exemptedReduceOnly: boolean;
}

export function evaluateVolatilityLiquidityGuard(params: {
  symbol: string;
  proposedNotionalUsd: number;
  atrPct: number;
  baselineAtrPct?: number;
  rollingBarNotionalUsd?: number | null;
  maxBarParticipationPct?: number;
  autoClampNotional?: boolean;
  isReduceOnly?: boolean;
}): VolatilityLiquidityGuardResult {
  const safeProposed =
    Number.isFinite(params.proposedNotionalUsd) && params.proposedNotionalUsd > 0
      ? params.proposedNotionalUsd
      : 0;
  const safeAtr = Number.isFinite(params.atrPct) && params.atrPct > 0 ? params.atrPct : 0;
  const fallbackBaseline = resolveBaselineAtrPct(params.symbol);
  const safeBaseline =
    typeof params.baselineAtrPct === "number" &&
    Number.isFinite(params.baselineAtrPct) &&
    params.baselineAtrPct > 0
      ? params.baselineAtrPct
      : fallbackBaseline;
  const safeMaxPartPct =
    typeof params.maxBarParticipationPct === "number" &&
    Number.isFinite(params.maxBarParticipationPct) &&
    params.maxBarParticipationPct > 0
      ? params.maxBarParticipationPct
      : DEFAULT_MAX_BAR_PARTICIPATION_PCT;
  const safeBarNotional =
    typeof params.rollingBarNotionalUsd === "number" &&
    Number.isFinite(params.rollingBarNotionalUsd) &&
    params.rollingBarNotionalUsd > 0
      ? params.rollingBarNotionalUsd
      : null;
  const autoClamp = params.autoClampNotional === true;
  const reduceOnly = params.isReduceOnly === true;

  const atrRatio = safeAtr > 0 && safeBaseline > 0 ? safeAtr / safeBaseline : 0;
  let volatilityRegime: VolatilityTaperRegime = "NORMAL";
  let rawVolMult = 1.0;
  if (atrRatio > VOL_TAPER_EXTREME_RATIO + 1e-12) {
    volatilityRegime = "EXTREME_VOLATILITY";
    rawVolMult = VOL_TAPER_EXTREME_MULTIPLIER;
  } else if (atrRatio > VOL_TAPER_MODERATE_RATIO + 1e-12) {
    volatilityRegime = "ELEVATED_VOLATILITY";
    rawVolMult = VOL_TAPER_MODERATE_MULTIPLIER;
  }

  const rawTapered = safeProposed * rawVolMult;
  const maxAllowedNotionalUsd =
    safeBarNotional !== null ? safeBarNotional * (safeMaxPartPct / 100) : null;
  const rawPartPct =
    safeBarNotional !== null ? (safeProposed / safeBarNotional) * 100 : null;
  const taperedPartPct =
    safeBarNotional !== null ? (rawTapered / safeBarNotional) * 100 : null;
  const rawExceedsCap = rawPartPct !== null && rawPartPct > safeMaxPartPct + 1e-9;

  if (reduceOnly) {
    return {
      allowed: true,
      reason: null,
      volatilityRegime,
      atrRatio,
      volatilityMultiplier: 1.0,
      proposedNotionalUsd: safeProposed,
      taperedNotionalUsd: safeProposed,
      finalNotionalUsd: safeProposed,
      barParticipationPct: rawPartPct,
      maxAllowedNotionalUsd,
      clampedToLiquidityCap: false,
      exemptedReduceOnly: rawVolMult < 1.0 || rawExceedsCap,
    };
  }

  const exceedsLiquidityCap =
    taperedPartPct !== null && taperedPartPct > safeMaxPartPct + 1e-9;

  if (exceedsLiquidityCap && !autoClamp) {
    return {
      allowed: false,
      reason: "BAR_PARTICIPATION_CAP_EXCEEDED",
      volatilityRegime,
      atrRatio,
      volatilityMultiplier: rawVolMult,
      proposedNotionalUsd: safeProposed,
      taperedNotionalUsd: rawTapered,
      finalNotionalUsd: rawTapered,
      barParticipationPct: taperedPartPct,
      maxAllowedNotionalUsd,
      clampedToLiquidityCap: false,
      exemptedReduceOnly: false,
    };
  }

  if (exceedsLiquidityCap && autoClamp && maxAllowedNotionalUsd !== null) {
    return {
      allowed: true,
      reason: null,
      volatilityRegime,
      atrRatio,
      volatilityMultiplier: rawVolMult,
      proposedNotionalUsd: safeProposed,
      taperedNotionalUsd: rawTapered,
      finalNotionalUsd: maxAllowedNotionalUsd,
      barParticipationPct: safeMaxPartPct,
      maxAllowedNotionalUsd,
      clampedToLiquidityCap: true,
      exemptedReduceOnly: false,
    };
  }

  return {
    allowed: true,
    reason: null,
    volatilityRegime,
    atrRatio,
    volatilityMultiplier: rawVolMult,
    proposedNotionalUsd: safeProposed,
    taperedNotionalUsd: rawTapered,
    finalNotionalUsd: rawTapered,
    barParticipationPct: taperedPartPct,
    maxAllowedNotionalUsd,
    clampedToLiquidityCap: false,
    exemptedReduceOnly: false,
  };
}
