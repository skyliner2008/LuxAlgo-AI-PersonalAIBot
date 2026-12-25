import type { PositionView } from "./types.js";

export type PositionSideFilter = "all" | "long" | "short";
export type PositionSortMode = "pnl" | "size" | "symbol";

export interface FilteredPositionsSummary {
  count: number;
  totalNotional: number;
  totalUnrealizedPnl: number;
  winners: number;
  losers: number;
}

const EPS = 1e-9;

export function getPositionNotional(pos: PositionView): number {
  if (Number.isFinite(pos.marketValue) && Math.abs(pos.marketValue) > EPS) {
    return Math.abs(pos.marketValue);
  }
  const px =
    Number.isFinite(pos.currentPrice) && pos.currentPrice > 0
      ? pos.currentPrice
      : Number.isFinite(pos.averageEntryPrice) && pos.averageEntryPrice > 0
        ? pos.averageEntryPrice
        : 0;
  const qty = Number.isFinite(pos.quantity) ? Math.abs(pos.quantity) : 0;
  const val = qty * px;
  return Number.isFinite(val) ? val : 0;
}

export function countPositionsBySide(
  positions: readonly PositionView[],
): Record<PositionSideFilter, number> {
  const counts: Record<PositionSideFilter, number> = {
    all: positions.length,
    long: 0,
    short: 0,
  };
  for (const p of positions) {
    if (p.quantity > EPS) counts.long += 1;
    else if (p.quantity < -EPS) counts.short += 1;
  }
  return counts;
}

export function summarizeFilteredPositions(
  positions: readonly PositionView[],
): FilteredPositionsSummary {
  let totalNotional = 0;
  let totalUnrealizedPnl = 0;
  let winners = 0;
  let losers = 0;
  for (const p of positions) {
    totalNotional += getPositionNotional(p);
    const pnl = Number.isFinite(p.unrealizedPnl) ? p.unrealizedPnl : 0;
    totalUnrealizedPnl += pnl;
    if (pnl > EPS) winners += 1;
    else if (pnl < -EPS) losers += 1;
  }
  return {
    count: positions.length,
    totalNotional,
    totalUnrealizedPnl,
    winners,
    losers,
  };
}

export function filterAndSortPositions(
  positions: readonly PositionView[],
  side: PositionSideFilter,
  rawQuery: string,
  sort: PositionSortMode,
): PositionView[] {
  const q = rawQuery.trim().toLowerCase();
  const filtered = positions.filter((p) => {
    if (side === "long" && !(p.quantity > EPS)) return false;
    if (side === "short" && !(p.quantity < -EPS)) return false;
    if (q && !p.symbol.toLowerCase().includes(q)) return false;
    return true;
  });
  return [...filtered].sort((a, b) => {
    if (sort === "pnl") {
      const pa = Number.isFinite(a.unrealizedPnl) ? a.unrealizedPnl : Number.NEGATIVE_INFINITY;
      const pb = Number.isFinite(b.unrealizedPnl) ? b.unrealizedPnl : Number.NEGATIVE_INFINITY;
      return pb !== pa ? pb - pa : a.symbol.localeCompare(b.symbol);
    }
    if (sort === "size") {
      const sa = getPositionNotional(a);
      const sb = getPositionNotional(b);
      return sb !== sa ? sb - sa : a.symbol.localeCompare(b.symbol);
    }
    return a.symbol.localeCompare(b.symbol);
  });
}
