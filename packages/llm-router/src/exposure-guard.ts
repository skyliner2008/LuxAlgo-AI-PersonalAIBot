/**
 * Directional Net-Delta & Correlated-Cluster Exposure Cap Guard.
 * Maps opposite-quoted FX pairs (`EURUSD` vs `USDJPY`) into one unified `FX_USD` delta sign
 * and groups correlated crypto/equity/metals legs so hidden directional concentration cannot slip past
 * single-cluster count checks. Risk-reducing hedges and `reduceOnly` closes are never trapped.
 * Exact `<= 1e-6` parity with Mobile `ExposureDeltaGuard.kt`.
 */

import { resolveCorrelationCluster, type PortfolioExposurePosition } from "./risk-guards.js";

export const DEFAULT_MAX_CRYPTO_NET_DELTA_PCT = 35.0;
export const DEFAULT_MAX_FX_USD_NET_DELTA_PCT = 30.0;
export const DEFAULT_MAX_METALS_NET_DELTA_PCT = 30.0;
export const DEFAULT_MAX_EQUITY_BETA_NET_DELTA_PCT = 40.0;
export const DEFAULT_MAX_CLUSTER_NET_DELTA_PCT = 35.0;
const EXP_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type DeltaClusterCapReason = "CLUSTER_NET_DELTA_CAP_EXCEEDED";

export interface ClusterNetDeltaResult {
  allowed: boolean;
  reason: DeltaClusterCapReason | null;
  deltaCluster: string;
  sideSign: number;
  currentNetDeltaUsd: number;
  projectedNetDeltaUsd: number;
  absProjectedNetDeltaPct: number;
  maxClusterNetDeltaPct: number;
  maxClusterNetDeltaUsd: number;
  headroomUsd: number;
  isRiskReducing: boolean;
  exemptedReduceOnly: boolean;
}

/**
 * Resolves canonical directional-delta cluster & side sign (`+1` / `-1`):
 * - `CRYPTO_MAJOR` -> `CRYPTO_BETA` (long `+1`, short `-1`)
 * - `FX_LONG_USD` -> `FX_USD` (long `+1` Long USD, short `-1` Short USD)
 * - `FX_ANTI_USD` -> `FX_USD` (long `-1` Short USD, short `+1` Long USD)
 * - `US_TECH_MEGA` / `US_INDEX` -> `EQUITY_BETA`
 * - `METALS` -> `METALS`
 */
export function resolveDeltaClusterAndSign(
  rawSymbol: string,
  side: "buy" | "sell" | "long" | "short",
): { deltaCluster: string; sideSign: number } {
  const cluster = resolveCorrelationCluster(rawSymbol);
  const s = (typeof side === "string" ? side : "").replace(EXP_HIDDEN_CHARS_RE, "").trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  if (cluster === "CRYPTO_MAJOR") {
    return { deltaCluster: "CRYPTO_BETA", sideSign: isLong ? 1 : -1 };
  }
  if (cluster === "FX_LONG_USD") {
    return { deltaCluster: "FX_USD", sideSign: isLong ? 1 : -1 };
  }
  if (cluster === "FX_ANTI_USD") {
    return { deltaCluster: "FX_USD", sideSign: isLong ? -1 : 1 };
  }
  if (cluster === "US_TECH_MEGA" || cluster === "US_INDEX") {
    return { deltaCluster: "EQUITY_BETA", sideSign: isLong ? 1 : -1 };
  }
  return { deltaCluster: cluster, sideSign: isLong ? 1 : -1 };
}

export function resolveMaxClusterNetDeltaPct(deltaCluster: string): number {
  switch (deltaCluster) {
    case "CRYPTO_BETA":
      return DEFAULT_MAX_CRYPTO_NET_DELTA_PCT;
    case "FX_USD":
      return DEFAULT_MAX_FX_USD_NET_DELTA_PCT;
    case "METALS":
      return DEFAULT_MAX_METALS_NET_DELTA_PCT;
    case "EQUITY_BETA":
      return DEFAULT_MAX_EQUITY_BETA_NET_DELTA_PCT;
    default:
      return DEFAULT_MAX_CLUSTER_NET_DELTA_PCT;
  }
}

