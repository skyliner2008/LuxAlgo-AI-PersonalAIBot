const BREAKEVEN_EPS = 1e-9;

export interface StreakTradeLike {
  status: string;
  openedAt?: string;
  closedAt?: string;
  netPnl: number;
}

export type StreakKind = "win" | "loss" | "breakeven" | "none";
export type JournalDisciplineTier = "strong" | "steady" | "drawdown" | "no_data";

export interface JournalStreaksSummary {
  closedTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  longestWinStreak: number;
  longestLossStreak: number;
  currentStreakKind: StreakKind;
  currentStreakLength: number;
  netPnl: number;
  maxDrawdown: number;
  recoveryFactor: number | null;
  recoveryFactorInfinite: boolean;
  expectancy: number | null;
  tier: JournalDisciplineTier;
}

function tradeTimestamp(t: StreakTradeLike): number {
  const raw = t.closedAt ?? t.openedAt ?? "";
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function computeJournalStreaks(
  trades: ReadonlyArray<StreakTradeLike>,
  options?: { overrideMaxDrawdown?: number | null },
): JournalStreaksSummary {
  const ordered = trades
    .map((trade, idx) => ({ trade, idx, ts: tradeTimestamp(trade) }))
    .filter(({ trade }) => trade && trade.status !== "open" && typeof trade.netPnl === "number" && Number.isFinite(trade.netPnl))
    .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx));

  if (ordered.length === 0) {
    return {
      closedTrades: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      longestWinStreak: 0,
      longestLossStreak: 0,
      currentStreakKind: "none",
      currentStreakLength: 0,
      netPnl: 0,
      maxDrawdown: 0,
      recoveryFactor: null,
      recoveryFactorInfinite: false,
      expectancy: null,
      tier: "no_data",
    };
  }

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let longestWinStreak = 0;
  let longestLossStreak = 0;
  let runningWin = 0;
  let runningLoss = 0;
  let currentStreakKind: StreakKind = "none";
  let currentStreakLength = 0;
  let cum = 0;
  let peak = 0;
  let computedMaxDd = 0;

  for (const { trade } of ordered) {
    const pnl = trade.netPnl;
    cum += pnl;
    if (cum > peak) peak = cum;
    const dd = peak - cum;
    if (dd > computedMaxDd) computedMaxDd = dd;

    let kind: StreakKind;
    if (pnl > BREAKEVEN_EPS) {
      wins++;
      runningWin++;
      runningLoss = 0;
      if (runningWin > longestWinStreak) longestWinStreak = runningWin;
      kind = "win";
    } else if (pnl < -BREAKEVEN_EPS) {
      losses++;
      runningLoss++;
      runningWin = 0;
      if (runningLoss > longestLossStreak) longestLossStreak = runningLoss;
      kind = "loss";
    } else {
      breakevens++;
      runningWin = 0;
      runningLoss = 0;
      kind = "breakeven";
    }

    if (kind === currentStreakKind) {
      currentStreakLength++;
    } else {
      currentStreakKind = kind;
      currentStreakLength = 1;
    }
  }

  const maxDrawdown =
    options?.overrideMaxDrawdown !== undefined &&
    options.overrideMaxDrawdown !== null &&
    Number.isFinite(options.overrideMaxDrawdown) &&
    options.overrideMaxDrawdown >= 0
      ? options.overrideMaxDrawdown
      : computedMaxDd;

  const recoveryFactorInfinite = maxDrawdown <= BREAKEVEN_EPS && cum > BREAKEVEN_EPS;
  const recoveryFactor = maxDrawdown > BREAKEVEN_EPS ? cum / maxDrawdown : null;
  const expectancy = cum / ordered.length;

  const tier: JournalDisciplineTier =
    (recoveryFactorInfinite || (recoveryFactor !== null && recoveryFactor >= 2)) && longestLossStreak <= 3
      ? "strong"
      : cum >= 0
        ? "steady"
        : "drawdown";

  return {
    closedTrades: ordered.length,
    wins,
    losses,
    breakevens,
    longestWinStreak,
    longestLossStreak,
    currentStreakKind,
    currentStreakLength,
    netPnl: cum,
    maxDrawdown,
    recoveryFactor,
    recoveryFactorInfinite,
    expectancy,
    tier,
  };
}
