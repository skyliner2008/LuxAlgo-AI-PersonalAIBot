export type ExposureBias = "flat" | "hedged" | "long_biased" | "short_biased";

export interface DirectionalPositionLike {
  quantity: number;
  marketValue?: number;
  currentPrice?: number;
  averageEntryPrice?: number;
}

export interface ExecLongShortExposureSummary {
  longCount: number;
  shortCount: number;
  grossLongUsd: number;
  grossShortUsd: number;
  grossTotalUsd: number;
  netExposureUsd: number;
  longSharePct: number;
  shortSharePct: number;
  hedgeRatioPct: number;
  bias: ExposureBias;
}

const DUST_QTY_EPS = 1e-8;
export const HEDGED_RATIO_THRESHOLD_PCT = 60;

function resolveNotional(pos: DirectionalPositionLike): number {
  if (typeof pos.marketValue === "number" && Number.isFinite(pos.marketValue) && Math.abs(pos.marketValue) > 0) {
    return Math.abs(pos.marketValue);
  }
  const qty = Math.abs(pos.quantity);
  const px =
    typeof pos.currentPrice === "number" && Number.isFinite(pos.currentPrice) && pos.currentPrice > 0
      ? pos.currentPrice
      : typeof pos.averageEntryPrice === "number" && Number.isFinite(pos.averageEntryPrice) && pos.averageEntryPrice > 0
        ? pos.averageEntryPrice
        : 0;
  return qty * px;
}

/**
 * Pure TS directional exposure & hedge-ratio breakdown across open positions.
 * Hedge ratio = `2 * min(long, short) / (long + short) * 100` (`0%` = one-sided, `100%` = dollar-neutral).
 */
export function computeLongShortExposure(
  positions: readonly DirectionalPositionLike[],
): ExecLongShortExposureSummary {
  let longCount = 0;
  let shortCount = 0;
  let grossLongUsd = 0;
  let grossShortUsd = 0;

  for (const pos of positions) {
    if (!pos || typeof pos.quantity !== "number" || !Number.isFinite(pos.quantity)) continue;
    if (Math.abs(pos.quantity) <= DUST_QTY_EPS) continue;
    const notional = resolveNotional(pos);
    if (notional <= 0) continue;

    if (pos.quantity > 0) {
      longCount += 1;
      grossLongUsd += notional;
    } else {
      shortCount += 1;
      grossShortUsd += notional;
    }
  }

  const grossTotalUsd = grossLongUsd + grossShortUsd;
  if (grossTotalUsd <= 1e-6) {
    return {
      longCount: 0,
      shortCount: 0,
      grossLongUsd: 0,
      grossShortUsd: 0,
      grossTotalUsd: 0,
      netExposureUsd: 0,
      longSharePct: 0,
      shortSharePct: 0,
      hedgeRatioPct: 0,
      bias: "flat",
    };
  }

  const netExposureUsd = grossLongUsd - grossShortUsd;
  const longSharePct = (grossLongUsd / grossTotalUsd) * 100;
  const shortSharePct = (grossShortUsd / grossTotalUsd) * 100;
  const hedgeRatioPct = ((2 * Math.min(grossLongUsd, grossShortUsd)) / grossTotalUsd) * 100;

  const bias: ExposureBias =
    hedgeRatioPct >= HEDGED_RATIO_THRESHOLD_PCT
      ? "hedged"
      : netExposureUsd > 0
        ? "long_biased"
        : "short_biased";

  return {
    longCount,
    shortCount,
    grossLongUsd,
    grossShortUsd,
    grossTotalUsd,
    netExposureUsd,
    longSharePct,
    shortSharePct,
    hedgeRatioPct,
    bias,
  };
}