export function evaluateClusterNetDeltaGuard(params: {
  equity: number;
  symbol: string;
  side: "buy" | "sell" | "long" | "short";
  proposedNotionalUsd: number;
  positions: readonly PortfolioExposurePosition[];
  maxClusterNetDeltaPctOverride?: number | null;
  isReduceOnly?: boolean;
}): ClusterNetDeltaResult {
  const safeEquity = Number.isFinite(params.equity) && params.equity > 0 ? params.equity : 0;
  const cleanProposed =
    Number.isFinite(params.proposedNotionalUsd) && params.proposedNotionalUsd > 0 ? params.proposedNotionalUsd : 0;
  const { deltaCluster, sideSign } = resolveDeltaClusterAndSign(params.symbol, params.side);
  const maxClusterNetDeltaPct =
    typeof params.maxClusterNetDeltaPctOverride === "number" &&
    Number.isFinite(params.maxClusterNetDeltaPctOverride) &&
    params.maxClusterNetDeltaPctOverride > 0
      ? params.maxClusterNetDeltaPctOverride
      : resolveMaxClusterNetDeltaPct(deltaCluster);
  const maxClusterNetDeltaUsd = safeEquity * (maxClusterNetDeltaPct / 100.0);

  let currentNetDeltaUsd = 0;
  if (deltaCluster.length > 0 && Array.isArray(params.positions)) {
    for (const pos of params.positions) {
      if (!pos || typeof pos !== "object" || !Number.isFinite(pos.notionalUsd) || Math.abs(pos.notionalUsd) <= 1e-6) continue;
      const mapped = resolveDeltaClusterAndSign(pos.symbol, pos.side);
      if (mapped.deltaCluster === deltaCluster) {
        currentNetDeltaUsd += mapped.sideSign * Math.abs(pos.notionalUsd);
      }
    }
  }

  const proposedSignedUsd = sideSign * cleanProposed;
  const projectedNetDeltaUsd = currentNetDeltaUsd + proposedSignedUsd;
  const absCurrent = Math.abs(currentNetDeltaUsd);
  const absProjected = Math.abs(projectedNetDeltaUsd);
  const isRiskReducing = cleanProposed > 0 && absProjected < absCurrent - 1e-6;
  const absProjectedNetDeltaPct = safeEquity > 0 ? (absProjected / safeEquity) * 100.0 : absProjected > 0 ? Infinity : 0;
  const headroomUsd = Math.max(0, maxClusterNetDeltaUsd - absCurrent);
  const wouldExceed =
    cleanProposed > 0 && !isRiskReducing && absProjected > maxClusterNetDeltaUsd + 1e-6;

  if (params.isReduceOnly === true) {
    return {
      allowed: true,
      reason: null,
      deltaCluster,
      sideSign,
      currentNetDeltaUsd,
      projectedNetDeltaUsd,
      absProjectedNetDeltaPct,
      maxClusterNetDeltaPct,
      maxClusterNetDeltaUsd,
      headroomUsd,
      isRiskReducing,
      exemptedReduceOnly: wouldExceed,
    };
  }

  return {
    allowed: !wouldExceed,
    reason: wouldExceed ? "CLUSTER_NET_DELTA_CAP_EXCEEDED" : null,
    deltaCluster,
    sideSign,
    currentNetDeltaUsd,
    projectedNetDeltaUsd,
    absProjectedNetDeltaPct,
    maxClusterNetDeltaPct,
    maxClusterNetDeltaUsd,
    headroomUsd,
    isRiskReducing,
    exemptedReduceOnly: false,
  };
}

export const DEFAULT_MIN_PYRAMID_GAIN_R = 1.0;
export const DEFAULT_MAX_PYRAMID_LEGS = 2;
export const DEFAULT_PYRAMID_DECAY_FACTOR = 0.5;

export type PyramidingRejectReason =
  | "INVALID_PYRAMID_INPUT"
  | "ANTI_MARTINGALE_LOSING_POSITION"
  | "MAX_PYRAMID_LEGS_REACHED"
  | "MIN_PYRAMID_GAIN_R_NOT_MET"
  | "BREAKEVEN_STOP_REQUIRED"
  | "PYRAMID_SIZE_CAP_EXCEEDED";

export interface PyramidingScaleInResult {
  allowed: boolean;
  isScaleIn: boolean;
  reason: PyramidingRejectReason | null;
  unrealizedR: number;
  stopProtectedAtBreakeven: boolean;
  nextScaleInLeg: number;
  maxAddNotionalUsd: number;
  recommendedAddNotionalUsd: number;
}

function normalizePosSide(side: string | null | undefined): "long" | "short" | null {
  if (typeof side !== "string") return null;
  const s = side.replace(EXP_HIDDEN_CHARS_RE, "").trim().toLowerCase();
  if (s === "buy" || s === "long") return "long";
  if (s === "sell" || s === "short") return "short";
  return null;
}

/**
 * Anti-Martingale Pyramiding & Winner-Scale-In Guard:
 * Strictly blocks adding to losing positions, requires `>= +1.0R` unrealized gain,
 * requires a breakeven-protected active stop, caps scale-ins at `2` legs, and tapers
 * max add size (`0.5x`, `0.25x` of base notional).
 * Exact `<= 1e-6` parity with Mobile `ExposureDeltaGuard.kt`.
 */
