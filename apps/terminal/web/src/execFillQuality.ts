import type { OrderView } from "./types.js";

export type FillQualityTier = "healthy" | "caution" | "degraded" | "no_data";

export interface ExecFillQualitySummary {
  totalOrders: number;
  terminalOrders: number;
  filledCount: number;
  canceledCount: number;
  rejectedCount: number;
  workingCount: number;
  fillRatePct: number | null;
  cancelRatePct: number | null;
  rejectRatePct: number | null;
  slippageSamples: number;
  avgSlippageBps: number | null;
  worstSlippageBps: number | null;
  filledNotionalUsd: number;
  tier: FillQualityTier;
}

const FILLED_STATUSES = new Set(["filled", "done"]);
const CANCELED_STATUSES = new Set(["canceled", "cancelled", "expired", "replaced"]);
const REJECTED_STATUSES = new Set(["rejected"]);
const MAX_PLAUSIBLE_SLIPPAGE_BPS = 5_000;

function finitePositive(v: number | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function resolveReferencePrice(ord: OrderView): number | null {
  if (ord.type === "limit" || ord.type === "stop_limit") {
    return finitePositive(ord.limitPrice) ?? finitePositive(ord.stopPrice);
  }
  if (ord.type === "stop" || ord.type === "trailing_stop") {
    return finitePositive(ord.stopPrice) ?? finitePositive(ord.limitPrice);
  }
  return finitePositive(ord.limitPrice) ?? finitePositive(ord.stopPrice);
}

/**
 * Formats signed adverse slippage in basis points (`+2.4 bps`, `-1.0 bps`, `—`).
 * Positive = worse than reference price; negative = price improvement.
 */
export function formatSlippageBps(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps)) return "—";
  const sign = bps > 0.05 ? "+" : bps < -0.05 ? "-" : "";
  return `${sign}${Math.abs(bps).toFixed(1)} bp`;
}

/**
 * Pure TS audit summarizing `recentOrders` terminal fill / cancel / reject rates `%`,
 * filled notional `$`, and side-aware adverse fill slippage (bps) relative to limit/stop price.
 */
export function computeExecFillQuality(
  recentOrders: readonly OrderView[],
): ExecFillQualitySummary {
  let filledCount = 0;
  let canceledCount = 0;
  let rejectedCount = 0;
  let workingCount = 0;
  let filledNotionalUsd = 0;

  let slippageSum = 0;
  let slippageSamples = 0;
  let worstSlippageBps: number | null = null;

  for (const ord of recentOrders) {
    const status = (ord.status ?? "").trim().toLowerCase();
    if (FILLED_STATUSES.has(status)) {
      filledCount += 1;
      const fillQty = finitePositive(ord.filledQuantity);
      const fillPx = finitePositive(ord.filledAvgPrice);
      if (fillQty !== null && fillPx !== null) {
        filledNotionalUsd += fillQty * fillPx;
      }
      const refPx = resolveReferencePrice(ord);
      if (fillPx !== null && refPx !== null) {
        // Positive bps = adverse slippage (bought higher / sold lower than reference)
        const rawBps =
          ord.side === "sell"
            ? ((refPx - fillPx) / refPx) * 10_000
            : ((fillPx - refPx) / refPx) * 10_000;
        if (Number.isFinite(rawBps) && Math.abs(rawBps) <= MAX_PLAUSIBLE_SLIPPAGE_BPS) {
          slippageSum += rawBps;
          slippageSamples += 1;
          if (worstSlippageBps === null || rawBps > worstSlippageBps) {
            worstSlippageBps = rawBps;
          }
        }
      }
    } else if (CANCELED_STATUSES.has(status)) {
      canceledCount += 1;
    } else if (REJECTED_STATUSES.has(status)) {
      rejectedCount += 1;
    } else {
      workingCount += 1;
    }
  }

  const terminalOrders = filledCount + canceledCount + rejectedCount;
  const fillRatePct = terminalOrders > 0 ? (filledCount / terminalOrders) * 100 : null;
  const cancelRatePct = terminalOrders > 0 ? (canceledCount / terminalOrders) * 100 : null;
  const rejectRatePct = terminalOrders > 0 ? (rejectedCount / terminalOrders) * 100 : null;
  const avgSlippageBps = slippageSamples > 0 ? slippageSum / slippageSamples : null;

  let tier: FillQualityTier = "no_data";
  if (terminalOrders > 0) {
    if (
      (rejectRatePct !== null && rejectRatePct >= 20) ||
      (avgSlippageBps !== null && avgSlippageBps > 15)
    ) {
      tier = "degraded";
    } else if (
      (rejectRatePct !== null && rejectRatePct >= 5) ||
      (cancelRatePct !== null && cancelRatePct >= 50) ||
      (avgSlippageBps !== null && avgSlippageBps > 5)
    ) {
      tier = "caution";
    } else {
      tier = "healthy";
    }
  }

  return {
    totalOrders: recentOrders.length,
    terminalOrders,
    filledCount,
    canceledCount,
    rejectedCount,
    workingCount,
    fillRatePct,
    cancelRatePct,
    rejectRatePct,
    slippageSamples,
    avgSlippageBps,
    worstSlippageBps,
    filledNotionalUsd,
    tier,
  };
}
