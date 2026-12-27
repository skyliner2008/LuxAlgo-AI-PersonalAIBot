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
  const s = side.trim().toLowerCase();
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
  if (deltaCluster.length > 0) {
    for (const pos of params.positions) {
      if (!Number.isFinite(pos.notionalUsd) || Math.abs(pos.notionalUsd) <= 1e-6) continue;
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
