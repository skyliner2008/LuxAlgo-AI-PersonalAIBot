import type { SessionTradeLike } from "./journalSessions.js";

export type ConsistencyStatus = "pass" | "warn" | "breach" | "no_profit";

export const CONSISTENCY_PASS_MAX_PCT = 30;
export const CONSISTENCY_WARN_MAX_PCT = 40;

const EPS = 1e-9;

export interface MonthlyRollupRow {
  month: string; // YYYY-MM UTC
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
  tradingDays: number;
  bestDayKey: string | null;
  bestDayPnl: number;
  bestDaySharePct: number | null;
  consistencyStatus: ConsistencyStatus;
}

export interface JournalMonthlySummary {
  closedTrades: number;
  months: MonthlyRollupRow[];
  maxAbsMonthPnl: number;
  overallBestDayKey: string | null;
  overallBestDayPnl: number;
  overallNetPnl: number;
  overallBestDaySharePct: number | null;
  overallConsistencyStatus: ConsistencyStatus;
}

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function resolveRealizedMs(trade: Pick<SessionTradeLike, "openedAt" | "closedAt">): number | null {
  return parseValidMs(trade.closedAt) ?? parseValidMs(trade.openedAt);
}

function toUtcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function classifyConsistency(
  netPnl: number,
  bestDayPnl: number,
): { sharePct: number | null; status: ConsistencyStatus } {
  if (!Number.isFinite(netPnl) || !Number.isFinite(bestDayPnl) || netPnl <= EPS || bestDayPnl <= EPS) {
    return { sharePct: null, status: "no_profit" };
  }
  const sharePct = (bestDayPnl / netPnl) * 100;
  if (sharePct <= CONSISTENCY_PASS_MAX_PCT + EPS) return { sharePct, status: "pass" };
  if (sharePct <= CONSISTENCY_WARN_MAX_PCT + EPS) return { sharePct, status: "warn" };
  return { sharePct, status: "breach" };
}

interface MonthAcc {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  dayPnl: Map<string, number>;
}

function pickBestDay(dayPnl: Map<string, number>): { key: string | null; pnl: number } {
  let bestKey: string | null = null;
  let bestPnl = Number.NEGATIVE_INFINITY;
  for (const [day, pnl] of dayPnl.entries()) {
    if (pnl > bestPnl || (pnl === bestPnl && (bestKey === null || day < bestKey))) {
      bestKey = day;
      bestPnl = pnl;
    }
  }
  return { key: bestKey, pnl: bestKey === null ? 0 : bestPnl };
}

/**
 * Groups closed trades by UTC `YYYY-MM` and evaluates prop-firm best-day profit concentration
 * (`<=30%` pass, `<=40%` warn, `>40%` breach; positive net profit required).
 */
export function computeJournalMonthly(
  trades: readonly SessionTradeLike[],
  maxMonths = 6,
): JournalMonthlySummary {
  const monthMap = new Map<string, MonthAcc>();
  const overallDayMap = new Map<string, number>();
  let closedTrades = 0;
  let overallNetPnl = 0;

  for (const tr of trades) {
    if (!tr || tr.status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const ms = resolveRealizedMs(tr);
    if (ms === null) continue;

    const dayKey = toUtcDayKey(ms);
    const monthKey = dayKey.slice(0, 7);
    let acc = monthMap.get(monthKey);
    if (!acc) {
      acc = {
        trades: 0,
        wins: 0,
        losses: 0,
        breakevens: 0,
        netPnl: 0,
        grossProfit: 0,
        grossLoss: 0,
        dayPnl: new Map(),
      };
      monthMap.set(monthKey, acc);
    }

    acc.trades += 1;
    acc.netPnl += tr.netPnl;
    overallNetPnl += tr.netPnl;
    if (tr.netPnl > EPS) {
      acc.wins += 1;
      acc.grossProfit += tr.netPnl;
    } else if (tr.netPnl < -EPS) {
      acc.losses += 1;
      acc.grossLoss += Math.abs(tr.netPnl);
    } else {
      acc.breakevens += 1;
    }
    acc.dayPnl.set(dayKey, (acc.dayPnl.get(dayKey) ?? 0) + tr.netPnl);
    overallDayMap.set(dayKey, (overallDayMap.get(dayKey) ?? 0) + tr.netPnl);
    closedTrades += 1;
  }

  const limit = Number.isFinite(maxMonths) && maxMonths > 0 ? Math.floor(maxMonths) : 6;
  const months: MonthlyRollupRow[] = Array.from(monthMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, limit)
    .map(([month, acc]) => {
      const best = pickBestDay(acc.dayPnl);
      const consistency = classifyConsistency(acc.netPnl, best.pnl);
      const profitFactorInfinite = acc.grossProfit > EPS && acc.grossLoss <= EPS;
      const profitFactor = acc.grossLoss > EPS ? acc.grossProfit / acc.grossLoss : null;
      return {
        month,
        trades: acc.trades,
        wins: acc.wins,
        losses: acc.losses,
        breakevens: acc.breakevens,
        winRatePct: acc.trades > 0 ? (acc.wins / acc.trades) * 100 : null,
        netPnl: acc.netPnl,
        grossProfit: acc.grossProfit,
        grossLoss: acc.grossLoss,
        profitFactor,
        profitFactorInfinite,
        tradingDays: acc.dayPnl.size,
        bestDayKey: best.key,
        bestDayPnl: best.pnl,
        bestDaySharePct: consistency.sharePct,
        consistencyStatus: consistency.status,
      };
    });

  const overallBest = pickBestDay(overallDayMap);
  const overallConsistency = classifyConsistency(overallNetPnl, overallBest.pnl);

  return {
    closedTrades,
    months,
    maxAbsMonthPnl: Math.max(0, ...months.map((m) => Math.abs(m.netPnl))),
    overallBestDayKey: overallBest.key,
    overallBestDayPnl: overallBest.pnl,
    overallNetPnl,
    overallBestDaySharePct: overallConsistency.sharePct,
    overallConsistencyStatus: overallConsistency.status,
  };
}
