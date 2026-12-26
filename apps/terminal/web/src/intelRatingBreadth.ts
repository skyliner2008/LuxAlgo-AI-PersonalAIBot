import { summarizeMarketPulse, type MarketPulseRowLike } from "./intelMarketPulse.js";

export type RatingConcentrationTier = "concentrated" | "diversified" | "empty";
export type GroupDimension = "sector" | "exchange" | "none";

export const CONCENTRATION_THRESHOLD_PCT = 60;

export interface RatingBreadthRowLike extends MarketPulseRowLike {
  exchange?: string | null;
  sector?: string | null;
  changePct?: number | null;
}

export interface ScreenerMoverRef {
  symbol: string;
  changePct: number;
}

export interface RatingBreadthSummary {
  totalRows: number;
  ratedTotal: number;
  strongConvictionCount: number;
  strongConvictionPct: number;
  bullCount: number;
  neutralCount: number;
  bearCount: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  groupDimension: GroupDimension;
  distinctGroups: number;
  topGroupLabel: string | null;
  topGroupCount: number;
  topGroupSharePct: number;
  concentrationTier: RatingConcentrationTier;
  topGainer: ScreenerMoverRef | null;
  topLoser: ScreenerMoverRef | null;
  moverSpreadPct: number | null;
}

const CHANGE_EPS = 1e-6;

function cleanLabel(raw: string | null | undefined): string {
  return typeof raw === "string" ? raw.trim().toUpperCase() : "";
}

/**
 * Pure TS TradingView screener concentration & top-mover breadth strip.
 * Reuses `summarizeMarketPulse` for rating counts (zero duplication) and
 * measures sector/exchange concentration, strong-conviction rating share,
 * advance/decline counts, and top gainer/loser dispersion.
 */
export function computeRatingBreadth(
  rows: ReadonlyArray<RatingBreadthRowLike> | null | undefined,
): RatingBreadthSummary {
  const safeRows = Array.isArray(rows) ? rows.filter((r) => !!r) : [];
  if (safeRows.length === 0) {
    return {
      totalRows: 0,
      ratedTotal: 0,
      strongConvictionCount: 0,
      strongConvictionPct: 0,
      bullCount: 0,
      neutralCount: 0,
      bearCount: 0,
      advancers: 0,
      decliners: 0,
      unchanged: 0,
      groupDimension: "none",
      distinctGroups: 0,
      topGroupLabel: null,
      topGroupCount: 0,
      topGroupSharePct: 0,
      concentrationTier: "empty",
      topGainer: null,
      topLoser: null,
      moverSpreadPct: null,
    };
  }

  const pulse = summarizeMarketPulse(safeRows);
  const strongConvictionCount = pulse.strongBuyCount + pulse.strongSellCount;
  const strongConvictionPct =
    pulse.total > 0 ? (strongConvictionCount / pulse.total) * 100 : 0;

  const hasSector = safeRows.some((r) => cleanLabel(r.sector).length > 0);
  const hasExchange = safeRows.some((r) => cleanLabel(r.exchange).length > 0);
  const groupDimension: GroupDimension = hasSector
    ? "sector"
    : hasExchange
      ? "exchange"
      : "none";

  const groupCounts = new Map<string, number>();
  let groupedTotal = 0;
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let topGainer: ScreenerMoverRef | null = null;
  let topLoser: ScreenerMoverRef | null = null;

  for (const row of safeRows) {
    if (groupDimension !== "none") {
      const key = cleanLabel(groupDimension === "sector" ? row.sector : row.exchange);
      if (key.length > 0) {
        groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
        groupedTotal += 1;
      }
    }

    if (typeof row.changePct === "number" && Number.isFinite(row.changePct)) {
      const chg = row.changePct;
      if (chg > CHANGE_EPS) {
        advancers += 1;
        const sym = cleanLabel(row.symbol) || "—";
        if (!topGainer || chg > topGainer.changePct) {
          topGainer = { symbol: sym, changePct: chg };
        }
      } else if (chg < -CHANGE_EPS) {
        decliners += 1;
        const sym = cleanLabel(row.symbol) || "—";
        if (!topLoser || chg < topLoser.changePct) {
          topLoser = { symbol: sym, changePct: chg };
        }
      } else {
        unchanged += 1;
      }
    }
  }

  let topGroupLabel: string | null = null;
  let topGroupCount = 0;
  for (const [label, count] of groupCounts.entries()) {
    if (
      count > topGroupCount ||
      (count === topGroupCount && topGroupLabel !== null && label < topGroupLabel)
    ) {
      topGroupLabel = label;
      topGroupCount = count;
    }
  }

  const topGroupSharePct =
    groupedTotal > 0 ? (topGroupCount / groupedTotal) * 100 : 0;
  const concentrationTier: RatingConcentrationTier =
    groupedTotal === 0
      ? "empty"
      : topGroupSharePct >= CONCENTRATION_THRESHOLD_PCT
        ? "concentrated"
        : "diversified";
  const moverSpreadPct =
    topGainer && topLoser ? topGainer.changePct - topLoser.changePct : null;

  return {
    totalRows: safeRows.length,
    ratedTotal: pulse.total,
    strongConvictionCount,
    strongConvictionPct,
    bullCount: pulse.bullCount,
    neutralCount: pulse.neutralCount,
    bearCount: pulse.bearCount,
    advancers,
    decliners,
    unchanged,
    groupDimension,
    distinctGroups: groupCounts.size,
    topGroupLabel,
    topGroupCount,
    topGroupSharePct,
    concentrationTier,
    topGainer,
    topLoser,
    moverSpreadPct,
  };
}
