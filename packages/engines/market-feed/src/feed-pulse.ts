/**
 * Active-symbol polling pulse delegate and symbol spec resolution helper
 * extracted from `MarketFeedHub` (`index.ts`, Cycle 781).
 */
import type { FeedMode, KernelEventBus, MarketBar, PriceTick, SymbolSpec, Timeframe } from "@luxalgo-ai/shared";
import { timeframeToMs } from "@luxalgo-ai/shared";
import { SYMBOL_CATALOG, findSymbolSpec, stepSyntheticTick } from "./synthetic.js";
import {
  MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
} from "./circuit-breaker.js";
import {
  inferTradingViewSymbol,
  resolveKnownTradingViewShorthand,
  type TradingViewQuote,
} from "./tradingview.js";
import {
  MAX_BARS_CACHE,
  MAX_LAST_PRICES_ENTRIES,
  applyTradingViewQuotePulse,
  fetchBinanceKlinesRest,
  mergeIncomingBinanceBars,
  setBoundedMap,
} from "./feed-utils.js";

export interface CachedBarSeries {
  at: number;
  bars: MarketBar[];
}

const PULSE_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

export function resolveFeedSymbolSpec(params: {
  rawSymbol: string;
  feedMode?: FeedMode;
  customSymbols: Map<string, SymbolSpec>;
}): SymbolSpec {
  const requested = (typeof params.rawSymbol === "string" ? params.rawSymbol : "")
    .replace(PULSE_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase();
  const shorthandTv =
    !params.customSymbols.has(requested) &&
    !SYMBOL_CATALOG.some((s) => s.symbol === requested) &&
    !requested.includes(":")
      ? resolveKnownTradingViewShorthand(requested)
      : null;
  return (
    params.customSymbols.get(shorthandTv ?? requested) ??
    (shorthandTv
      ? findSymbolSpec(shorthandTv)
      : params.feedMode === "tradingview" && !requested.includes(":")
        ? findSymbolSpec(inferTradingViewSymbol(requested))
        : findSymbolSpec(requested))
  );
}

export async function pulseMarketFeedSymbol(params: {
  symbol: string;
  timeframe: Timeframe;
  spec: SymbolSpec;
  key: string;
  bus: KernelEventBus;
  barCache: Map<string, CachedBarSeries>;
  lastPrices: Map<string, PriceTick>;
  dataSourceByKey: Map<string, string>;
  circuitBreaker: MarketProviderCircuitBreaker;
  lastTvPulseAt: number;
  getBars: (symbol: string, timeframe: Timeframe, limit: number) => Promise<MarketBar[]>;
  getTradingViewTa: (symbol: string) => Promise<TradingViewQuote | null>;
  emitTick: (symbol: string, timeframe: Timeframe, bar: MarketBar, bars: MarketBar[], source: string) => void;
}): Promise<number> {
  const { symbol, timeframe, spec, key, bus, barCache, lastPrices, dataSourceByKey, circuitBreaker } = params;
  let lastTvPulseAt = params.lastTvPulseAt;

  let cachedEntry = barCache.get(key);
  let bars = cachedEntry?.bars;
  if (!bars || bars.length === 0) {
    bars = await params.getBars(symbol, timeframe, 300);
    if (bars.length === 0) return lastTvPulseAt;
    cachedEntry = barCache.get(key);
  }
  if (cachedEntry) {
    cachedEntry.at = Date.now();
  }

  const currentSource =
    dataSourceByKey.get(key) ??
    (spec.feedMode === "crypto-live"
      ? "binance-live"
      : spec.feedMode === "tradingview"
        ? "tradingview-live"
        : "synthetic-us");

  // 1. TradingView Live Polling (every 3s via Scanner API -> updates active candle live!)
  if (spec.feedMode === "tradingview" && currentSource.startsWith("tradingview")) {
    const now = Date.now();
    if (!Number.isFinite(lastTvPulseAt)) lastTvPulseAt = 0;
    if (now - lastTvPulseAt < 3000) return lastTvPulseAt;
    lastTvPulseAt = now;
    const quote = await params.getTradingViewTa(symbol).catch(() => null);
    if (!quote || typeof quote.close !== "number" || !Number.isFinite(quote.close) || quote.close <= 0) {
      return lastTvPulseAt;
    }
    const { tick, closedBar } = applyTradingViewQuotePulse({
      bars, quote, symbol, timeframe, source: currentSource, now,
    });
    setBoundedMap(lastPrices, symbol, tick, MAX_LAST_PRICES_ENTRIES);
    bus.emit("tick", tick);
    if (closedBar) bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
    return lastTvPulseAt;
  }

  // 2. Binance Live Crypto Polling
  if (spec.feedMode === "crypto-live" && currentSource === "binance-live") {
    if (circuitBreaker.isOpen(PROVIDER_BINANCE)) return lastTvPulseAt;
    const latest = await fetchBinanceKlinesRest(symbol, timeframe, 3).catch(() => null);
    if (Array.isArray(latest) && latest.length > 0) {
      circuitBreaker.recordSuccess(PROVIDER_BINANCE);
      const closedBar = mergeIncomingBinanceBars(bars, latest);
      const tail = bars[bars.length - 1];
      if (tail) params.emitTick(symbol, timeframe, tail, bars, "binance-live");
      if (closedBar) bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
      return lastTvPulseAt;
    }
    circuitBreaker.recordFailure(PROVIDER_BINANCE);
    return lastTvPulseAt;
  }

  // 3. Synthetic US or offline fallback tick
  const tfMs = timeframeToMs(timeframe);
  const prevLast = bars[bars.length - 1];
  if (!prevLast) return lastTvPulseAt;
  const { bar: nextBar, closedBar } = stepSyntheticTick(spec, prevLast, tfMs, Date.now());
  if (closedBar) {
    bars[bars.length - 1] = closedBar;
    bars.push(nextBar);
    if (bars.length > MAX_BARS_CACHE) bars.shift();
    params.emitTick(symbol, timeframe, nextBar, bars, currentSource);
    bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
  } else {
    bars[bars.length - 1] = nextBar;
    params.emitTick(symbol, timeframe, nextBar, bars, currentSource);
  }
  return lastTvPulseAt;
}