export function evaluatePyramidingScaleInGuard(params: {
  orderSide: "buy" | "sell" | "long" | "short";
  positionSide?: "buy" | "sell" | "long" | "short" | null;
  entryPrice: number;
  currentPrice: number;
  initialStopPrice: number;
  currentStopPrice: number;
  baseNotionalUsd: number;
  proposedAddNotionalUsd: number;
  existingScaleInLegs?: number;
  minGainR?: number;
  maxScaleInLegs?: number;
  decayFactor?: number;
}): PyramidingScaleInResult {
  const orderDir = normalizePosSide(params.orderSide);
  const posDir = normalizePosSide(params.positionSide);
  const cleanAdd =
    Number.isFinite(params.proposedAddNotionalUsd) && params.proposedAddNotionalUsd > 0
      ? params.proposedAddNotionalUsd
      : 0;
  const cleanBase = Number.isFinite(params.baseNotionalUsd) && params.baseNotionalUsd > 0 ? params.baseNotionalUsd : 0;

  // Fresh entry or opposite-direction order (reduce/hedge) is not pyramiding.
  if (!posDir || cleanBase <= 0 || (orderDir !== null && orderDir !== posDir)) {
    return {
      allowed: true,
      isScaleIn: false,
      reason: null,
      unrealizedR: 0,
      stopProtectedAtBreakeven: false,
      nextScaleInLeg: 0,
      maxAddNotionalUsd: cleanAdd,
      recommendedAddNotionalUsd: cleanAdd,
    };
  }

  const oneR = Math.abs(params.entryPrice - params.initialStopPrice);
  if (
    !orderDir ||
    !Number.isFinite(params.entryPrice) || params.entryPrice <= 0 ||
    !Number.isFinite(params.currentPrice) || params.currentPrice <= 0 ||
    !Number.isFinite(params.initialStopPrice) || params.initialStopPrice <= 0 ||
    !Number.isFinite(params.currentStopPrice) || params.currentStopPrice <= 0 ||
    !Number.isFinite(oneR) || oneR <= 1e-9
  ) {
    return {
      allowed: false,
      isScaleIn: true,
      reason: "INVALID_PYRAMID_INPUT",
      unrealizedR: 0,
      stopProtectedAtBreakeven: false,
      nextScaleInLeg: 0,
      maxAddNotionalUsd: 0,
      recommendedAddNotionalUsd: 0,
    };
  }

  const legs = Math.max(0, Math.floor(Number.isFinite(params.existingScaleInLegs) ? params.existingScaleInLegs! : 0));
  const minGainR =
    params.minGainR !== undefined && Number.isFinite(params.minGainR) && params.minGainR > 0
      ? params.minGainR
      : DEFAULT_MIN_PYRAMID_GAIN_R;
  const maxLegs =
    params.maxScaleInLegs !== undefined && Number.isFinite(params.maxScaleInLegs) && params.maxScaleInLegs >= 0
      ? Math.floor(params.maxScaleInLegs)
      : DEFAULT_MAX_PYRAMID_LEGS;
  const decay =
    params.decayFactor !== undefined && Number.isFinite(params.decayFactor) && params.decayFactor > 0 && params.decayFactor <= 1
      ? params.decayFactor
      : DEFAULT_PYRAMID_DECAY_FACTOR;

  const signedMove = posDir === "long" ? params.currentPrice - params.entryPrice : params.entryPrice - params.currentPrice;
  const unrealizedR = signedMove / oneR;
  const stopProtectedAtBreakeven =
    posDir === "long"
      ? params.currentStopPrice >= params.entryPrice - 1e-9
      : params.currentStopPrice <= params.entryPrice + 1e-9;
  const maxAddNotionalUsd = cleanBase * decay ** (legs + 1);
  const recommendedAddNotionalUsd = Math.min(cleanAdd, maxAddNotionalUsd);

  let reason: PyramidingRejectReason | null = null;
  if (unrealizedR < -1e-6) {
    reason = "ANTI_MARTINGALE_LOSING_POSITION";
  } else if (legs >= maxLegs) {
    reason = "MAX_PYRAMID_LEGS_REACHED";
  } else if (unrealizedR < minGainR - 1e-6) {
    reason = "MIN_PYRAMID_GAIN_R_NOT_MET";
  } else if (!stopProtectedAtBreakeven) {
    reason = "BREAKEVEN_STOP_REQUIRED";
  } else if (cleanAdd > maxAddNotionalUsd + 1e-6) {
    reason = "PYRAMID_SIZE_CAP_EXCEEDED";
  }

  return {
    allowed: reason === null,
    isScaleIn: true,
    reason,
    unrealizedR,
    stopProtectedAtBreakeven,
    nextScaleInLeg: reason === null ? legs + 1 : legs,
    maxAddNotionalUsd,
    recommendedAddNotionalUsd: reason === null || reason === "PYRAMID_SIZE_CAP_EXCEEDED" ? recommendedAddNotionalUsd : 0,
  };
}
