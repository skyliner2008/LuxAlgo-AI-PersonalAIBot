import { computePineSnapshotDelta, type PineRunSnapshot } from "./pineCompare.js";

export type PineCompareVerdict = "better" | "mixed" | "worse" | "even";

export interface PineCompareDeltaSummary {
  latestId: string;
  baselineId: string;
  netProfitUsd: number;
  maxDrawdownPp: number;
  winRatePp: number | null;
  profitFactorDelta: number | null;
  pfImproved: boolean;
  pfRegressed: boolean;
  ddImproved: boolean;
  score: number;
  verdict: PineCompareVerdict;
}

const EPS = 1e-6;

/**
 * Pure TS helper extending `computePineSnapshotDelta` from `pineCompare.ts` to compute
 * full WR%, PF, MaxDD, and Net P&L deltas plus an overall improvement verdict between
 * the active Pine backtest snapshot and a baseline snapshot.
 */
export function computePineCompareDelta(
  latest: PineRunSnapshot,
  baseline: PineRunSnapshot,
): PineCompareDeltaSummary {
  const base = computePineSnapshotDelta(latest, baseline);

  let profitFactorDelta: number | null = null;
  let pfImproved = false;
  let pfRegressed = false;
  if (latest.profitFactorInfinite && !baseline.profitFactorInfinite) {
    pfImproved = true;
  } else if (!latest.profitFactorInfinite && baseline.profitFactorInfinite) {
    pfRegressed = true;
  } else if (
    !latest.profitFactorInfinite &&
    !baseline.profitFactorInfinite &&
    latest.profitFactor !== null &&
    baseline.profitFactor !== null &&
    Number.isFinite(latest.profitFactor) &&
    Number.isFinite(baseline.profitFactor)
  ) {
    profitFactorDelta = latest.profitFactor - baseline.profitFactor;
    if (profitFactorDelta > 0.05) pfImproved = true;
    else if (profitFactorDelta < -0.05) pfRegressed = true;
  }

  let score = 0;
  if (base.netProfitUsd > EPS) score += 1;
  else if (base.netProfitUsd < -EPS) score -= 1;

  const ddImproved = base.maxDrawdownPp < -0.05;
  if (ddImproved) score += 1;
  else if (base.maxDrawdownPp > 0.05) score -= 1;

  if (base.winRatePp !== null) {
    if (base.winRatePp > 0.1) score += 1;
    else if (base.winRatePp < -0.1) score -= 1;
  }

  if (pfImproved) score += 1;
  else if (pfRegressed) score -= 1;

  const anyChange =
    Math.abs(base.netProfitUsd) > EPS ||
    Math.abs(base.maxDrawdownPp) > 0.05 ||
    (base.winRatePp !== null && Math.abs(base.winRatePp) > 0.1) ||
    pfImproved ||
    pfRegressed;

  const verdict: PineCompareVerdict = !anyChange
    ? "even"
    : score >= 2
      ? "better"
      : score <= -2
        ? "worse"
        : "mixed";

  return {
    latestId: latest.id,
    baselineId: baseline.id,
    netProfitUsd: base.netProfitUsd,
    maxDrawdownPp: base.maxDrawdownPp,
    winRatePp: base.winRatePp,
    profitFactorDelta,
    pfImproved,
    pfRegressed,
    ddImproved,
    score,
    verdict,
  };
}

export function formatDeltaUsd(usd: number): string {
  if (!Number.isFinite(usd)) return "—";
  const sign = usd > EPS ? "+" : usd < -EPS ? "-" : "";
  return `${sign}$${Math.abs(Math.round(usd)).toLocaleString()}`;
}

export function formatDeltaPp(pp: number | null): string {
  if (pp === null || !Number.isFinite(pp)) return "—";
  const sign = pp > 0.05 ? "+" : "";
  return `${sign}${pp.toFixed(1)}pp`;
}

export function formatDeltaPf(summary: PineCompareDeltaSummary): string {
  if (summary.pfImproved && summary.profitFactorDelta === null) return "→∞";
  if (summary.pfRegressed && summary.profitFactorDelta === null) return "↓∞";
  if (summary.profitFactorDelta === null || !Number.isFinite(summary.profitFactorDelta)) return "—";
  const sign = summary.profitFactorDelta > EPS ? "+" : "";
  return `${sign}${summary.profitFactorDelta.toFixed(2)}`;
}
