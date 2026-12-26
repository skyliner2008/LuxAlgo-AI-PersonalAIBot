import {
  filterActiveChartPositions,
  formatLevelPrice,
  formatSignedUsd,
} from "./positionLines.js";
import type { PositionView } from "./types.js";

export const DEFAULT_TAKER_FEE_RATE = 0.0004; // 4bp per side (8bp round-trip)

export type ExposureDirection = "long" | "short" | "hedged";

export interface ChartExposureBannerSummary {
  positionCount: number;
  netSignedQty: number;
  absNetQty: number;
  grossQty: number;
  direction: ExposureDirection;
  weightedEntry: number;
  breakEvenPrice: number | null;
  distanceToBePct: number | null;
  isAboveBreakEven: boolean | null;
  grossNotionalUsd: number;
  totalUnrealizedPnl: number;
  formattedEntry: string;
  formattedBreakEven: string | null;
  formattedPnl: string;
}

/**
 * Computes net exposure, weighted average entry, fee-adjusted break-even price
 * (exact parity with Mobile BreakEvenHelper: Long E*(1+f)/(1-f), Short E*(1-f)/(1+f)),
 * and live % distance from break-even for the active chart symbol.
 */
export function computeChartExposureBanner(
  positions: readonly PositionView[],
  chartSymbol: string,
  livePrice: number,
  feeRate: number = DEFAULT_TAKER_FEE_RATE,
): ChartExposureBannerSummary | null {
  const matched = filterActiveChartPositions(positions, chartSymbol);
  if (matched.length === 0) return null;

  const safeFee = Number.isFinite(feeRate) && feeRate >= 0 && feeRate <= 0.05 ? feeRate : DEFAULT_TAKER_FEE_RATE;
  let netSignedQty = 0;
  let grossQty = 0;
  let grossEntryNotional = 0;
  let totalUnrealizedPnl = 0;

  for (const pos of matched) {
    const absQ = Math.abs(pos.quantity);
    netSignedQty += pos.quantity;
    grossQty += absQ;
    grossEntryNotional += absQ * pos.averageEntryPrice;
    if (Number.isFinite(pos.unrealizedPnl)) {
      totalUnrealizedPnl += pos.unrealizedPnl;
    }
  }

  if (grossQty <= 1e-6) return null;

  const weightedEntry = grossEntryNotional / grossQty;
  const absNetQty = Math.abs(netSignedQty);
  const direction: ExposureDirection =
    absNetQty <= 1e-6 ? "hedged" : netSignedQty > 0 ? "long" : "short";

  const breakEvenPrice =
    direction === "hedged"
      ? null
      : direction === "long"
        ? (weightedEntry * (1 + safeFee)) / (1 - safeFee)
        : (weightedEntry * (1 - safeFee)) / (1 + safeFee);

  const hasLive = Number.isFinite(livePrice) && livePrice > 0;
  const distanceToBePct =
    breakEvenPrice !== null && breakEvenPrice > 0 && hasLive
      ? direction === "long"
        ? ((livePrice - breakEvenPrice) / breakEvenPrice) * 100
        : ((breakEvenPrice - livePrice) / breakEvenPrice) * 100
      : null;

  const grossNotionalUsd = hasLive ? grossQty * livePrice : grossEntryNotional;

  return {
    positionCount: matched.length,
    netSignedQty,
    absNetQty,
    grossQty,
    direction,
    weightedEntry,
    breakEvenPrice,
    distanceToBePct,
    isAboveBreakEven: distanceToBePct !== null ? distanceToBePct >= 0 : null,
    grossNotionalUsd,
    totalUnrealizedPnl,
    formattedEntry: formatLevelPrice(weightedEntry),
    formattedBreakEven: breakEvenPrice !== null ? formatLevelPrice(breakEvenPrice) : null,
    formattedPnl: formatSignedUsd(totalUnrealizedPnl),
  };
}
