export type PnlDriverTier = "flat" | "balanced" | "concentrated";

export const PNL_CONCENTRATED_PCT = 70;
const DUST_QTY_EPS = 1e-8;

export interface PnlDriverPositionLike {
  symbol?: string | null;
  quantity?: number | null;
  unrealizedPnl?: number | null;
}

export interface PnlDriverEntry {
  symbol: string;
  pnlUsd: number;
  absSharePct: number;
}

export interface ExecPnlDriverSummary {
  activeCount: number;
  totalUnrealizedPnl: number;
  grossAbsPnl: number;
  maxAbsSharePct: number;
  topContributor: PnlDriverEntry | null;
  topDrag: PnlDriverEntry | null;
  tier: PnlDriverTier;
}

/**
 * Pure TS open-position unrealized P&L attribution & concentration audit.
 * Measures each leg's share of total gross `|unrealizedPnl|` (stays well-defined
 * even when net P&L offsets near `$0`), surfacing top contributor & top drag.
 * Suppresses `concentrated` flag on single-position books (`activeCount < 2`).
 */
export function analyzeExecPnlDrivers(
  positions: readonly PnlDriverPositionLike[],
): ExecPnlDriverSummary {
  const valid: Array<{ symbol: string; pnlUsd: number }> = [];
  let totalUnrealizedPnl = 0;
  let grossAbsPnl = 0;

  for (const pos of positions) {
    if (!pos) continue;
    if (
      typeof pos.quantity === "number" &&
      Number.isFinite(pos.quantity) &&
      Math.abs(pos.quantity) <= DUST_QTY_EPS
    ) {
      continue;
    }
    if (typeof pos.unrealizedPnl !== "number" || !Number.isFinite(pos.unrealizedPnl)) {
      continue;
    }
    const sym = (pos.symbol ?? "").trim().toUpperCase() || "—";
    valid.push({ symbol: sym, pnlUsd: pos.unrealizedPnl });
    totalUnrealizedPnl += pos.unrealizedPnl;
    grossAbsPnl += Math.abs(pos.unrealizedPnl);
  }

  if (valid.length === 0 || grossAbsPnl <= 1e-6) {
    return {
      activeCount: valid.length,
      totalUnrealizedPnl: 0,
      grossAbsPnl: 0,
      maxAbsSharePct: 0,
      topContributor: null,
      topDrag: null,
      tier: "flat",
    };
  }

  let bestPos: { symbol: string; pnlUsd: number } | null = null;
  let worstNeg: { symbol: string; pnlUsd: number } | null = null;
  let maxAbs = 0;

  for (const item of valid) {
    const absP = Math.abs(item.pnlUsd);
    if (absP > maxAbs) maxAbs = absP;
    if (item.pnlUsd > 1e-6 && (!bestPos || item.pnlUsd > bestPos.pnlUsd)) {
      bestPos = item;
    }
    if (item.pnlUsd < -1e-6 && (!worstNeg || item.pnlUsd < worstNeg.pnlUsd)) {
      worstNeg = item;
    }
  }

  const maxAbsSharePct = (maxAbs / grossAbsPnl) * 100;
  const topContributor: PnlDriverEntry | null = bestPos
    ? {
        symbol: bestPos.symbol,
        pnlUsd: bestPos.pnlUsd,
        absSharePct: (Math.abs(bestPos.pnlUsd) / grossAbsPnl) * 100,
      }
    : null;
  const topDrag: PnlDriverEntry | null = worstNeg
    ? {
        symbol: worstNeg.symbol,
        pnlUsd: worstNeg.pnlUsd,
        absSharePct: (Math.abs(worstNeg.pnlUsd) / grossAbsPnl) * 100,
      }
    : null;

  const tier: PnlDriverTier =
    valid.length >= 2 && maxAbsSharePct >= PNL_CONCENTRATED_PCT
      ? "concentrated"
      : "balanced";

  return {
    activeCount: valid.length,
    totalUnrealizedPnl,
    grossAbsPnl,
    maxAbsSharePct,
    topContributor,
    topDrag,
    tier,
  };
}
