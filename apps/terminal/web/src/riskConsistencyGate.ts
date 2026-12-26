import {
  CONSISTENCY_PASS_MAX_PCT,
  computeJournalMonthly,
  type ConsistencyStatus,
} from "./journalMonthly.js";
import type { SessionTradeLike } from "./journalSessions.js";

const EPS = 1e-9;

export interface RiskConsistencyGateResult {
  closedTrades: number;
  status: ConsistencyStatus;
  bestDayKey: string | null;
  bestDayPnl: number;
  overallNetPnl: number;
  bestDaySharePct: number | null;
  targetSharePct: number;
  extraProfitNeededUsd: number;
  payoutEligible: boolean;
}

/**
 * Evaluates live prop-firm consistency-rule eligibility (default <=30% best-day share)
 * directly from journal trades by reusing `computeJournalMonthly`, and calculates how
 * much additional net profit is required to dilute an outsized best day back under the cap.
 */
export function evaluateRiskConsistencyGate(
  trades: readonly SessionTradeLike[],
  targetSharePct = CONSISTENCY_PASS_MAX_PCT,
): RiskConsistencyGateResult {
  const cap =
    Number.isFinite(targetSharePct) && targetSharePct > 0 && targetSharePct <= 100
      ? targetSharePct
      : CONSISTENCY_PASS_MAX_PCT;
  const monthly = computeJournalMonthly(trades, 12);

  let status: ConsistencyStatus = monthly.overallConsistencyStatus;
  if (Math.abs(cap - CONSISTENCY_PASS_MAX_PCT) > EPS) {
    if (monthly.overallNetPnl <= EPS || monthly.overallBestDayPnl <= EPS) {
      status = "no_profit";
    } else if (monthly.overallBestDaySharePct !== null && monthly.overallBestDaySharePct <= cap + EPS) {
      status = "pass";
    } else {
      status = "breach";
    }
  }

  const requiredTotal =
    monthly.overallBestDayPnl > EPS ? monthly.overallBestDayPnl / (cap / 100) : 0;
  const extraProfitNeededUsd =
    monthly.overallBestDayPnl > EPS ? Math.max(0, requiredTotal - monthly.overallNetPnl) : 0;

  return {
    closedTrades: monthly.closedTrades,
    status,
    bestDayKey: monthly.overallBestDayKey,
    bestDayPnl: monthly.overallBestDayPnl,
    overallNetPnl: monthly.overallNetPnl,
    bestDaySharePct: monthly.overallBestDaySharePct,
    targetSharePct: cap,
    extraProfitNeededUsd,
    payoutEligible: status === "pass" && monthly.closedTrades > 0,
  };
}
