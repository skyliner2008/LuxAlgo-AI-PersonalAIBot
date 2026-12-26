import type { SymbolPerformanceRow } from "./journalAnalytics.js";

export type SymbolRankVerdict = "focus" | "avoid" | "watch";

export interface SymbolExpectancyRow {
  symbol: string;
  trades: number;
  netPnl: number;
  winRatePct: number;
  expectancyUsd: number;
  eligible: boolean;
  verdict: SymbolRankVerdict;
}

export interface SymbolExpectancyRankSummary {
  rows: SymbolExpectancyRow[];
  eligibleCount: number;
  lowSampleMode: boolean;
  topEdge: SymbolExpectancyRow | null;
  worstDrag: SymbolExpectancyRow | null;
}

const EPS = 1e-9;

/**
 * Pure TS expectancy ranker consuming `SymbolPerformanceRow` from `journalAnalytics.ts`.
 * Gates Focus / Avoid verdicts behind `minSample` trades to suppress single-trade noise.
 */
export function rankSymbolsByExpectancy(
  symbolRows: readonly SymbolPerformanceRow[],
  minSample = 2,
): SymbolExpectancyRankSummary {
  const safeMin = Number.isFinite(minSample) && minSample >= 1 ? Math.floor(minSample) : 2;
  const rows: SymbolExpectancyRow[] = symbolRows
    .filter((r) => r && r.trades > 0 && Number.isFinite(r.netPnl))
    .map((r) => {
      const expectancyUsd = r.netPnl / r.trades;
      const eligible = r.trades >= safeMin;
      const verdict: SymbolRankVerdict = !eligible
        ? "watch"
        : expectancyUsd > EPS
          ? "focus"
          : expectancyUsd < -EPS
            ? "avoid"
            : "watch";
      return {
        symbol: r.symbol,
        trades: r.trades,
        netPnl: r.netPnl,
        winRatePct: r.winRatePct,
        expectancyUsd,
        eligible,
        verdict,
      };
    })
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return (b.expectancyUsd - a.expectancyUsd) || a.symbol.localeCompare(b.symbol);
    });

  const eligibleRows = rows.filter((r) => r.eligible);
  const topEdge = eligibleRows.find((r) => r.verdict === "focus") ?? null;
  const avoidRows = eligibleRows.filter((r) => r.verdict === "avoid");
  const worstDrag = avoidRows.length > 0 ? avoidRows[avoidRows.length - 1]! : null;

  return {
    rows,
    eligibleCount: eligibleRows.length,
    lowSampleMode: rows.length > 0 && eligibleRows.length === 0,
    topEdge,
    worstDrag,
  };
}
