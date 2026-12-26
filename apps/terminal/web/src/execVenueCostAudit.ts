export type VenueCostTier = "efficient" | "moderate" | "high_cost" | "no_data";

export const VENUE_HIGH_COST_BPS = 15;
export const VENUE_MODERATE_COST_BPS = 5;
const MAX_PLAUSIBLE_SLIPPAGE_BPS = 5_000;
const FILLED_STATUSES = new Set(["filled", "done"]);

export interface VenueCostOrderInput {
  symbol?: string | null;
  venue?: string | null;
  side?: string | null;
  type?: string | null;
  status?: string | null;
  limitPrice?: number | null;
  stopPrice?: number | null;
  filledQuantity?: number | null;
  filledAvgPrice?: number | null;
  feeUsd?: number | null;
}

export interface VenueCostRow {
  symbol: string;
  venue: string;
  fills: number;
  notionalUsd: number;
  slippageSamples: number;
  avgSlippageBps: number | null;
  worstSlippageBps: number | null;
  totalFeeUsd: number;
  avgFeeBps: number | null;
  totalCostBps: number | null;
  tier: VenueCostTier;
}

export interface ExecVenueCostSummary {
  totalFills: number;
  totalPairs: number;
  rows: VenueCostRow[];
  worstRow: VenueCostRow | null;
  bestRow: VenueCostRow | null;
  tier: VenueCostTier;
}

function finitePositive(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function resolveRefPrice(ord: VenueCostOrderInput): number | null {
  const kind = (ord.type ?? "").trim().toLowerCase();
  if (kind === "limit" || kind === "stop_limit") {
    return finitePositive(ord.limitPrice) ?? finitePositive(ord.stopPrice);
  }
  if (kind === "stop" || kind === "trailing_stop") {
    return finitePositive(ord.stopPrice) ?? finitePositive(ord.limitPrice);
  }
  return finitePositive(ord.limitPrice) ?? finitePositive(ord.stopPrice);
}

function classifyCostTier(bps: number | null): VenueCostTier {
  if (bps === null || !Number.isFinite(bps)) return "efficient";
  if (bps > VENUE_HIGH_COST_BPS) return "high_cost";
  if (bps > VENUE_MODERATE_COST_BPS) return "moderate";
  return "efficient";
}

/**
 * Pure TS symbol-pair & venue fill-slippage + fee drag leaderboard for
 * `ExecutionTab`. Uses the same side-aware adverse slippage convention as
 * `execFillQuality.ts` (positive bps = worse fill than reference price),
 * ranking highest-cost pairs first so execution leaks stand out immediately.
 */
export function auditExecVenueCosts(
  orders: readonly VenueCostOrderInput[],
  defaultVenue: string = "sim",
  maxRows: number = 5,
): ExecVenueCostSummary {
  const fallbackVenue = defaultVenue.trim().toLowerCase() || "sim";
  interface Accum {
    symbol: string;
    venue: string;
    fills: number;
    notionalUsd: number;
    slippageSum: number;
    slippageSamples: number;
    worstSlippageBps: number | null;
    totalFeeUsd: number;
  }

  const map = new Map<string, Accum>();
  let totalFills = 0;

  for (const ord of orders) {
    if (!ord) continue;
    const status = (ord.status ?? "").trim().toLowerCase();
    if (!FILLED_STATUSES.has(status)) continue;

    const symbol = (ord.symbol ?? "").trim().toUpperCase() || "—";
    const venue = (ord.venue ?? "").trim().toLowerCase() || fallbackVenue;
    const key = `${symbol}::${venue}`;

    let acc = map.get(key);
    if (!acc) {
      acc = {
        symbol,
        venue,
        fills: 0,
        notionalUsd: 0,
        slippageSum: 0,
        slippageSamples: 0,
        worstSlippageBps: null,
        totalFeeUsd: 0,
      };
      map.set(key, acc);
    }

    acc.fills += 1;
    totalFills += 1;

    const qty = finitePositive(ord.filledQuantity);
    const fillPx = finitePositive(ord.filledAvgPrice);
    if (qty !== null && fillPx !== null) {
      acc.notionalUsd += qty * fillPx;
    }

    if (typeof ord.feeUsd === "number" && Number.isFinite(ord.feeUsd) && ord.feeUsd > 0) {
      acc.totalFeeUsd += ord.feeUsd;
    }

    const refPx = resolveRefPrice(ord);
    if (fillPx !== null && refPx !== null) {
      const side = (ord.side ?? "").trim().toLowerCase();
      const rawBps =
        side === "sell"
          ? ((refPx - fillPx) / refPx) * 10_000
          : ((fillPx - refPx) / refPx) * 10_000;
      if (Number.isFinite(rawBps) && Math.abs(rawBps) <= MAX_PLAUSIBLE_SLIPPAGE_BPS) {
        acc.slippageSum += rawBps;
        acc.slippageSamples += 1;
        if (acc.worstSlippageBps === null || rawBps > acc.worstSlippageBps) {
          acc.worstSlippageBps = rawBps;
        }
      }
    }
  }

  if (map.size === 0) {
    return {
      totalFills: 0,
      totalPairs: 0,
      rows: [],
      worstRow: null,
      bestRow: null,
      tier: "no_data",
    };
  }

  const allRows: VenueCostRow[] = Array.from(map.values()).map((acc) => {
    const avgSlippageBps =
      acc.slippageSamples > 0 ? acc.slippageSum / acc.slippageSamples : null;
    const avgFeeBps =
      acc.totalFeeUsd > 0 && acc.notionalUsd > 0
        ? (acc.totalFeeUsd / acc.notionalUsd) * 10_000
        : null;
    const totalCostBps =
      avgSlippageBps !== null || avgFeeBps !== null
        ? (avgSlippageBps ?? 0) + (avgFeeBps ?? 0)
        : null;
    return {
      symbol: acc.symbol,
      venue: acc.venue,
      fills: acc.fills,
      notionalUsd: acc.notionalUsd,
      slippageSamples: acc.slippageSamples,
      avgSlippageBps,
      worstSlippageBps: acc.worstSlippageBps,
      totalFeeUsd: acc.totalFeeUsd,
      avgFeeBps,
      totalCostBps,
      tier: classifyCostTier(totalCostBps),
    };
  });

  allRows.sort((a, b) => {
    const aHas = a.totalCostBps !== null;
    const bHas = b.totalCostBps !== null;
    if (aHas && bHas && a.totalCostBps !== b.totalCostBps) {
      return (b.totalCostBps as number) - (a.totalCostBps as number);
    }
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (a.notionalUsd !== b.notionalUsd) return b.notionalUsd - a.notionalUsd;
    return `${a.symbol}:${a.venue}`.localeCompare(`${b.symbol}:${b.venue}`);
  });

  const limit = Math.max(1, Math.floor(maxRows));
  const worstRow = allRows[0] ?? null;
  const bestRow = allRows[allRows.length - 1] ?? null;
  const overallTier: VenueCostTier = worstRow ? worstRow.tier : "no_data";

  return {
    totalFills,
    totalPairs: allRows.length,
    rows: allRows.slice(0, limit),
    worstRow,
    bestRow,
    tier: overallTier,
  };
}
