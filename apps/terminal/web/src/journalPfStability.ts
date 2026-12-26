export type PfStabilityTier = "expanding" | "stable" | "decaying" | "insufficient";

export const PF_STABILITY_MIN_TRADES = 6;
export const PF_STABILITY_DELTA = 0.25;

export interface PfStabilityTradeLike {
  status?: string | null;
  openedAt?: string | null;
  closedAt?: string | null;
  netPnl?: number | null;
}

export interface PfHalfMetrics {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  grossWin: number;
  grossLoss: number;
  avgWin: number | null;
  avgLoss: number | null;
  winLossRatio: number | null;
  profitFactor: number | null;
  profitFactorIsInfinite: boolean;
}

export interface JournalPfStabilityResult {
  totalClosed: number;
  firstHalf: PfHalfMetrics;
  secondHalf: PfHalfMetrics;
  pfDelta: number | null;
  asymmetryDelta: number | null;
  tier: PfStabilityTier;
}

const EPS = 1e-9;

function parseValidMs(iso: string | null | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function emptyHalf(): PfHalfMetrics {
  return {
    trades: 0,
    wins: 0,
    losses: 0,
    breakevens: 0,
    grossWin: 0,
    grossLoss: 0,
    avgWin: null,
    avgLoss: null,
    winLossRatio: null,
    profitFactor: null,
    profitFactorIsInfinite: false,
  };
}

function computeHalf(trades: readonly { netPnl: number }[]): PfHalfMetrics {
  if (trades.length === 0) return emptyHalf();
  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let grossWin = 0;
  let grossLoss = 0;

  for (const tr of trades) {
    if (tr.netPnl > EPS) {
      wins += 1;
      grossWin += tr.netPnl;
    } else if (tr.netPnl < -EPS) {
      losses += 1;
      grossLoss += Math.abs(tr.netPnl);
    } else {
      breakevens += 1;
    }
  }

  const avgWin = wins > 0 ? grossWin / wins : null;
  const avgLoss = losses > 0 ? grossLoss / losses : null;
  const winLossRatio =
    avgWin !== null && avgLoss !== null && avgLoss > EPS ? avgWin / avgLoss : null;

  let profitFactor: number | null = null;
  let profitFactorIsInfinite = false;
  if (grossLoss > EPS) {
    profitFactor = grossWin / grossLoss;
  } else if (grossWin > EPS) {
    profitFactorIsInfinite = true;
  }

  return {
    trades: trades.length,
    wins,
    losses,
    breakevens,
    grossWin,
    grossLoss,
    avgWin,
    avgLoss,
    winLossRatio,
    profitFactor,
    profitFactorIsInfinite,
  };
}

/**
 * Pure TS first-half vs second-half Profit Factor & Win/Loss Asymmetry
 * stability audit for `JournalTab`. Chronologically orders closed trades
 * (`closedAt ?? openedAt`, preserving input order when timestamps are missing
 * or equal) and flags `expanding`, `stable`, or `decaying` edge drift.
 */
export function evaluateJournalPfStability(
  trades: readonly PfStabilityTradeLike[],
  minTotalTrades: number = PF_STABILITY_MIN_TRADES,
): JournalPfStabilityResult {
  const closed: Array<{ netPnl: number; ts: number | null; idx: number }> = [];
  for (let i = 0; i < trades.length; i += 1) {
    const tr = trades[i];
    if (!tr) continue;
    const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
    if (status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const ts = parseValidMs(tr.closedAt) ?? parseValidMs(tr.openedAt);
    closed.push({ netPnl: tr.netPnl, ts, idx: i });
  }

  const required = Math.max(2, Math.floor(minTotalTrades));
  if (closed.length < required) {
    return {
      totalClosed: closed.length,
      firstHalf: emptyHalf(),
      secondHalf: emptyHalf(),
      pfDelta: null,
      asymmetryDelta: null,
      tier: "insufficient",
    };
  }

  closed.sort((a, b) => {
    if (a.ts !== null && b.ts !== null && a.ts !== b.ts) {
      return a.ts - b.ts;
    }
    return a.idx - b.idx;
  });

  const mid = Math.floor(closed.length / 2);
  const firstHalf = computeHalf(closed.slice(0, mid));
  const secondHalf = computeHalf(closed.slice(mid));

  const pfDelta =
    firstHalf.profitFactor !== null && secondHalf.profitFactor !== null
      ? secondHalf.profitFactor - firstHalf.profitFactor
      : null;

  const asymmetryDelta =
    firstHalf.winLossRatio !== null && secondHalf.winLossRatio !== null
      ? secondHalf.winLossRatio - firstHalf.winLossRatio
      : null;

  let tier: PfStabilityTier;
  if (secondHalf.profitFactorIsInfinite && !firstHalf.profitFactorIsInfinite) {
    tier = "expanding";
  } else if (firstHalf.profitFactorIsInfinite && !secondHalf.profitFactorIsInfinite) {
    tier = "decaying";
  } else if (firstHalf.profitFactorIsInfinite && secondHalf.profitFactorIsInfinite) {
    tier = "stable";
  } else if (pfDelta !== null) {
    if (pfDelta >= PF_STABILITY_DELTA) {
      tier = "expanding";
    } else if (pfDelta <= -PF_STABILITY_DELTA) {
      tier = "decaying";
    } else {
      tier = "stable";
    }
  } else {
    tier = "stable";
  }

  return {
    totalClosed: closed.length,
    firstHalf,
    secondHalf,
    pfDelta,
    asymmetryDelta,
    tier,
  };
}
