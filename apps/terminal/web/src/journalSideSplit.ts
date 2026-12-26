export type DirectionalSide = "long" | "short";
export type DominantEdgeSide = "long" | "short" | "balanced" | "insufficient";

export interface SideSplitTradeLike {
  direction?: string | null;
  status?: string | null;
  netPnl?: number | null;
}

export interface DirectionalSideMetrics {
  side: DirectionalSide;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  grossWin: number;
  grossLoss: number;
  netPnl: number;
  profitFactor: number | null;
  profitFactorIsInfinite: boolean;
  expectancyUsd: number | null;
  sharePct: number;
}

export interface JournalSideSplitSummary {
  totalClosed: number;
  skippedOpen: number;
  long: DirectionalSideMetrics;
  short: DirectionalSideMetrics;
  dominantSide: DominantEdgeSide;
  edgeGapUsd: number | null;
}

const EPS = 1e-9;

function makeBucket(side: DirectionalSide): DirectionalSideMetrics {
  return {
    side,
    trades: 0,
    wins: 0,
    losses: 0,
    breakevens: 0,
    winRatePct: null,
    grossWin: 0,
    grossLoss: 0,
    netPnl: 0,
    profitFactor: null,
    profitFactorIsInfinite: false,
    expectancyUsd: null,
    sharePct: 0,
  };
}

function finalizeBucket(bucket: DirectionalSideMetrics, totalClosed: number): void {
  if (bucket.trades > 0) {
    bucket.winRatePct = (bucket.wins / bucket.trades) * 100;
    bucket.expectancyUsd = bucket.netPnl / bucket.trades;
  }
  bucket.sharePct = totalClosed > 0 ? (bucket.trades / totalClosed) * 100 : 0;
  if (bucket.grossLoss > EPS) {
    bucket.profitFactor = bucket.grossWin / bucket.grossLoss;
    bucket.profitFactorIsInfinite = false;
  } else if (bucket.grossWin > EPS) {
    bucket.profitFactor = null;
    bucket.profitFactorIsInfinite = true;
  } else {
    bucket.profitFactor = null;
    bucket.profitFactorIsInfinite = false;
  }
}

/**
 * Pure TS directional split comparing closed `long` vs `short` trades with
 * win rate, profit factor, per-trade expectancy ($), and sample-gated edge badge.
 */
export function computeJournalSideSplit(
  trades: readonly SideSplitTradeLike[],
  minSamplePerSide = 2,
): JournalSideSplitSummary {
  const minSample = Number.isFinite(minSamplePerSide) && minSamplePerSide >= 1
    ? Math.floor(minSamplePerSide)
    : 2;
  const long = makeBucket("long");
  const short = makeBucket("short");
  let skippedOpen = 0;

  for (const tr of trades) {
    if (!tr) continue;
    const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
    if (status === "open") {
      skippedOpen += 1;
      continue;
    }
    const dir = typeof tr.direction === "string" ? tr.direction.trim().toLowerCase() : "";
    const bucket = dir === "long" ? long : dir === "short" ? short : null;
    if (!bucket) continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;

    bucket.trades += 1;
    bucket.netPnl += tr.netPnl;
    if (tr.netPnl > EPS) {
      bucket.wins += 1;
      bucket.grossWin += tr.netPnl;
    } else if (tr.netPnl < -EPS) {
      bucket.losses += 1;
      bucket.grossLoss += Math.abs(tr.netPnl);
    } else {
      bucket.breakevens += 1;
    }
  }

  const totalClosed = long.trades + short.trades;
  finalizeBucket(long, totalClosed);
  finalizeBucket(short, totalClosed);

  const edgeGapUsd =
    long.expectancyUsd !== null && short.expectancyUsd !== null
      ? long.expectancyUsd - short.expectancyUsd
      : null;

  let dominantSide: DominantEdgeSide = "insufficient";
  if (long.trades >= minSample && short.trades >= minSample && edgeGapUsd !== null) {
    if (Math.abs(edgeGapUsd) <= 1e-6) {
      dominantSide = "balanced";
    } else {
      dominantSide = edgeGapUsd > 0 ? "long" : "short";
    }
  }

  return {
    totalClosed,
    skippedOpen,
    long,
    short,
    dominantSide,
    edgeGapUsd,
  };
}

export function formatSideProfitFactor(metrics: DirectionalSideMetrics): string {
  if (metrics.profitFactorIsInfinite) return "∞";
  if (metrics.profitFactor === null || !Number.isFinite(metrics.profitFactor)) return "—";
  return metrics.profitFactor.toFixed(2);
}
