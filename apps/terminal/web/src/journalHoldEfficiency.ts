export type HoldEfficiencyBucketId = "lt15m" | "15m-2h" | "2h-1d" | "gt1d";

export interface HoldEfficiencyTradeLike {
  status?: string | null;
  openedAt?: string | null;
  closedAt?: string | null;
  netPnl?: number | null;
}

export interface HoldEfficiencyRow {
  id: HoldEfficiencyBucketId;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  netPnlUsd: number;
  expectancyUsd: number | null;
  avgHoldHours: number | null;
  /** Average USD earned per hour of capital lockup (`netPnl / totalHours`). */
  pnlPerHourUsd: number | null;
}

export interface JournalHoldEfficiencySummary {
  buckets: HoldEfficiencyRow[];
  totalClosed: number;
  skippedCount: number;
  bestExpectancyId: HoldEfficiencyBucketId | null;
  bestEfficiencyId: HoldEfficiencyBucketId | null;
}

const EPS = 1e-9;
const MS_PER_HOUR = 3_600_000;
const FIFTEEN_MIN_MS = 15 * 60_000;
const TWO_HOURS_MS = 2 * MS_PER_HOUR;
const ONE_DAY_MS = 24 * MS_PER_HOUR;
const MIN_HOURS_FLOOR = 1 / 60; // 1 minute floor avoids extreme $/hr blow-ups on 1s fills

const ORDER: readonly HoldEfficiencyBucketId[] = ["lt15m", "15m-2h", "2h-1d", "gt1d"];
const LABELS: Record<HoldEfficiencyBucketId, string> = {
  lt15m: "<15m",
  "15m-2h": "15m–2h",
  "2h-1d": "2h–1d",
  gt1d: ">1d",
};

function parseValidMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function classifyBucket(holdMs: number): HoldEfficiencyBucketId {
  if (holdMs < FIFTEEN_MIN_MS) return "lt15m";
  if (holdMs < TWO_HOURS_MS) return "15m-2h";
  if (holdMs < ONE_DAY_MS) return "2h-1d";
  return "gt1d";
}

/**
 * Pure TS holding-time vs return-efficiency analyzer for `JournalTab`.
 * Buckets closed trades across scalp/intraday/swing/position horizons
 * (`<15m / 15m-2h / 2h-1d / >1d`), computing win rate, expectancy (`$/trade`),
 * and capital time-efficiency (`$/hour` with a 1-minute floor).
 */
export function computeJournalHoldEfficiency(
  trades: readonly HoldEfficiencyTradeLike[],
): JournalHoldEfficiencySummary {
  const acc = new Map<
    HoldEfficiencyBucketId,
    { trades: number; wins: number; losses: number; netPnlUsd: number; totalHours: number }
  >();
  for (const id of ORDER) {
    acc.set(id, { trades: 0, wins: 0, losses: 0, netPnlUsd: 0, totalHours: 0 });
  }

  let totalClosed = 0;
  let skippedCount = 0;

  for (const tr of trades) {
    if (!tr) continue;
    const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
    if (status === "open") continue;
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
    const row = acc.get(classifyBucket(holdMs))!;
    row.trades += 1;
    row.netPnlUsd += tr.netPnl;
    row.totalHours += Math.max(holdMs / MS_PER_HOUR, MIN_HOURS_FLOOR);
    if (tr.netPnl > EPS) row.wins += 1;
    else if (tr.netPnl < -EPS) row.losses += 1;
    totalClosed += 1;
  }

  const buckets: HoldEfficiencyRow[] = ORDER.map((id) => {
    const r = acc.get(id)!;
    return {
      id,
      label: LABELS[id],
      trades: r.trades,
      wins: r.wins,
      losses: r.losses,
      winRatePct: r.trades > 0 ? (r.wins / r.trades) * 100 : null,
      netPnlUsd: r.netPnlUsd,
      expectancyUsd: r.trades > 0 ? r.netPnlUsd / r.trades : null,
      avgHoldHours: r.trades > 0 ? r.totalHours / r.trades : null,
      pnlPerHourUsd: r.trades > 0 && r.totalHours > 0 ? r.netPnlUsd / r.totalHours : null,
    };
  });

  let bestExpectancyId: HoldEfficiencyBucketId | null = null;
  let bestExp = EPS;
  let bestEfficiencyId: HoldEfficiencyBucketId | null = null;
  let bestEff = EPS;

  for (const b of buckets) {
    if (b.trades > 0 && b.expectancyUsd !== null && b.expectancyUsd > bestExp) {
      bestExp = b.expectancyUsd;
      bestExpectancyId = b.id;
    }
    if (b.trades > 0 && b.pnlPerHourUsd !== null && b.pnlPerHourUsd > bestEff) {
      bestEff = b.pnlPerHourUsd;
      bestEfficiencyId = b.id;
    }
  }

  return {
    buckets,
    totalClosed,
    skippedCount,
    bestExpectancyId,
    bestEfficiencyId,
  };
}
