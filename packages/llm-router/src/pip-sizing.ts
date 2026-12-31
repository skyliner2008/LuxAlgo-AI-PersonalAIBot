/**
 * Multi-currency quote-to-USD pip value and fixed-fractional risk sizing helper.
 * Split from `stop-rr-guard.ts` for modular hygiene; re-exported there for backwards compatibility.
 * Exact `<= 1e-6` parity with Mobile `AtrStopRrGuard.kt`.
 */

export interface MultiCurrencyPipSizingResult {
  valid: boolean;
  reason: "INVALID_SIZING_INPUT" | "MISSING_QUOTE_TO_USD_RATE" | null;
  normalizedSymbol: string;
  quoteCurrency: string;
  pipSize: number;
  lotSize: number;
  quoteToUsdRate: number;
  pipValuePerUnitUsd: number;
  pipValuePerLotUsd: number;
  stopDistancePips: number;
  riskBudgetUsd: number;
  recommendedUnits: number;
  recommendedLots: number;
  positionNotionalUsd: number;
  verifiedRiskUsd: number;
}

const DEFAULT_THB_TO_USD_RATE = 1.0 / 35.0;
const DEFAULT_JPY_TO_USD_RATE = 1.0 / 150.0;

/**
 * Normalizes quote-to-USD pip value and fixed-fractional risk sizing across
 * FX (`EURUSD`, `USDJPY`), Metals (`XAUUSD`), Crypto (`BTCUSDT`), and Thai SET (`SET:PTT`).
 * Exact `<= 1e-6` parity with Mobile `AtrStopRrGuard.kt`.
 */
export function computeMultiCurrencyPipSizing(params: {
  symbol: string;
  equityUsd: number;
  riskPct: number;
  entryPrice: number;
  stopLossPrice: number;
  quoteToUsdRateOverride?: number | null;
}): MultiCurrencyPipSizingResult {
  const raw = params.symbol.trim().toUpperCase();
  const colonIdx = raw.lastIndexOf(":");
  const prefix = colonIdx >= 0 ? raw.slice(0, colonIdx) : "";
  const bare = (colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw).replace(/[/\-_\s]/g, "");

  let quoteCurrency = "USD";
  let baseCurrency = "";
  let pipSize = 0.01;
  let lotSize = 1.0;

  if (prefix === "SET") {
    quoteCurrency = "THB";
    pipSize = 0.25;
    lotSize = 100.0;
  } else if (bare.includes("XAU") || bare.includes("GOLD")) {
    quoteCurrency = "USD";
    pipSize = 0.1;
    lotSize = 100.0;
  } else if (bare.endsWith("USDT") || bare.endsWith("USDC")) {
    quoteCurrency = "USD";
    pipSize = 1.0;
    lotSize = 1.0;
  } else if (/^[A-Z]{6}$/.test(bare)) {
    baseCurrency = bare.slice(0, 3);
    quoteCurrency = bare.slice(3, 6);
    pipSize = quoteCurrency === "JPY" ? 0.01 : 0.0001;
    lotSize = 100_000.0;
  }

  const invalid = (reason: "INVALID_SIZING_INPUT" | "MISSING_QUOTE_TO_USD_RATE"): MultiCurrencyPipSizingResult => ({
    valid: false,
    reason,
    normalizedSymbol: bare || raw,
    quoteCurrency,
    pipSize,
    lotSize,
    quoteToUsdRate: 0,
    pipValuePerUnitUsd: 0,
    pipValuePerLotUsd: 0,
    stopDistancePips: 0,
    riskBudgetUsd: 0,
    recommendedUnits: 0,
    recommendedLots: 0,
    positionNotionalUsd: 0,
    verifiedRiskUsd: 0,
  });

  if (
    !Number.isFinite(params.equityUsd) || params.equityUsd <= 0 ||
    !Number.isFinite(params.riskPct) || params.riskPct <= 0 ||
    !Number.isFinite(params.entryPrice) || params.entryPrice <= 0 ||
    !Number.isFinite(params.stopLossPrice) || params.stopLossPrice <= 0 ||
    Math.abs(params.entryPrice - params.stopLossPrice) <= 1e-9
  ) {
    return invalid("INVALID_SIZING_INPUT");
  }

  let quoteToUsdRate: number;
  if (
    params.quoteToUsdRateOverride !== undefined &&
    params.quoteToUsdRateOverride !== null &&
    Number.isFinite(params.quoteToUsdRateOverride) &&
    params.quoteToUsdRateOverride > 0
  ) {
    quoteToUsdRate = params.quoteToUsdRateOverride;
  } else if (quoteCurrency === "USD") {
    quoteToUsdRate = 1.0;
  } else if (quoteCurrency === "JPY") {
    quoteToUsdRate = baseCurrency === "USD" ? 1.0 / params.entryPrice : DEFAULT_JPY_TO_USD_RATE;
  } else if (quoteCurrency === "THB") {
    quoteToUsdRate = DEFAULT_THB_TO_USD_RATE;
  } else {
    return invalid("MISSING_QUOTE_TO_USD_RATE");
  }

  const stopDistancePrice = Math.abs(params.entryPrice - params.stopLossPrice);
  const pipValuePerUnitUsd = pipSize * quoteToUsdRate;
  const pipValuePerLotUsd = lotSize * pipValuePerUnitUsd;
  const stopDistancePips = stopDistancePrice / pipSize;
  const riskBudgetUsd = params.equityUsd * (params.riskPct / 100.0);
  const lossPerUnitUsd = stopDistancePrice * quoteToUsdRate;
  const recommendedUnits = riskBudgetUsd / lossPerUnitUsd;
  const recommendedLots = recommendedUnits / lotSize;
  const positionNotionalUsd = recommendedUnits * params.entryPrice * quoteToUsdRate;
  const verifiedRiskUsd = stopDistancePips * pipValuePerLotUsd * recommendedLots;

  return {
    valid: true,
    reason: null,
    normalizedSymbol: bare || raw,
    quoteCurrency,
    pipSize,
    lotSize,
    quoteToUsdRate,
    pipValuePerUnitUsd,
    pipValuePerLotUsd,
    stopDistancePips,
    riskBudgetUsd,
    recommendedUnits,
    recommendedLots,
    positionNotionalUsd,
    verifiedRiskUsd,
  };
}
