export type JournalFeeDragTier = "empty" | "efficient" | "heavy_fees" | "overtrading";

export const HEAVY_FEE_SHARE_PCT = 25;
export const OVERTRADING_AVG_TRADES_PER_DAY = 8;
export const OVERTRADING_PEAK_DAY_TRADES = 15;

export interface JournalFeeDragInput {
  closedTrades: number;
  feesUsd: number;
  grossPnlUsd: number;
  netPnlUsd: number;
  grossProfitUsd: number;
  dailyStats: ReadonlyArray<{ trades?: number | null }>;
}

export interface JournalFeeDragSummary {
  closedTrades: number;
  feesUsd: number;
  feeShareOfGpPct: number | null;
  feeFlippedSign: boolean;
  activeDays: number;
  avgTradesPerDay: number;
  peakDayTrades: number;
  avgFeePerTrade: number | null;
  isHeavyFees: boolean;
  isOvertrading: boolean;
  tier: JournalFeeDragTier;
}

const EPS = 1e-9;

function safeFinite(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * Pure TS fee-to-PnL efficiency & overtrading pace guard for `JournalTab`.
 * Reuses `outlierAudit.grossProfit` (zero duplicate loop over trades),
 * flags `feeFlippedSign` when gross positive turns net negative after fees,
 * and evaluates daily pace from `dailyStats`.
 */
export function evaluateJournalFeeDrag(
  input: JournalFeeDragInput,
): JournalFeeDragSummary {
  const closedTrades = Math.max(0, Math.floor(safeFinite(input.closedTrades)));
  const feesUsd = Math.max(0, safeFinite(input.feesUsd));
  const grossPnlUsd = safeFinite(input.grossPnlUsd);
  const netPnlUsd = safeFinite(input.netPnlUsd);
  const grossProfitUsd = Math.max(0, safeFinite(input.grossProfitUsd));

  let activeDays = 0;
  let totalDailyTrades = 0;
  let peakDayTrades = 0;
  for (const d of input.dailyStats ?? []) {
    const cnt = Math.max(0, Math.floor(safeFinite(d?.trades)));
    if (cnt <= 0) continue;
    activeDays += 1;
    totalDailyTrades += cnt;
    if (cnt > peakDayTrades) peakDayTrades = cnt;
  }

  if (closedTrades === 0 && totalDailyTrades === 0) {
    return {
      closedTrades: 0,
      feesUsd: 0,
      feeShareOfGpPct: null,
      feeFlippedSign: false,
      activeDays: 0,
      avgTradesPerDay: 0,
      peakDayTrades: 0,
      avgFeePerTrade: null,
      isHeavyFees: false,
      isOvertrading: false,
      tier: "empty",
    };
  }

  const feeShareOfGpPct =
    grossProfitUsd > EPS
      ? (feesUsd / grossProfitUsd) * 100
      : feesUsd > EPS
        ? 100
        : null;
  const feeFlippedSign = grossPnlUsd > EPS && netPnlUsd < -EPS;
  const avgTradesPerDay = activeDays > 0 ? totalDailyTrades / activeDays : 0;
  const avgFeePerTrade = closedTrades > 0 ? feesUsd / closedTrades : null;

  const isHeavyFees =
    feeFlippedSign ||
    (feeShareOfGpPct !== null && feeShareOfGpPct > HEAVY_FEE_SHARE_PCT);
  const isOvertrading =
    avgTradesPerDay >= OVERTRADING_AVG_TRADES_PER_DAY ||
    peakDayTrades >= OVERTRADING_PEAK_DAY_TRADES;

  const tier: JournalFeeDragTier = isOvertrading
    ? "overtrading"
    : isHeavyFees
      ? "heavy_fees"
      : "efficient";

  return {
    closedTrades,
    feesUsd,
    feeShareOfGpPct,
    feeFlippedSign,
    activeDays,
    avgTradesPerDay,
    peakDayTrades,
    avgFeePerTrade,
    isHeavyFees,
    isOvertrading,
    tier,
  };
}
