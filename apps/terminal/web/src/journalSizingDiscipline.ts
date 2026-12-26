export type SizingDisciplineTier =
  | "empty"
  | "insufficient"
  | "disciplined"
  | "erratic"
  | "tilted";

export const OVERSIZED_MEDIAN_MULT = 1.5;
export const ERRATIC_CV_THRESHOLD = 0.45;
export const ERRATIC_SHARE_THRESHOLD = 0.25;
export const MIN_TRADES_FOR_AUDIT = 3;

export interface SizingTradeLike {
  status?: string | null;
  quantity?: number | null;
  avgEntry?: number | null;
  netPnl?: number | null;
}

export interface SizingBucketStats {
  count: number;
  wins: number;
  winRatePct: number;
  netPnl: number;
}

export interface JournalSizingDisciplineSummary {
  totalClosed: number;
  medianNotional: number;
  meanNotional: number;
  maxNotional: number;
  maxToMedianRatio: number;
  cv: number;
  oversizedThreshold: number;
  oversized: SizingBucketStats;
  disciplined: SizingBucketStats;
  tier: SizingDisciplineTier;
}

const EPS = 1e-9;

function buildBucket(rows: readonly number[]): SizingBucketStats {
  const count = rows.length;
  if (count === 0) {
    return { count: 0, wins: 0, winRatePct: 0, netPnl: 0 };
  }
  let wins = 0;
  let netPnl = 0;
  for (const pnl of rows) {
    if (pnl > EPS) wins += 1;
    netPnl += pnl;
  }
  return {
    count,
    wins,
    winRatePct: (wins / count) * 100,
    netPnl,
  };
}

function computeMedian(sorted: readonly number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  const hi = sorted[mid] ?? 0;
  if (n % 2 === 1) return hi;
  const lo = sorted[mid - 1] ?? hi;
  return (lo + hi) * 0.5;
}

/**
 * Pure TS position-sizing discipline & oversized-trade tilt audit for `JournalTab`.
 * Computes closed-trade notional median and CV, flags trades `>= 1.5x` median,
 * and contrasts oversized vs disciplined win rate and net PnL.
 */
export function computeJournalSizingDiscipline(
  trades: readonly SizingTradeLike[] | null | undefined,
): JournalSizingDisciplineSummary {
  const samples: Array<{ notional: number; netPnl: number }> = [];
  if (Array.isArray(trades)) {
    for (const tr of trades) {
      if (!tr) continue;
      const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
      if (status === "open") continue;
      if (
        typeof tr.quantity !== "number" ||
        typeof tr.avgEntry !== "number" ||
        typeof tr.netPnl !== "number" ||
        !Number.isFinite(tr.quantity) ||
        !Number.isFinite(tr.avgEntry) ||
        !Number.isFinite(tr.netPnl) ||
        tr.quantity <= 0 ||
        tr.avgEntry <= 0
      ) {
        continue;
      }
      const notional = tr.quantity * tr.avgEntry;
      if (!Number.isFinite(notional) || notional <= 0) continue;
      samples.push({ notional, netPnl: tr.netPnl });
    }
  }

  const totalClosed = samples.length;
  if (totalClosed === 0) {
    return {
      totalClosed: 0,
      medianNotional: 0,
      meanNotional: 0,
      maxNotional: 0,
      maxToMedianRatio: 0,
      cv: 0,
      oversizedThreshold: 0,
      oversized: buildBucket([]),
      disciplined: buildBucket([]),
      tier: "empty",
    };
  }

  const sortedNotionals = samples.map((s) => s.notional).sort((a, b) => a - b);
  const medianNotional = computeMedian(sortedNotionals);
  const meanNotional =
    sortedNotionals.reduce((acc, v) => acc + v, 0) / totalClosed;
  const maxNotional = sortedNotionals[totalClosed - 1] ?? 0;
  const variance =
    sortedNotionals.reduce((acc, v) => acc + (v - meanNotional) ** 2, 0) / totalClosed;
  const stdDev = Math.sqrt(Math.max(0, variance));
  const cv = meanNotional > EPS ? stdDev / meanNotional : 0;
  const maxToMedianRatio = medianNotional > EPS ? maxNotional / medianNotional : 0;
  const oversizedThreshold = medianNotional * OVERSIZED_MEDIAN_MULT;

  const oversizedPnls: number[] = [];
  const disciplinedPnls: number[] = [];
  for (const s of samples) {
    if (s.notional >= oversizedThreshold - EPS) {
      oversizedPnls.push(s.netPnl);
    } else {
      disciplinedPnls.push(s.netPnl);
    }
  }

  const oversized = buildBucket(oversizedPnls);
  const disciplined = buildBucket(disciplinedPnls);

  let tier: SizingDisciplineTier;
  if (totalClosed < MIN_TRADES_FOR_AUDIT) {
    tier = "insufficient";
  } else if (oversized.count >= 1 && oversized.netPnl < -EPS) {
    tier = "tilted";
  } else if (
    cv >= ERRATIC_CV_THRESHOLD ||
    oversized.count / totalClosed >= ERRATIC_SHARE_THRESHOLD
  ) {
    tier = "erratic";
  } else {
    tier = "disciplined";
  }

  return {
    totalClosed,
    medianNotional,
    meanNotional,
    maxNotional,
    maxToMedianRatio,
    cv,
    oversizedThreshold,
    oversized,
    disciplined,
    tier,
  };
}
