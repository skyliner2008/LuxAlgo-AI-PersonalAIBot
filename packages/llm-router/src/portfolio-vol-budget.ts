/**
 * Correlation-Adjusted Portfolio Volatility Budget Guard.
 * Computes signed portfolio annualized volatility across correlation clusters (reusing
 * `resolveCorrelationCluster` from `./correlation-cluster.js` in a strict acyclic DAG):
 *  - Same cluster pair correlation defaults to `0.85` (cross-cluster `0.20`, self `1.0`).
 *  - Opposite-side same-cluster hedges yield negative marginal volatility and pass cleanly
 *    (even when already above budget -> `HEDGE_VOL_REDUCTION`).
 *  - Risk-adding entries breaching `maxPortfolioAnnualVolPct` solve the exact quadratic cap
 *    scale `s* ∈ [minTaperScale, 1.0]` (`VOL_BUDGET_TAPERED`); below `minTaperScale` or when
 *    already saturated -> fail-closed `VOL_BUDGET_BLOCKED` (`0x`).
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Mobile `state/PortfolioVolBudget.kt`.
 */

import { resolveCorrelationCluster } from "./correlation-cluster.js";

export const PORTFOLIO_VOL_BUDGET_DEFAULT_MAX_PCT = 15.0;
export const PORTFOLIO_VOL_BUDGET_DEFAULT_SAME_CLUSTER_CORR = 0.85;
export const PORTFOLIO_VOL_BUDGET_DEFAULT_CROSS_CLUSTER_CORR = 0.20;
export const PORTFOLIO_VOL_BUDGET_DEFAULT_MIN_TAPER_SCALE = 0.25;

export type PortfolioVolBudgetBand =
  | "EXIT_EXEMPT"
  | "INVALID_VOL_BUDGET_INPUT"
  | "CLEAR_FULL"
  | "HEDGE_VOL_REDUCTION"
  | "VOL_BUDGET_TAPERED"
  | "VOL_BUDGET_BLOCKED";

export type PortfolioVolBudgetReason =
  | "INVALID_PORTFOLIO_VOL_INPUT"
  | "PORTFOLIO_VOL_BUDGET_TAPERED"
  | "PORTFOLIO_VOL_BUDGET_EXCEEDED";

export interface PortfolioVolPosition {
  symbol: string;
  side: "long" | "short";
  notionalUsd: number;
  annualVolPct: number;
}

export interface PortfolioVolBudgetInput {
  equity: number;
  existingPositions: readonly PortfolioVolPosition[];
  candidate: PortfolioVolPosition;
  maxPortfolioAnnualVolPct?: number;
  sameClusterCorrelation?: number;
  crossClusterCorrelation?: number;
  minTaperScale?: number;
  taperEnabled?: boolean;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface PortfolioVolBudgetResult {
  allowed: boolean;
  band: PortfolioVolBudgetBand;
  reason: PortfolioVolBudgetReason | null;
  candidateCluster: string;
  currentPortfolioVolPct: number;
  projectedPortfolioVolPct: number;
  finalPortfolioVolPct: number;
  marginalVolPct: number;
  maxPortfolioAnnualVolPct: number;
  scaleFactor: number;
  riskMultiplier: number;
  finalNotionalUsd: number;
  hedgeReducedRisk: boolean;
  exemptedExit: boolean;
}

function clampUnit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0.0, Math.min(1.0, value));
}

function signedVolContrib(pos: PortfolioVolPosition, equity: number): number {
  const sign = pos.side === "short" ? -1.0 : 1.0;
  return sign * (Math.abs(pos.notionalUsd) / equity) * pos.annualVolPct;
}

function pairCorr(
  clusterA: string,
  clusterB: string,
  sameClusterCorr: number,
  crossClusterCorr: number,
): number {
  if (clusterA && clusterA === clusterB) return sameClusterCorr;
  return crossClusterCorr;
}

