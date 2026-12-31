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
import {
  MAX_BARS_CACHE,
  auditMarketBarSeries,
  fetchBinanceKlinesRest,
  sanitizeMarketBars,
  type BarContinuityReport,
} from "./feed-utils.js";
import { generateSyntheticBars } from "./synthetic.js";
import { fetchTradingViewBars, fetchTradingViewQuotes } from "./tradingview.js";

export function auditLoadedBarContinuity(params: {
  bars: MarketBar[];
  timeframe: Timeframe;
  source: string;
  symbol: string;
  maxDepth?: number;
  onGap?: (report: BarContinuityReport) => void;
}): { bars: MarketBar[]; report: BarContinuityReport } {
  const audited = auditMarketBarSeries(params.bars, params.timeframe, params.maxDepth ?? MAX_BARS_CACHE);
  if (audited.report.gapCount > 0) {
    if (params.onGap) {
      params.onGap(audited.report);
    } else if (params.source !== "synthetic-us") {
      console.warn(
        `[MarketFeed] Bar gaps detected [${params.source}] | ${params.symbol} ${params.timeframe} gaps=${audited.report.gapCount} missing=${audited.report.totalMissingBars} ratio=${audited.report.continuityRatio}`,
      );
    }
  }
  return audited;
}

export interface LoadProviderBarsOverrides {
  fetchTradingViewBars?: (symbol: string, timeframe: Timeframe, limit: number) => Promise<MarketBar[]>;
  fetchTradingViewQuotes?: (symbols: string[]) => Promise<Array<{ close: number; bid?: number; ask?: number }>>;
  fetchBinanceKlinesRest?: (symbol: string, timeframe: Timeframe, limit: number) => Promise<MarketBar[]>;
}

export function isUsableFallbackQuote(
  q: { close?: number; bid?: number; ask?: number } | null | undefined,
): q is { close: number; bid?: number; ask?: number } {
  if (!q || typeof q.close !== "number" || !Number.isFinite(q.close) || q.close <= 0) {
    return false;
  }
  const hasBid = typeof q.bid === "number";
  const hasAsk = typeof q.ask === "number";
  if (hasBid || hasAsk) {
    if (!hasBid || !hasAsk) return false;
    if (!Number.isFinite(q.bid!) || !Number.isFinite(q.ask!) || q.bid! <= 0 || q.ask! < q.bid!) {
      return false;
    }
  }
  return true;
}

export interface FailoverEvent {
  symbol: string;
  timeframe: Timeframe;
  provider: string;
  fallbackSource: string;
  reason: "error_or_timeout" | "empty_or_corrupt" | "circuit_open";
}

export async function loadProviderBars(params: {
  spec: SymbolSpec;
  timeframe: Timeframe;
  cachedBars: MarketBar[] | undefined;
  circuitBreaker: MarketProviderCircuitBreaker;
  onGap?: (report: BarContinuityReport) => void;
  onFailover?: (event: FailoverEvent) => void;
  providers?: LoadProviderBarsOverrides;
}): Promise<{ bars: MarketBar[]; source: string }> {
  const { spec, timeframe, cachedBars, circuitBreaker, onGap, onFailover, providers } = params;
  const tvBarsFn = providers?.fetchTradingViewBars ?? fetchTradingViewBars;
  const tvQuotesFn = providers?.fetchTradingViewQuotes ?? fetchTradingViewQuotes;
  const binanceFn = providers?.fetchBinanceKlinesRest ?? fetchBinanceKlinesRest;

  const emitFailover = (provider: string, fallbackSource: string, reason: FailoverEvent["reason"]) => {
    const evt: FailoverEvent = { symbol: spec.symbol, timeframe, provider, fallbackSource, reason };
    if (onFailover) {
      onFailover(evt);
    } else {
      console.warn(
        `[MarketFeed] Failover [${provider} -> ${fallbackSource}] | ${spec.symbol} ${timeframe} reason=${reason}`,
      );
    }
  };

  let bars: MarketBar[] | null = null;
  let source = "synthetic-us";
  let failureReason: FailoverEvent["reason"] = "empty_or_corrupt";

  if (spec.feedMode === "tradingview") {
    if (!circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_BARS)) {
      const raw = await tvBarsFn(spec.symbol, timeframe, MAX_BARS_CACHE).catch(() => {
        failureReason = "error_or_timeout";
        return null;
      });
      const sanitized = Array.isArray(raw) && raw.length > 0 ? sanitizeMarketBars(raw) : [];
      if (sanitized.length > 0) {
        circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_BARS);
        bars = sanitized;
        source = "tradingview-live";
      } else {
        circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_BARS);
      }
    } else {
      failureReason = "circuit_open";
    }
    if (!bars || bars.length === 0) {
      const sanitizedCache = Array.isArray(cachedBars) && cachedBars.length > 0 ? sanitizeMarketBars(cachedBars) : [];
      if (sanitizedCache.length > 0) {
        bars = sanitizedCache;
        source = "tradingview-stale-cache";
        emitFailover(PROVIDER_TRADINGVIEW_BARS, source, failureReason);
      } else {
        const quotes = !circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)
          ? await tvQuotesFn([spec.symbol]).catch(() => [])
          : [];
        const firstQuote = Array.isArray(quotes) ? quotes[0] : null;
        const usableQuote = isUsableFallbackQuote(firstQuote) ? firstQuote : null;
        if (usableQuote) {
          circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_SCAN);
        } else if (!circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)) {
          circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_SCAN);
        }
        const seededSpec = usableQuote ? { ...spec, basePrice: usableQuote.close } : spec;
        bars = sanitizeMarketBars(generateSyntheticBars(seededSpec, timeframe, MAX_BARS_CACHE));
        source = usableQuote ? "tradingview-quote-fallback" : "tradingview-offline-sim";
        emitFailover(PROVIDER_TRADINGVIEW_BARS, source, failureReason);
      }
    }
  } else if (spec.feedMode === "crypto-live") {
    if (!circuitBreaker.isOpen(PROVIDER_BINANCE)) {
      const raw = await binanceFn(spec.symbol, timeframe, MAX_BARS_CACHE).catch(() => {
        failureReason = "error_or_timeout";
        return null;
      });
      const sanitized = Array.isArray(raw) && raw.length > 0 ? sanitizeMarketBars(raw) : [];
      if (sanitized.length > 0) {
        circuitBreaker.recordSuccess(PROVIDER_BINANCE);
        bars = sanitized;
        source = "binance-live";
      } else {
        circuitBreaker.recordFailure(PROVIDER_BINANCE);
      }
    } else {
      failureReason = "circuit_open";
    }
    if (!bars || bars.length === 0) {
      const sanitizedCache = Array.isArray(cachedBars) && cachedBars.length > 0 ? sanitizeMarketBars(cachedBars) : [];
      if (sanitizedCache.length > 0) {
        bars = sanitizedCache;
        source = "binance-stale-cache";
        emitFailover(PROVIDER_BINANCE, source, failureReason);
      } else {
        bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
        source = "crypto-fallback-sim";
        emitFailover(PROVIDER_BINANCE, source, failureReason);
      }
    }
  } else {
    bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
    source = "synthetic-us";
  }

  const audited = auditLoadedBarContinuity({
    bars,
    timeframe,
    source,
    symbol: spec.symbol,
    maxDepth: MAX_BARS_CACHE,
    onGap,
  });
  return { bars: audited.bars, source };
}
