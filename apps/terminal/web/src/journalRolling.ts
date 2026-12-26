export type EdgeDriftStatus = "improving" | "steady" | "fading" | "insufficient";

export interface RollingTradeLike {
  status?: string;
  openedAt?: string;
  closedAt?: string;
  netPnl?: number | null;
}

export interface WindowEdgeMetrics {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnl: number;
  expectancyUsd: number | null;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
}

export interface JournalRollingEdgeResult {
  windowSize: number;
  rolling: WindowEdgeMetrics;
  baseline: WindowEdgeMetrics;
  winRateDeltaPts: number | null;
  expectancyDeltaUsd: number | null;
  status: EdgeDriftStatus;
}

const EPS = 1e-9;

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function computeWindowMetrics(trades: readonly { netPnl: number }[]): WindowEdgeMetrics {
  if (trades.length === 0) {
    return {
      trades: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      winRatePct: null,
      netPnl: 0,
      expectancyUsd: null,
      profitFactor: null,
      profitFactorInfinite: false,
    };
  }
  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let netPnl = 0;

  for (const t of trades) {
    netPnl += t.netPnl;
    if (t.netPnl > EPS) {
      wins++;
      grossWin += t.netPnl;
    } else if (t.netPnl < -EPS) {
      losses++;
      grossLoss += Math.abs(t.netPnl);
    } else {
      breakevens++;
    }
  }

  const profitFactorInfinite = grossLoss <= EPS && grossWin > EPS;
  const profitFactor = grossLoss > EPS ? grossWin / grossLoss : null;

  return {
    trades: trades.length,
    wins,
    losses,
    breakevens,
    winRatePct: (wins / trades.length) * 100,
    netPnl,
    expectancyUsd: netPnl / trades.length,
    profitFactor,
    profitFactorInfinite,
  };
}

/**
 * Compares the most recent N closed trades (default 10) against lifetime closed-trade
 * win rate and expectancy to surface live edge drift ("improving" | "steady" | "fading").
 * Uses 1e-9 breakeven parity matching `journalAnalytics.ts` and Mobile `QuantPaperEngine.kt`.
 */
export function computeJournalRollingEdge(
  trades: readonly RollingTradeLike[],
  windowSize = 10,
): JournalRollingEdgeResult {
  const cap = Number.isFinite(windowSize) && windowSize >= 2 ? Math.floor(windowSize) : 10;

  const closed = trades
    .map((t, index) => {
      const isClosed = (t.status ?? "").toLowerCase() === "closed";
      const pnl = typeof t.netPnl === "number" && Number.isFinite(t.netPnl) ? t.netPnl : null;
      if (!isClosed || pnl === null) return null;
      const ms = parseValidMs(t.closedAt) ?? parseValidMs(t.openedAt);
      return { netPnl: pnl, ms, index };
    })
    .filter((item): item is { netPnl: number; ms: number | null; index: number } => item !== null);

  closed.sort((a, b) => {
    if (a.ms !== null && b.ms !== null && a.ms !== b.ms) return a.ms - b.ms;
    if (a.ms !== null && b.ms === null) return -1;
    if (a.ms === null && b.ms !== null) return 1;
    return a.index - b.index;
  });

  const baseline = computeWindowMetrics(closed);
  const recentSlice = closed.length > cap ? closed.slice(closed.length - cap) : closed;
  const rolling = computeWindowMetrics(recentSlice);

  const winRateDeltaPts =
    rolling.winRatePct !== null && baseline.winRatePct !== null
      ? rolling.winRatePct - baseline.winRatePct
      : null;
  const expectancyDeltaUsd =
    rolling.expectancyUsd !== null && baseline.expectancyUsd !== null
      ? rolling.expectancyUsd - baseline.expectancyUsd
      : null;

  let status: EdgeDriftStatus = "insufficient";
  if (baseline.trades >= 3 && rolling.trades >= 3 && winRateDeltaPts !== null && expectancyDeltaUsd !== null) {
    if (
      (winRateDeltaPts >= 5 - EPS && expectancyDeltaUsd >= -EPS) ||
      (expectancyDeltaUsd >= 10 - EPS && winRateDeltaPts >= -2 - EPS)
    ) {
      status = "improving";
    } else if (
      (winRateDeltaPts <= -5 + EPS && expectancyDeltaUsd <= EPS) ||
      (expectancyDeltaUsd <= -10 + EPS && winRateDeltaPts <= 2 + EPS)
    ) {
      status = "fading";
    } else {
      status = "steady";
    }
  }

  return {
    windowSize: cap,
    rolling,
    baseline,
    winRateDeltaPts,
    expectancyDeltaUsd,
    status,
  };
}

export function formatSignedDeltaPts(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return "—";
  const sign = delta > EPS ? "+" : "";
  return `${sign}${delta.toFixed(1)}pp`;
}

export function formatSignedUsdCompact(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value > EPS ? "+" : value < -EPS ? "-" : "";
  return `${sign}$${abs >= 100 ? Math.round(abs).toLocaleString() : abs.toFixed(2)}`;
}