export function evaluatePortfolioVolBudget(
  input: PortfolioVolBudgetInput,
): PortfolioVolBudgetResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const maxVolPct =
    input.maxPortfolioAnnualVolPct !== undefined &&
    Number.isFinite(input.maxPortfolioAnnualVolPct) &&
    input.maxPortfolioAnnualVolPct > 0
      ? input.maxPortfolioAnnualVolPct
      : PORTFOLIO_VOL_BUDGET_DEFAULT_MAX_PCT;
  const sameCorr = clampUnit(
    input.sameClusterCorrelation,
    PORTFOLIO_VOL_BUDGET_DEFAULT_SAME_CLUSTER_CORR,
  );
  const crossCorr = clampUnit(
    input.crossClusterCorrelation,
    PORTFOLIO_VOL_BUDGET_DEFAULT_CROSS_CLUSTER_CORR,
  );
  const minTaperScale =
    input.minTaperScale !== undefined &&
    Number.isFinite(input.minTaperScale) &&
    input.minTaperScale > 0 &&
    input.minTaperScale <= 1
      ? input.minTaperScale
      : PORTFOLIO_VOL_BUDGET_DEFAULT_MIN_TAPER_SCALE;
  const taperEnabled = input.taperEnabled !== false;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;
  const candidateCluster = resolveCorrelationCluster(input.candidate.symbol);
  const candidateNotional =
    Number.isFinite(input.candidate.notionalUsd) && input.candidate.notionalUsd >= 0
      ? input.candidate.notionalUsd
      : 0;

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      candidateCluster,
      currentPortfolioVolPct: 0,
      projectedPortfolioVolPct: 0,
      finalPortfolioVolPct: 0,
      marginalVolPct: 0,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      finalNotionalUsd: candidateNotional,
      hedgeReducedRisk: false,
      exemptedExit: true,
    };
  }

  const invalidEquity = !Number.isFinite(input.equity) || input.equity <= 0;
  const invalidCandidate =
    !Number.isFinite(input.candidate.notionalUsd) ||
    input.candidate.notionalUsd < 0 ||
    !Number.isFinite(input.candidate.annualVolPct) ||
    input.candidate.annualVolPct < 0;
  const cleanExisting: Array<{ cluster: string; pos: PortfolioVolPosition }> = [];
  let invalidExisting = false;
  for (const pos of input.existingPositions) {
    if (!Number.isFinite(pos.notionalUsd) || !Number.isFinite(pos.annualVolPct) || pos.annualVolPct < 0) {
      invalidExisting = true;
      break;
    }
    if (Math.abs(pos.notionalUsd) <= 1e-6) continue;
    cleanExisting.push({ cluster: resolveCorrelationCluster(pos.symbol), pos });
  }

  if (invalidEquity || invalidCandidate || invalidExisting) {
    return {
      allowed: false,
      band: "INVALID_VOL_BUDGET_INPUT",
      reason: "INVALID_PORTFOLIO_VOL_INPUT",
      candidateCluster,
      currentPortfolioVolPct: 0,
      projectedPortfolioVolPct: 0,
      finalPortfolioVolPct: 0,
      marginalVolPct: 0,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      finalNotionalUsd: 0,
      hedgeReducedRisk: false,
      exemptedExit: false,
    };
  }

  const contribs = cleanExisting.map((item) => signedVolContrib(item.pos, input.equity));
  let var0 = 0;
  for (let i = 0; i < contribs.length; i++) {
    const xi = contribs[i]!;
    const ci = cleanExisting[i]!.cluster;
    for (let j = 0; j < contribs.length; j++) {
      const rho = i === j ? 1.0 : pairCorr(ci, cleanExisting[j]!.cluster, sameCorr, crossCorr);
      var0 += xi * contribs[j]! * rho;
    }
  }
  var0 = Math.max(0, var0);
  const currentVolPct = Math.sqrt(var0);

  if (candidateNotional <= 1e-6 || input.candidate.annualVolPct <= 1e-9) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      candidateCluster,
      currentPortfolioVolPct: currentVolPct,
      projectedPortfolioVolPct: currentVolPct,
      finalPortfolioVolPct: currentVolPct,
      marginalVolPct: 0,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      finalNotionalUsd: candidateNotional,
      hedgeReducedRisk: false,
      exemptedExit: false,
    };
  }

  const xc = signedVolContrib(input.candidate, input.equity);
  let cov = 0;
  for (let i = 0; i < contribs.length; i++) {
    const rho = pairCorr(cleanExisting[i]!.cluster, candidateCluster, sameCorr, crossCorr);
    cov += contribs[i]! * xc * rho;
  }
  const varC = xc * xc;
  const varP = Math.max(0, var0 + 2 * cov + varC);
  const projectedVolPct = Math.sqrt(varP);
  const marginalVolPct = projectedVolPct - currentVolPct;
  const hedgeReducedRisk = marginalVolPct < -1e-9;

  if (projectedVolPct <= maxVolPct + 1e-9) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      candidateCluster,
      currentPortfolioVolPct: currentVolPct,
      projectedPortfolioVolPct: projectedVolPct,
      finalPortfolioVolPct: projectedVolPct,
      marginalVolPct,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      finalNotionalUsd: candidateNotional,
      hedgeReducedRisk,
      exemptedExit: false,
    };
  }

  // Already above budget, but this candidate strictly reduces portfolio volatility (hedge relief).
  if (hedgeReducedRisk) {
    return {
      allowed: true,
      band: "HEDGE_VOL_REDUCTION",
      reason: null,
      candidateCluster,
      currentPortfolioVolPct: currentVolPct,
      projectedPortfolioVolPct: projectedVolPct,
      finalPortfolioVolPct: projectedVolPct,
      marginalVolPct,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      finalNotionalUsd: candidateNotional,
      hedgeReducedRisk: true,
      exemptedExit: false,
    };
  }

  const maxVar = maxVolPct * maxVolPct;
  if (var0 >= maxVar - 1e-12 || !taperEnabled) {
    return {
      allowed: false,
      band: "VOL_BUDGET_BLOCKED",
      reason: "PORTFOLIO_VOL_BUDGET_EXCEEDED",
      candidateCluster,
      currentPortfolioVolPct: currentVolPct,
      projectedPortfolioVolPct: projectedVolPct,
      finalPortfolioVolPct: currentVolPct,
      marginalVolPct,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      finalNotionalUsd: 0,
      hedgeReducedRisk: false,
      exemptedExit: false,
    };
  }

  // Solve varC * s^2 + 2 * cov * s + (var0 - maxVar) = 0 for the positive root s* in (0, 1].
  const b = 2 * cov;
  const c = var0 - maxVar;
  const disc = Math.max(0, b * b - 4 * varC * c);
  const sStar = Math.max(0, Math.min(1.0, (-b + Math.sqrt(disc)) / (2 * varC)));
  if (sStar < minTaperScale - 1e-9) {
    return {
      allowed: false,
      band: "VOL_BUDGET_BLOCKED",
      reason: "PORTFOLIO_VOL_BUDGET_EXCEEDED",
      candidateCluster,
      currentPortfolioVolPct: currentVolPct,
      projectedPortfolioVolPct: projectedVolPct,
      finalPortfolioVolPct: currentVolPct,
      marginalVolPct,
      maxPortfolioAnnualVolPct: maxVolPct,
      scaleFactor: 0,
      riskMultiplier: 0,
      finalNotionalUsd: 0,
      hedgeReducedRisk: false,
      exemptedExit: false,
    };
  }

  const scaleFactor = Math.min(1.0, Math.max(minTaperScale, sStar));
  const finalVolPct = Math.sqrt(Math.max(0, var0 + 2 * cov * scaleFactor + varC * scaleFactor * scaleFactor));
  return {
    allowed: true,
    band: "VOL_BUDGET_TAPERED",
    reason: "PORTFOLIO_VOL_BUDGET_TAPERED",
    candidateCluster,
    currentPortfolioVolPct: currentVolPct,
    projectedPortfolioVolPct: projectedVolPct,
    finalPortfolioVolPct: finalVolPct,
    marginalVolPct,
    maxPortfolioAnnualVolPct: maxVolPct,
    scaleFactor,
    riskMultiplier: safeBase * scaleFactor,
    finalNotionalUsd: candidateNotional * scaleFactor,
    hedgeReducedRisk: false,
    exemptedExit: false,
  };
}
