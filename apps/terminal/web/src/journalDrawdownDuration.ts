export type DrawdownDurationTier =
  | "at_peak"
  | "recovering"
  | "underwater"
  | "deep_dd"
  | "no_data";

export interface EquityPointLike {
  t?: string | null;
  cumNetPnl?: number | null;
}

export interface DrawdownDurationSummary {
  pointCount: number;
  episodeCount: number;
  currentlyUnderwater: boolean;
  peakUsd: number;
  currentEquityUsd: number;
  currentDrawdownUsd: number;
  maxDrawdownUsd: number;
  currentUnderwaterTrades: number;
  currentUnderwaterDays: number | null;
  maxUnderwaterTrades: number;
  maxUnderwaterDays: number | null;
  recoveryProgressPct: number;
  tier: DrawdownDurationTier;
}

const EPS = 1e-9;
const MS_PER_DAY = 86_400_000;

function parseMs(raw: string | null | undefined): number | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function formatUnderwaterSpan(trades: number, days: number | null): string {
  if (trades <= 0) return "—";
  if (days !== null && Number.isFinite(days) && days > 0) {
    const dayTxt = days >= 10 ? `${Math.round(days)}d` : `${days.toFixed(1)}d`;
    return `${trades}t · ${dayTxt}`;
  }
  return `${trades}t`;
}

/**
 * Pure TS analyzer computing underwater drawdown duration (trades & days),
 * peak-to-trough depth, episode count, and recovery progress `%` from cumulative equity points.
 * Uses $0 as initial baseline high-water mark so an opening loss immediately registers underwater.
 */
export function computeJournalDrawdownDuration(
  points: readonly EquityPointLike[],
): DrawdownDurationSummary {
  const valid = points
    .map((pt, idx) => ({
      idx,
      ms: parseMs(pt?.t),
      val: pt?.cumNetPnl,
    }))
    .filter((pt): pt is { idx: number; ms: number | null; val: number } =>
      typeof pt.val === "number" && Number.isFinite(pt.val),
    );

  if (valid.length === 0) {
    return {
      pointCount: 0,
      episodeCount: 0,
      currentlyUnderwater: false,
      peakUsd: 0,
      currentEquityUsd: 0,
      currentDrawdownUsd: 0,
      maxDrawdownUsd: 0,
      currentUnderwaterTrades: 0,
      currentUnderwaterDays: null,
      maxUnderwaterTrades: 0,
      maxUnderwaterDays: null,
      recoveryProgressPct: 100,
      tier: "no_data",
    };
  }

  const ordered = valid.every((p) => p.ms !== null)
    ? valid.slice().sort((a, b) => (a.ms! - b.ms!) || (a.idx - b.idx))
    : valid;

  let peakUsd = 0;
  let peakMs: number | null = ordered[0]!.ms;
  let maxDrawdownUsd = 0;

  let inDrawdown = false;
  let episodeCount = 0;
  let curTrades = 0;
  let curDays: number | null = null;
  let episodeTroughVal = 0;

  let maxTrades = 0;
  let maxDays: number | null = null;

  for (const pt of ordered) {
    if (pt.val >= peakUsd - EPS) {
      peakUsd = pt.val;
      peakMs = pt.ms;
      inDrawdown = false;
      curTrades = 0;
      curDays = null;
      episodeTroughVal = pt.val;
    } else {
      const dd = peakUsd - pt.val;
      if (dd > maxDrawdownUsd) maxDrawdownUsd = dd;

      if (!inDrawdown) {
        inDrawdown = true;
        episodeCount += 1;
        curTrades = 1;
        episodeTroughVal = pt.val;
      } else {
        curTrades += 1;
        if (pt.val < episodeTroughVal) episodeTroughVal = pt.val;
      }

      if (peakMs !== null && pt.ms !== null && pt.ms >= peakMs) {
        curDays = (pt.ms - peakMs) / MS_PER_DAY;
      } else {
        curDays = null;
      }

      if (curTrades > maxTrades) maxTrades = curTrades;
      if (curDays !== null && (maxDays === null || curDays > maxDays)) {
        maxDays = curDays;
      }
    }
  }

  const currentEquityUsd = ordered[ordered.length - 1]!.val;
  const currentDrawdownUsd = inDrawdown ? Math.max(0, peakUsd - currentEquityUsd) : 0;

  let recoveryProgressPct = 100;
  if (inDrawdown) {
    const depth = peakUsd - episodeTroughVal;
    if (depth > EPS) {
      recoveryProgressPct = Math.max(
        0,
        Math.min(100, ((currentEquityUsd - episodeTroughVal) / depth) * 100),
      );
    } else {
      recoveryProgressPct = 0;
    }
  }

  const tier: DrawdownDurationTier = !inDrawdown
    ? "at_peak"
    : recoveryProgressPct >= 50
      ? "recovering"
      : curTrades >= 5
        ? "deep_dd"
        : "underwater";

  return {
    pointCount: ordered.length,
    episodeCount,
    currentlyUnderwater: inDrawdown,
    peakUsd,
    currentEquityUsd,
    currentDrawdownUsd,
    maxDrawdownUsd,
    currentUnderwaterTrades: inDrawdown ? curTrades : 0,
    currentUnderwaterDays: inDrawdown ? curDays : null,
    maxUnderwaterTrades: maxTrades,
    maxUnderwaterDays: maxDays,
    recoveryProgressPct,
    tier,
  };
}
