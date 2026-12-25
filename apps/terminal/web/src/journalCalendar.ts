export interface JournalCalendarTrade {
  status: "open" | "win" | "loss" | "breakeven";
  closedAt?: string;
  openedAt?: string;
  netPnl: number;
}

export interface DailyPnlBucket {
  day: string;
  netPnl: number;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
}

export interface JournalCalendarSummary {
  days: DailyPnlBucket[];
  totalDays: number;
  greenDays: number;
  redDays: number;
  flatDays: number;
  bestDay: DailyPnlBucket | null;
  worstDay: DailyPnlBucket | null;
  currentGreenStreak: number;
  maxGreenStreak: number;
  maxAbsDayPnl: number;
}

const EPS = 1e-9;

export function extractUtcDay(iso: string | undefined): string | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

export function formatShortUtcDay(day: string): string {
  const parts = day.split("-");
  if (parts.length !== 3) return day;
  return `${parts[1]}/${parts[2]}`;
}

export function buildDailyPnlCalendar(
  trades: readonly JournalCalendarTrade[],
  maxDays = 30,
): JournalCalendarSummary {
  const buckets = new Map<string, DailyPnlBucket>();

  for (const tr of trades) {
    if (tr.status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const day = extractUtcDay(tr.closedAt) ?? extractUtcDay(tr.openedAt);
    if (!day) continue;

    let bucket = buckets.get(day);
    if (!bucket) {
      bucket = { day, netPnl: 0, trades: 0, wins: 0, losses: 0, breakevens: 0 };
      buckets.set(day, bucket);
    }
    bucket.netPnl += tr.netPnl;
    bucket.trades += 1;
    if (tr.netPnl > EPS) bucket.wins += 1;
    else if (tr.netPnl < -EPS) bucket.losses += 1;
    else bucket.breakevens += 1;
  }

  const allSorted = Array.from(buckets.values()).sort((a, b) => a.day.localeCompare(b.day));
  const limit = Number.isFinite(maxDays) && maxDays > 0 ? Math.floor(maxDays) : allSorted.length;
  const days = allSorted.length > limit ? allSorted.slice(allSorted.length - limit) : allSorted;

  let greenDays = 0;
  let redDays = 0;
  let flatDays = 0;
  let bestDay: DailyPnlBucket | null = null;
  let worstDay: DailyPnlBucket | null = null;
  let run = 0;
  let maxGreenStreak = 0;
  let maxAbsDayPnl = 0;

  for (const d of days) {
    if (d.netPnl > EPS) {
      greenDays += 1;
      run += 1;
      if (run > maxGreenStreak) maxGreenStreak = run;
    } else {
      run = 0;
      if (d.netPnl < -EPS) redDays += 1;
      else flatDays += 1;
    }
    if (!bestDay || d.netPnl > bestDay.netPnl) bestDay = d;
    if (!worstDay || d.netPnl < worstDay.netPnl) worstDay = d;
    const absPnl = Math.abs(d.netPnl);
    if (absPnl > maxAbsDayPnl) maxAbsDayPnl = absPnl;
  }

  return {
    days,
    totalDays: days.length,
    greenDays,
    redDays,
    flatDays,
    bestDay,
    worstDay,
    currentGreenStreak: run,
    maxGreenStreak,
    maxAbsDayPnl,
  };
}

export function filterTradesByUtcDay<T extends JournalCalendarTrade>(
  trades: readonly T[],
  day: string | null,
): T[] {
  if (!day) return trades.slice();
  return trades.filter((tr) => {
    if (tr.status === "open") return false;
    const d = extractUtcDay(tr.closedAt) ?? extractUtcDay(tr.openedAt);
    return d === day;
  });
}
