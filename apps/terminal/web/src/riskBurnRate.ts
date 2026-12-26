export type BurnRateTier = "no_losses" | "safe" | "caution" | "critical" | "breached";

export interface BurnTradeLike {
  status?: string;
  netPnl?: number | null;
  closedAt?: string;
  openedAt?: string;
}

export interface RiskBurnRateInput {
  trades: readonly BurnTradeLike[];
  dailyHeadroomUsd: number;
  lookbackLosses?: number;
  breached?: string | null;
}

export interface RiskBurnRateSummary {
  sampleCount: number;
  avgLossUsd: number | null;
  worstLossUsd: number | null;
  dailyHeadroomUsd: number;
  lossesLeftAvg: number | null;
  lossesLeftWorst: number | null;
  tier: BurnRateTier;
}

const EPS = 1e-9;

function parseMs(raw: string | undefined): number | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Estimates recent losing-trade burn rate ($/loss) and projected consecutive losses
 * remaining before hitting the daily drawdown floor (`dailyHeadroomUsd`).
 */
export function computeRiskBurnRate(input: RiskBurnRateInput): RiskBurnRateSummary {
  const lookback =
    typeof input.lookbackLosses === "number" && Number.isFinite(input.lookbackLosses) && input.lookbackLosses >= 1
      ? Math.floor(input.lookbackLosses)
      : 5;

  const dailyHeadroomUsd = Number.isFinite(input.dailyHeadroomUsd)
    ? Math.max(0, input.dailyHeadroomUsd)
    : 0;
  const hasBreach = typeof input.breached === "string" && input.breached.trim().length > 0;

  const losses = input.trades
    .map((tr, idx) => ({
      tr,
      idx,
      ms: parseMs(tr.closedAt) ?? parseMs(tr.openedAt) ?? Number.NEGATIVE_INFINITY,
    }))
    .filter(
      ({ tr }) =>
        (tr.status ?? "").toLowerCase() === "closed" &&
        typeof tr.netPnl === "number" &&
        Number.isFinite(tr.netPnl) &&
        tr.netPnl < -EPS,
    )
    .sort((a, b) => {
      if (a.ms !== b.ms) return b.ms - a.ms;
      return b.idx - a.idx;
    })
    .slice(0, lookback)
    .map(({ tr }) => Math.abs(tr.netPnl as number));

  const sampleCount = losses.length;
  const avgLossUsd = sampleCount > 0 ? losses.reduce((s, v) => s + v, 0) / sampleCount : null;
  const worstLossUsd = sampleCount > 0 ? Math.max(...losses) : null;

  const lossesLeftAvg =
    hasBreach || dailyHeadroomUsd <= 0
      ? 0
      : avgLossUsd !== null && avgLossUsd > EPS
        ? Math.floor(dailyHeadroomUsd / avgLossUsd)
        : null;

  const lossesLeftWorst =
    hasBreach || dailyHeadroomUsd <= 0
      ? 0
      : worstLossUsd !== null && worstLossUsd > EPS
        ? Math.floor(dailyHeadroomUsd / worstLossUsd)
        : null;

  const tier: BurnRateTier =
    hasBreach || dailyHeadroomUsd <= 0
      ? "breached"
      : lossesLeftAvg === null
        ? "no_losses"
        : lossesLeftAvg <= 2
          ? "critical"
          : lossesLeftAvg <= 5
            ? "caution"
            : "safe";

  return {
    sampleCount,
    avgLossUsd,
    worstLossUsd,
    dailyHeadroomUsd,
    lossesLeftAvg,
    lossesLeftWorst,
    tier,
  };
}
