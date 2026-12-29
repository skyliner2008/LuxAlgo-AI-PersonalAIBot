/**
 * Multi-provider bar fetching with circuit-breaker & stale-cache failover
 * extracted from `MarketFeedHub` (`index.ts`, Wave 102 Cycle 576) — strict acyclic DAG.
 */
import type { MarketBar, SymbolSpec, Timeframe } from "@luxalgo-ai/shared";
import {
  type MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
  PROVIDER_TRADINGVIEW_BARS,
  PROVIDER_TRADINGVIEW_SCAN,
} from "./circuit-breaker.js";
import { MAX_BARS_CACHE, fetchBinanceKlinesRest, sanitizeMarketBars } from "./feed-utils.js";
import { generateSyntheticBars } from "./synthetic.js";
import { fetchTradingViewBars, fetchTradingViewQuotes } from "./tradingview.js";

export async function loadProviderBars(params: {
  spec: SymbolSpec;
  timeframe: Timeframe;
  cachedBars: MarketBar[] | undefined;
  circuitBreaker: MarketProviderCircuitBreaker;
}): Promise<{ bars: MarketBar[]; source: string }> {
  const { spec, timeframe, cachedBars, circuitBreaker } = params;
  let bars: MarketBar[] | null = null;
  let source = "synthetic-us";

  if (spec.feedMode === "tradingview") {
    if (!circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_BARS)) {
      bars = await fetchTradingViewBars(spec.symbol, timeframe, MAX_BARS_CACHE).catch(() => null);
      if (bars && bars.length > 0) {
        circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_BARS);
        bars = sanitizeMarketBars(bars);
        source = "tradingview-live";
      } else {
        circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_BARS);
      }
    }
    if (!bars || bars.length === 0) {
      if (cachedBars && cachedBars.length > 0) {
        bars = cachedBars;
        source = "tradingview-stale-cache";
      } else {
        const quotes = !circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)
          ? await fetchTradingViewQuotes([spec.symbol]).catch(() => [])
          : [];
        if (quotes[0]) circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_SCAN);
        else if (!circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)) {
          circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_SCAN);
        }
        const seededSpec = quotes[0] ? { ...spec, basePrice: quotes[0].close } : spec;
        bars = sanitizeMarketBars(generateSyntheticBars(seededSpec, timeframe, MAX_BARS_CACHE));
        source = quotes[0] ? "tradingview-quote-fallback" : "tradingview-offline-sim";
      }
    }
  } else if (spec.feedMode === "crypto-live") {
    if (!circuitBreaker.isOpen(PROVIDER_BINANCE)) {
      bars = await fetchBinanceKlinesRest(spec.symbol, timeframe, MAX_BARS_CACHE);
      if (bars && bars.length > 0) {
        circuitBreaker.recordSuccess(PROVIDER_BINANCE);
        bars = sanitizeMarketBars(bars);
        source = "binance-live";
      } else {
        circuitBreaker.recordFailure(PROVIDER_BINANCE);
      }
    }
    if (!bars || bars.length === 0) {
      if (cachedBars && cachedBars.length > 0) {
        bars = cachedBars;
        source = "binance-stale-cache";
      } else {
        bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
        source = "crypto-fallback-sim";
      }
    }
  } else {
    bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
    source = "synthetic-us";
  }

  return { bars, source };
}
