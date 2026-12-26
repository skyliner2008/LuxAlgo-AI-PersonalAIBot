export type HoldBucketId = "lt15m" | "15m-1h" | "1h-4h" | "gt4h";

export interface HoldDurationTradeLike {
  status?: string;
  openedAt?: string;
  closedAt?: string;
  netPnl?: number | null;
}

export interface HoldBucketRow {
  id: HoldBucketId;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnlUsd: number;
  avgPnlUsd: number | null;
  avgHoldMinutes: number | null;
}

export interface HoldBucketSummary {
  buckets: HoldBucketRow[];
  totalClosed: number;
  skippedCount: number;
  bestBucket: HoldBucketId | null;
  worstBucket: HoldBucketId | null;
}

const EPS = 1e-9;
const MS_PER_MIN = 60_000;
const FIFTEEN_MIN_MS = 15 * MS_PER_MIN;
const ONE_HOUR_MS = 60 * MS_PER_MIN;
const FOUR_HOURS_MS = 240 * MS_PER_MIN;

const BUCKET_ORDER: readonly HoldBucketId[] = ["lt15m", "15m-1h", "1h-4h", "gt4h"];
const BUCKET_LABELS: Record<HoldBucketId, string> = {
  lt15m: "<15m",
  "15m-1h": "15m–1h",
  "1h-4h": "1–4h",
  gt4h: "≥4h",
};

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function bucketForHoldMs(holdMs: number): HoldBucketId {
  if (holdMs < FIFTEEN_MIN_MS) return "lt15m";
  if (holdMs < ONE_HOUR_MS) return "15m-1h";
  if (holdMs < FOUR_HOURS_MS) return "1h-4h";
  return "gt4h";
}

/**
 * Buckets closed trades by hold duration (`<15m / 15m-1h / 1h-4h / >=4h`) using
 * `closedAt - openedAt` with strict non-negative timestamp guards and 1e-9 breakeven parity.
 */
export function computeJournalHoldBuckets(
  trades: readonly HoldDurationTradeLike[],
): HoldBucketSummary {
  const acc = new Map<
    HoldBucketId,
    { trades: number; wins: number; losses: number; breakevens: number; netPnlUsd: number; holdMsSum: number }
  >();
  for (const id of BUCKET_ORDER) {
    acc.set(id, { trades: 0, wins: 0, losses: 0, breakevens: 0, netPnlUsd: 0, holdMsSum: 0 });
  }

  let totalClosed = 0;
  let skippedCount = 0;

  for (const tr of trades) {
    if ((tr.status ?? "").toLowerCase() !== "closed") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) {
      skippedCount += 1;
      continue;
    }
    const openMs = parseValidMs(tr.openedAt);
    const closeMs = parseValidMs(tr.closedAt);
    if (openMs === null || closeMs === null || closeMs < openMs) {
      skippedCount += 1;
      continue;
    }
    const holdMs = closeMs - openMs;
    const row = acc.get(bucketForHoldMs(holdMs));
    if (!row) continue;

    row.trades += 1;
    row.netPnlUsd += tr.netPnl;
    row.holdMsSum += holdMs;
    if (tr.netPnl > EPS) row.wins += 1;
    else if (tr.netPnl < -EPS) row.losses += 1;
    else row.breakevens += 1;
    totalClosed += 1;
  }

  let bestBucket: HoldBucketId | null = null;
  let bestPnl = EPS;
  let worstBucket: HoldBucketId | null = null;
  let worstPnl = -EPS;

  for (const id of BUCKET_ORDER) {
    const row = acc.get(id)!;
    if (row.trades > 0 && row.netPnlUsd > bestPnl) {
      bestPnl = row.netPnlUsd;
      bestBucket = id;
    }
    if (row.trades > 0 && row.netPnlUsd < worstPnl) {
      worstPnl = row.netPnlUsd;
      worstBucket = id;
    }
  }

  const buckets: HoldBucketRow[] = BUCKET_ORDER.map((id) => {
    const row = acc.get(id)!;
    return {
      id,
      label: BUCKET_LABELS[id],
      trades: row.trades,
      wins: row.wins,
      losses: row.losses,
      breakevens: row.breakevens,
      winRatePct: row.trades > 0 ? (row.wins / row.trades) * 100 : null,
      netPnlUsd: row.netPnlUsd,
      avgPnlUsd: row.trades > 0 ? row.netPnlUsd / row.trades : null,
      avgHoldMinutes: row.trades > 0 ? row.holdMsSum / row.trades / MS_PER_MIN : null,
    };
  });

  return {
    buckets,
    totalClosed,
    skippedCount,
    bestBucket,
    worstBucket,
  };
}
