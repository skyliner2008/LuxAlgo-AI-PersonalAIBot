export type MarketPulseRegime = "risk_on" | "risk_off" | "mixed" | "empty";

export interface MarketPulseRowLike {
  symbol?: string | null;
  rating?: string | null;
  recommendAll?: number | null;
  rsi?: number | null;
}

export interface MarketPulseSummary {
  total: number;
  strongBuyCount: number;
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  strongSellCount: number;
  bullCount: number;
  bearCount: number;
  bullPct: number;
  neutralPct: number;
  bearPct: number;
  netBreadthPct: number;
  avgScore: number | null;
  avgRsi: number | null;
  regime: MarketPulseRegime;
  skipped: number;
}

const REGIME_SPREAD_THRESHOLD_PCT = 20;

function normalizeRating(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().replace(/\s+/g, "_");
}

/**
 * Pure TS breadth aggregator converting TradingView TA screener ratings
 * (`STRONG_BUY` -> `STRONG_SELL`) into bullish/neutral/bearish breadth `%`,
 * average oscillator score (`-2..+2`), avg RSI(14), and market regime.
 */
export function summarizeMarketPulse(
  rows: ReadonlyArray<MarketPulseRowLike>,
): MarketPulseSummary {
  let strongBuyCount = 0;
  let buyCount = 0;
  let neutralCount = 0;
  let sellCount = 0;
  let strongSellCount = 0;
  let skipped = 0;

  let scoreSum = 0;
  let scoreCount = 0;
  let rsiSum = 0;
  let rsiCount = 0;

  for (const row of rows) {
    if (!row) {
      skipped += 1;
      continue;
    }
    const r = normalizeRating(row.rating);
    let weight: number | null = null;
    if (r === "STRONG_BUY") {
      strongBuyCount += 1;
      weight = 2;
    } else if (r === "BUY") {
      buyCount += 1;
      weight = 1;
    } else if (r === "NEUTRAL") {
      neutralCount += 1;
      weight = 0;
    } else if (r === "SELL") {
      sellCount += 1;
      weight = -1;
    } else if (r === "STRONG_SELL") {
      strongSellCount += 1;
      weight = -2;
    } else {
      skipped += 1;
      continue;
    }

    scoreSum += weight;
    scoreCount += 1;

    if (typeof row.rsi === "number" && Number.isFinite(row.rsi) && row.rsi >= 0 && row.rsi <= 100) {
      rsiSum += row.rsi;
      rsiCount += 1;
    }
  }

  const bullCount = strongBuyCount + buyCount;
  const bearCount = strongSellCount + sellCount;
  const total = bullCount + neutralCount + bearCount;

  const bullPct = total > 0 ? (bullCount / total) * 100 : 0;
  const neutralPct = total > 0 ? (neutralCount / total) * 100 : 0;
  const bearPct = total > 0 ? (bearCount / total) * 100 : 0;
  const netBreadthPct = total > 0 ? bullPct - bearPct : 0;

  const regime: MarketPulseRegime =
    total === 0
      ? "empty"
      : netBreadthPct >= REGIME_SPREAD_THRESHOLD_PCT
        ? "risk_on"
        : netBreadthPct <= -REGIME_SPREAD_THRESHOLD_PCT
          ? "risk_off"
          : "mixed";

  return {
    total,
    strongBuyCount,
    buyCount,
    neutralCount,
    sellCount,
    strongSellCount,
    bullCount,
    bearCount,
    bullPct,
    neutralPct,
    bearPct,
    netBreadthPct,
    avgScore: scoreCount > 0 ? scoreSum / scoreCount : null,
    avgRsi: rsiCount > 0 ? rsiSum / rsiCount : null,
    regime,
    skipped,
  };
}
