import {
  computeJournalSessions,
  type SessionTradeLike,
  type WeekdayKey,
  type WeekdayPerfBucket,
} from "./journalSessions.js";

export type WeekdaySkewTier = "concentrated" | "broad" | "empty";

export const WEEKDAY_CONC_THRESHOLD_PCT = 60;

export interface WeekdayExpectancyRef {
  key: WeekdayKey;
  trades: number;
  netPnl: number;
  expectancyUsd: number;
}

export interface WeekdayGroupRollup {
  trades: number;
  netPnl: number;
  expectancyUsd: number | null;
}

export interface JournalWeekdaySkewSummary {
  activeDays: number;
  greenDays: number;
  redDays: number;
  topProfitDayKey: WeekdayKey | null;
  topProfitSharePct: number;
  bestExpDay: WeekdayExpectancyRef | null;
  worstExpDay: WeekdayExpectancyRef | null;
  midweek: WeekdayGroupRollup; // Tue, Wed, Thu
  edgeDays: WeekdayGroupRollup; // Mon, Fri
  weekend: WeekdayGroupRollup; // Sat, Sun
  skewTier: WeekdaySkewTier;
}

const EPS = 1e-9;

function rollupGroup(rows: readonly WeekdayPerfBucket[]): WeekdayGroupRollup {
  let trades = 0;
  let netPnl = 0;
  for (const r of rows) {
    trades += r.trades;
    netPnl += r.netPnl;
  }
  return {
    trades,
    netPnl,
    expectancyUsd: trades > 0 ? netPnl / trades : null,
  };
}

/**
 * Pure TS weekday expectancy & concentration skew analyzer for `JournalTab`.
 * Reuses `WeekdayPerfBucket[]` from `computeJournalSessions` (zero duplicate UTC parsing)
 * to separate true per-trade edge (`$/t`) from volume bias and compare `Mon/Fri`,
 * `Tue–Thu`, and `Sat–Sun`.
 */
export function computeJournalWeekdaySkew(
  weekdays: readonly WeekdayPerfBucket[] | null | undefined,
): JournalWeekdaySkewSummary {
  const safe = Array.isArray(weekdays) ? weekdays.filter((w) => !!w) : [];
  const active = safe.filter((w) => w.trades > 0);

  if (active.length === 0) {
    return {
      activeDays: 0,
      greenDays: 0,
      redDays: 0,
      topProfitDayKey: null,
      topProfitSharePct: 0,
      bestExpDay: null,
      worstExpDay: null,
      midweek: { trades: 0, netPnl: 0, expectancyUsd: null },
      edgeDays: { trades: 0, netPnl: 0, expectancyUsd: null },
      weekend: { trades: 0, netPnl: 0, expectancyUsd: null },
      skewTier: "empty",
    };
  }

  const greens = active.filter((w) => w.netPnl > EPS);
  const reds = active.filter((w) => w.netPnl < -EPS);
  const positiveProfitSum = greens.reduce((acc, w) => acc + w.netPnl, 0);
  const topGreen =
    greens.length === 0
      ? null
      : greens.reduce((best, w) => (w.netPnl > best.netPnl ? w : best));
  const topProfitSharePct =
    topGreen && positiveProfitSum > EPS ? (topGreen.netPnl / positiveProfitSum) * 100 : 0;

  const expRefs: WeekdayExpectancyRef[] = active.map((w) => ({
    key: w.key,
    trades: w.trades,
    netPnl: w.netPnl,
    expectancyUsd: w.netPnl / w.trades,
  }));

  const bestExpDay = expRefs
    .filter((r) => r.expectancyUsd > EPS)
    .reduce<WeekdayExpectancyRef | null>(
      (best, r) => (!best || r.expectancyUsd > best.expectancyUsd ? r : best),
      null,
    );
  const worstExpDay = expRefs
    .filter((r) => r.expectancyUsd < -EPS && r.key !== bestExpDay?.key)
    .reduce<WeekdayExpectancyRef | null>(
      (worst, r) => (!worst || r.expectancyUsd < worst.expectancyUsd ? r : worst),
      null,
    );

  const midweek = rollupGroup(
    safe.filter((w) => w.key === "tue" || w.key === "wed" || w.key === "thu"),
  );
  const edgeDays = rollupGroup(safe.filter((w) => w.key === "mon" || w.key === "fri"));
  const weekend = rollupGroup(safe.filter((w) => w.key === "sat" || w.key === "sun"));

  const skewTier: WeekdaySkewTier =
    greens.length >= 2 && topProfitSharePct >= WEEKDAY_CONC_THRESHOLD_PCT
      ? "concentrated"
      : "broad";

  return {
    activeDays: active.length,
    greenDays: greens.length,
    redDays: reds.length,
    topProfitDayKey: topGreen?.key ?? null,
    topProfitSharePct,
    bestExpDay,
    worstExpDay,
    midweek,
    edgeDays,
    weekend,
    skewTier,
  };
}

export function computeWeekdaySkewFromTrades(
  trades: readonly SessionTradeLike[],
): JournalWeekdaySkewSummary {
  return computeJournalWeekdaySkew(computeJournalSessions(trades).weekdays);
}
