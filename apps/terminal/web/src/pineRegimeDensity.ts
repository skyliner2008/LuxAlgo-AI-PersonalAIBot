export type PineVolRegime = "high_vol" | "normal_vol" | "low_vol" | "unknown";
export type PineDensityRegime = "active" | "selective" | "sparse";
export type PineRegimeTier =
  | "overactive_chop"
  | "high_vol_active"
  | "high_vol"
  | "low_vol"
  | "balanced"
  | "no_data";

export const PINE_VOL_HIGH_PCT = 1.5;
export const PINE_VOL_NORMAL_PCT = 0.4;
export const PINE_DENSITY_ACTIVE_PER_100 = 8.0;
export const PINE_DENSITY_SELECTIVE_PER_100 = 2.0;

export interface PineRegimeBarLike {
  high?: number | null;
  low?: number | null;
  close?: number | null;
}

export interface PineRegimeDensityInput {
  bars?: readonly PineRegimeBarLike[] | null;
  barsEvaluated?: number | null;
  closedTrades?: number | null;
  openTrades?: number | null;
}

export interface PineRegimeDensityResult {
  validBars: number;
  skippedBars: number;
  effectiveBars: number;
  tradeCount: number;
  avgBarRangePct: number | null;
  tradesPer100Bars: number;
  volRegime: PineVolRegime;
  densityRegime: PineDensityRegime;
  tier: PineRegimeTier;
}

function safeNonNegInt(v: number | null | undefined): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * Pure TS bar-range volatility & trade-density regime classifier for
 * `TerminalTab`'s active PineTS strategy tearsheet:
 *  - `avgBarRangePct = mean(((high - low) / close) * 100)` across valid bars
 *  - `tradesPer100Bars = (tradeCount / effectiveBars) * 100`
 * Flags `overactive_chop` when trade density is high inside compressed low-vol bars.
 */
export function computePineRegimeDensity(
  input: PineRegimeDensityInput | null | undefined,
): PineRegimeDensityResult {
  if (!input) {
    return {
      validBars: 0,
      skippedBars: 0,
      effectiveBars: 0,
      tradeCount: 0,
      avgBarRangePct: null,
      tradesPer100Bars: 0,
      volRegime: "unknown",
      densityRegime: "sparse",
      tier: "no_data",
    };
  }

  const rawBars = Array.isArray(input.bars) ? input.bars : [];
  let validBars = 0;
  let skippedBars = 0;
  let rangePctSum = 0;

  for (const b of rawBars) {
    const high = b?.high;
    const low = b?.low;
    const close = b?.close;
    if (
      typeof high !== "number" ||
      typeof low !== "number" ||
      typeof close !== "number" ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      close <= 0 ||
      high < low
    ) {
      skippedBars++;
      continue;
    }
    rangePctSum += ((high - low) / close) * 100;
    validBars++;
  }

  const evalBars = safeNonNegInt(input.barsEvaluated);
  const effectiveBars = evalBars > 0 ? evalBars : validBars;
  const tradeCount =
    safeNonNegInt(input.closedTrades) + safeNonNegInt(input.openTrades);

  if (effectiveBars <= 0 || (validBars === 0 && tradeCount === 0)) {
    return {
      validBars,
      skippedBars,
      effectiveBars,
      tradeCount,
      avgBarRangePct: validBars > 0 ? rangePctSum / validBars : null,
      tradesPer100Bars: 0,
      volRegime: "unknown",
      densityRegime: "sparse",
      tier: "no_data",
    };
  }

  const avgBarRangePct = validBars > 0 ? rangePctSum / validBars : null;
  const tradesPer100Bars = (tradeCount / effectiveBars) * 100;

  let volRegime: PineVolRegime;
  if (avgBarRangePct === null) {
    volRegime = "unknown";
  } else if (avgBarRangePct >= PINE_VOL_HIGH_PCT) {
    volRegime = "high_vol";
  } else if (avgBarRangePct >= PINE_VOL_NORMAL_PCT) {
    volRegime = "normal_vol";
  } else {
    volRegime = "low_vol";
  }

  let densityRegime: PineDensityRegime;
  if (tradesPer100Bars >= PINE_DENSITY_ACTIVE_PER_100) {
    densityRegime = "active";
  } else if (tradesPer100Bars >= PINE_DENSITY_SELECTIVE_PER_100) {
    densityRegime = "selective";
  } else {
    densityRegime = "sparse";
  }

  let tier: PineRegimeTier;
  if (volRegime === "low_vol" && densityRegime === "active") {
    tier = "overactive_chop";
  } else if (volRegime === "high_vol" && densityRegime === "active") {
    tier = "high_vol_active";
  } else if (volRegime === "high_vol") {
    tier = "high_vol";
  } else if (volRegime === "low_vol") {
    tier = "low_vol";
  } else {
    tier = "balanced";
  }

  return {
    validBars,
    skippedBars,
    effectiveBars,
    tradeCount,
    avgBarRangePct,
    tradesPer100Bars,
    volRegime,
    densityRegime,
    tier,
  };
}

export function formatRegimePct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  return `${pct.toFixed(2)}%`;
}

export function formatTradesPer100(val: number): string {
  if (!Number.isFinite(val) || val < 0) return "—";
  return val.toFixed(1);
}
