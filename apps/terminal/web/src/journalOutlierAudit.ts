export type JournalOutlierTier = "empty" | "balanced" | "outlier_dependent" | "tail_risk";

export interface OutlierTradeLike {
  symbol?: string | null;
  status?: string | null;
  netPnl?: number | null;
}

export interface OutlierTradeEntry {
  symbol: string;
  netPnl: number;
}

export interface JournalOutlierAuditSummary {
  totalClosed: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  topWins: OutlierTradeEntry[];
  worstLosses: OutlierTradeEntry[];
  top3WinSum: number;
  worst3LossSum: number;
  topWinShareOfGpPct: number | null;
  top3WinShareOfGpPct: number | null;
  worstLossVsGpPct: number | null;
  netExcludingTopWin: number;
  isOutlierDependent: boolean;
  isTailRisk: boolean;
  tier: JournalOutlierTier;
}

const EPS = 1e-9;

/**
 * Pure TS concentration & tail-risk audit inspecting top-3 best and worst closed trades:
 *  - `OUTLIER_DEPENDENT`: >=3 closed trades, net profit > 0, but flips negative without top win.
 *  - `TAIL_RISK`: single worst loss exceeds 50% of total gross profit.
 */
export function auditJournalOutliers(
  trades: readonly OutlierTradeLike[],
): JournalOutlierAuditSummary {
  const wins: OutlierTradeEntry[] = [];
  const losses: OutlierTradeEntry[] = [];
  let totalClosed = 0;
  let netPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;

  for (const tr of trades) {
    if (!tr) continue;
    const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
    if (status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;

    const sym = (tr.symbol ?? "").trim().toUpperCase() || "—";
    totalClosed += 1;
    netPnl += tr.netPnl;
    if (tr.netPnl > EPS) {
      grossProfit += tr.netPnl;
      wins.push({ symbol: sym, netPnl: tr.netPnl });
    } else if (tr.netPnl < -EPS) {
      grossLoss += Math.abs(tr.netPnl);
      losses.push({ symbol: sym, netPnl: tr.netPnl });
    }
  }

  if (totalClosed === 0) {
    return {
      totalClosed: 0,
      netPnl: 0,
      grossProfit: 0,
      grossLoss: 0,
      topWins: [],
      worstLosses: [],
      top3WinSum: 0,
      worst3LossSum: 0,
      topWinShareOfGpPct: null,
      top3WinShareOfGpPct: null,
      worstLossVsGpPct: null,
      netExcludingTopWin: 0,
      isOutlierDependent: false,
      isTailRisk: false,
      tier: "empty",
    };
  }

  wins.sort((a, b) => b.netPnl - a.netPnl);
  losses.sort((a, b) => a.netPnl - b.netPnl);

  const topWins = wins.slice(0, 3);
  const worstLosses = losses.slice(0, 3);
  const topWin = topWins[0]?.netPnl ?? 0;
  const top3WinSum = topWins.reduce((acc, w) => acc + w.netPnl, 0);
  const worstLoss = worstLosses[0]?.netPnl ?? 0;
  const worst3LossSum = worstLosses.reduce((acc, l) => acc + l.netPnl, 0);

  const topWinShareOfGpPct = grossProfit > EPS ? (topWin / grossProfit) * 100 : null;
  const top3WinShareOfGpPct = grossProfit > EPS ? (top3WinSum / grossProfit) * 100 : null;
  const worstLossVsGpPct = grossProfit > EPS && worstLoss < -EPS ? (Math.abs(worstLoss) / grossProfit) * 100 : null;
  const netExcludingTopWin = netPnl - topWin;

  const isOutlierDependent = totalClosed >= 3 && netPnl > EPS && netExcludingTopWin < -EPS;
  const isTailRisk = grossProfit > EPS && worstLoss < -EPS && Math.abs(worstLoss) > grossProfit * 0.5;

  const tier: JournalOutlierTier = isTailRisk
    ? "tail_risk"
    : isOutlierDependent
      ? "outlier_dependent"
      : "balanced";

  return {
    totalClosed,
    netPnl,
    grossProfit,
    grossLoss,
    topWins,
    worstLosses,
    top3WinSum,
    worst3LossSum,
    topWinShareOfGpPct,
    top3WinShareOfGpPct,
    worstLossVsGpPct,
    netExcludingTopWin,
    isOutlierDependent,
    isTailRisk,
    tier,
  };
}
