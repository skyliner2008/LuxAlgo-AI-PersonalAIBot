import type { FeedMode, KernelEventBus, MarketBar, PriceTick, SymbolSpec, Timeframe } from "@luxalgo-ai/shared";
import { timeframeToMs } from "@luxalgo-ai/shared";
import {
  SYMBOL_CATALOG,
  findSymbolSpec,
  generateSyntheticBars,
  getDefaultSymbolForMode,
  stepSyntheticTick,
} from "./synthetic.js";
import {
  MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
  PROVIDER_TRADINGVIEW_BARS,
  PROVIDER_TRADINGVIEW_SCAN,
  PROVIDER_YAHOO,
  DEFAULT_FEED_COOLDOWN_MS,
  DEFAULT_FEED_FAILURE_THRESHOLD,
  type ProviderHealthEntry,
} from "./circuit-breaker.js";
import {
  fetchTradingViewBars,
  fetchTradingViewQuotes,
  fetchTradingViewScreener,
  inferTradingViewSymbol,
  resolveKnownTradingViewShorthand,
  searchTradingViewSymbols,
  type TradingViewMarket,
  type TradingViewQuote,
} from "./tradingview.js";

import {
  MAX_BARS_CACHE,
  MAX_BAR_CACHE_ENTRIES,
  MAX_CUSTOM_SYMBOLS_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MAX_TV_QUOTE_CACHE_ENTRIES,
  applyTradingViewQuotePulse,
  computeFeedChangePct,
  feedCacheKey,
  feedCacheTtlMs,
  fetchBinanceKlinesRest,
  mergeIncomingBinanceBars,
  sanitizeMarketBars,
  setBoundedMap,
} from "./feed-utils.js";

export {
  MAX_BAR_CACHE_ENTRIES,
  MAX_CUSTOM_SYMBOLS_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MAX_TV_QUOTE_CACHE_ENTRIES,
  sanitizeMarketBars,
} from "./feed-utils.js";

interface CachedBarSeries {
  at: number;
  bars: MarketBar[];
}

export interface MarketFeedOptions {
  bus: KernelEventBus;
  initialMode?: FeedMode;
  initialSymbol?: string;
  initialTimeframe?: Timeframe;
  circuitBreaker?: MarketProviderCircuitBreaker;
}

export class MarketFeedHub {
  private readonly bus: KernelEventBus;
  private mode: FeedMode;
  private activeSymbol: string;
  private activeTimeframe: Timeframe;
  private readonly barCache = new Map<string, CachedBarSeries>();
  private readonly lastPrices = new Map<string, PriceTick>();
  private readonly dataSourceByKey = new Map<string, string>();
  private readonly customSymbols = new Map<string, SymbolSpec>();
  private readonly tvQuoteCache = new Map<string, { at: number; quote: TradingViewQuote }>();
  private readonly circuitBreaker: MarketProviderCircuitBreaker;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastTvPulseAt = 0;
  private running = false;

  constructor(options: MarketFeedOptions) {
    this.bus = options.bus;
    this.mode = options.initialMode ?? "crypto-live";
    this.activeSymbol = (options.initialSymbol ?? getDefaultSymbolForMode(this.mode)).toUpperCase();
    this.activeTimeframe = options.initialTimeframe ?? "1m";
    this.circuitBreaker = options.circuitBreaker ?? new MarketProviderCircuitBreaker();
  }

  getProviderHealth(nowMs = Date.now()): Record<string, ProviderHealthEntry> {
    return this.circuitBreaker.getSnapshot(nowMs);
  }

  getCacheStats(): {
    barCacheSize: number;
    lastPricesSize: number;
    customSymbolsSize: number;
    tvQuoteCacheSize: number;
    dataSourceSize: number;
  } {
    return {
      barCacheSize: this.barCache.size,
      lastPricesSize: this.lastPrices.size,
      customSymbolsSize: this.customSymbols.size,
      tvQuoteCacheSize: this.tvQuoteCache.size,
      dataSourceSize: this.dataSourceByKey.size,
    };
  }

  getState(): {
    feedMode: FeedMode;
    activeSymbol: string;
    activeTimeframe: Timeframe;
    source: string;
  } {
    const key = this.cacheKey(this.activeSymbol, this.activeTimeframe);
    const defaultSrc =
      this.mode === "crypto-live"
        ? "binance-public"
        : this.mode === "tradingview"
          ? "tradingview-live"
          : "synthetic-us";
    return {
      feedMode: this.mode,
      activeSymbol: this.activeSymbol,
      activeTimeframe: this.activeTimeframe,
      source: this.dataSourceByKey.get(key) ?? defaultSrc,
    };
  }

  listSymbols(mode?: FeedMode): SymbolSpec[] {
    const merged: SymbolSpec[] = [...SYMBOL_CATALOG, ...this.customSymbols.values()];
    if (!mode) return merged;
    return merged.filter((s) => s.feedMode === mode);
  }

  registerCustomSymbol(spec: SymbolSpec): void {
    const upper = spec.symbol.toUpperCase();
    if (SYMBOL_CATALOG.some((s) => s.symbol === upper)) return;
    setBoundedMap(this.customSymbols, upper, { ...spec, symbol: upper }, MAX_CUSTOM_SYMBOLS_ENTRIES);
  }

  getLastPrice(symbol: string): number | undefined {
    const upper = symbol.toUpperCase();
    const direct = this.lastPrices.get(upper)?.price;
    if (direct !== undefined) return direct;
    // Also match stripped ticker (e.g. "NVDA" matches "NASDAQ:NVDA")
    if (!upper.includes(":")) {
      for (const [key, tick] of this.lastPrices.entries()) {
        if (key.endsWith(`:${upper}`)) return tick.price;
      }
    }
    return undefined;
  }

  getAllTicks(): PriceTick[] {
    return [...this.lastPrices.values()];
  }

  async setSelection(next: { feedMode?: FeedMode; symbol?: string; timeframe?: Timeframe }): Promise<{
    feedMode: FeedMode;
    activeSymbol: string;
    activeTimeframe: Timeframe;
    bars: MarketBar[];
    source: string;
  }> {
    if (next.feedMode && next.feedMode !== this.mode) {
      this.mode = next.feedMode;
      if (!next.symbol) {
        this.activeSymbol = getDefaultSymbolForMode(this.mode);
      }
    }
    if (next.symbol) {
      const requested = next.symbol.trim().toUpperCase();
      const shorthandTv =
        !this.customSymbols.has(requested) &&
        !SYMBOL_CATALOG.some((s) => s.symbol === requested) &&
        !requested.includes(":")
          ? resolveKnownTradingViewShorthand(requested)
          : null;
      const spec =
        this.customSymbols.get(requested) ??
        (shorthandTv
          ? findSymbolSpec(shorthandTv)
          : next.feedMode === "tradingview" && !requested.includes(":")
            ? findSymbolSpec(inferTradingViewSymbol(requested))
            : findSymbolSpec(requested));
      this.activeSymbol = spec.symbol;
      this.mode = next.feedMode ?? spec.feedMode;
      if (!SYMBOL_CATALOG.some((s) => s.symbol === spec.symbol)) {
        this.registerCustomSymbol({ ...spec, feedMode: this.mode });
      }
    }
    if (next.timeframe) {
      this.activeTimeframe = next.timeframe;
    }

    const bars = await this.getBars(this.activeSymbol, this.activeTimeframe, 300);
    const source = this.dataSourceByKey.get(this.cacheKey(this.activeSymbol, this.activeTimeframe)) ?? this.mode;

    this.bus.emit("modeChanged", {
      feedMode: this.mode,
      symbol: this.activeSymbol,
      timeframe: this.activeTimeframe,
    });

    const latest = bars[bars.length - 1];
    if (latest) {
      this.emitTick(this.activeSymbol, this.activeTimeframe, latest, bars, source);
    }

    return {
      feedMode: this.mode,
      activeSymbol: this.activeSymbol,
      activeTimeframe: this.activeTimeframe,
      bars,
      source,
    };
  }

  async getBars(symbol: string, timeframe: Timeframe = this.activeTimeframe, limit = 300): Promise<MarketBar[]> {
    const upper = symbol.trim().toUpperCase();
    const shorthandTv =
      !this.customSymbols.has(upper) &&
      !SYMBOL_CATALOG.some((s) => s.symbol === upper) &&
      !upper.includes(":")
        ? resolveKnownTradingViewShorthand(upper)
        : null;
    const spec = this.customSymbols.get(shorthandTv ?? upper) ?? findSymbolSpec(shorthandTv ?? upper);
    const key = this.cacheKey(spec.symbol, timeframe);
    const clampedLimit = Math.min(Math.max(10, limit), MAX_BARS_CACHE);
    const cached = this.barCache.get(key);
    const ttlMs = this.cacheTtlMs(timeframe);
    if (
      cached &&
      Date.now() - cached.at <= ttlMs &&
      cached.bars.length >= clampedLimit
    ) {
      setBoundedMap(this.barCache, key, cached, MAX_BAR_CACHE_ENTRIES);
      return cached.bars.slice(-clampedLimit);
    }

    let bars: MarketBar[] | null = null;
    let source = "synthetic-us";

    if (spec.feedMode === "tradingview") {
      if (!this.circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_BARS)) {
        bars = await fetchTradingViewBars(spec.symbol, timeframe, MAX_BARS_CACHE).catch(() => null);
        if (bars && bars.length > 0) {
          this.circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_BARS);
          bars = sanitizeMarketBars(bars);
          source = "tradingview-live";
        } else {
          this.circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_BARS);
        }
      }
      if (!bars || bars.length === 0) {
        if (cached && cached.bars.length > 0) {
          bars = cached.bars;
          source = "tradingview-stale-cache";
        } else {
          // Fallback if TradingView WS is unreachable/cooling down and no stale cache exists
          const quotes = !this.circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)
            ? await fetchTradingViewQuotes([spec.symbol]).catch(() => [])
            : [];
          if (quotes[0]) this.circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_SCAN);
          else if (!this.circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)) {
            this.circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_SCAN);
          }
          const seededSpec = quotes[0] ? { ...spec, basePrice: quotes[0].close } : spec;
          bars = sanitizeMarketBars(generateSyntheticBars(seededSpec, timeframe, MAX_BARS_CACHE));
          source = quotes[0] ? "tradingview-quote-fallback" : "tradingview-offline-sim";
        }
      }
    } else if (spec.feedMode === "crypto-live") {
      if (!this.circuitBreaker.isOpen(PROVIDER_BINANCE)) {
        bars = await this.fetchBinanceKlines(spec.symbol, timeframe, MAX_BARS_CACHE);
        if (bars && bars.length > 0) {
          this.circuitBreaker.recordSuccess(PROVIDER_BINANCE);
          bars = sanitizeMarketBars(bars);
          source = "binance-live";
        } else {
          this.circuitBreaker.recordFailure(PROVIDER_BINANCE);
        }
      }
      if (!bars || bars.length === 0) {
        if (cached && cached.bars.length > 0) {
          bars = cached.bars;
          source = "binance-stale-cache";
        } else {
          // Offline / geo-blocked fallback keeps the terminal 100% operational
          bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
          source = "crypto-fallback-sim";
        }
      }
    } else {
      bars = sanitizeMarketBars(generateSyntheticBars(spec, timeframe, MAX_BARS_CACHE));
      source = "synthetic-us";
    }

    const evictedBarKey = setBoundedMap(this.barCache, key, { at: Date.now(), bars }, MAX_BAR_CACHE_ENTRIES);
    if (evictedBarKey !== undefined) {
      this.dataSourceByKey.delete(evictedBarKey);
    }
    setBoundedMap(this.dataSourceByKey, key, source, MAX_BAR_CACHE_ENTRIES);
    const last = bars[bars.length - 1];
    if (last) {
      this.recordTickOnly(spec.symbol, timeframe, last, bars, source);
    }
    return bars.slice(-clampedLimit);
  }

  // ── TradingView Technical Analysis, Screener & Live Symbol Search ───────────

  async getTradingViewTa(rawSymbol?: string): Promise<TradingViewQuote | null> {
    const tvSymbol = inferTradingViewSymbol(rawSymbol ?? this.activeSymbol);
    const cached = this.tvQuoteCache.get(tvSymbol);
    if (cached && Date.now() - cached.at < 4000) return cached.quote;
    if (this.circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)) {
      return cached?.quote ?? null;
    }
    const rows = await fetchTradingViewQuotes([tvSymbol]).catch(() => []);
    const quote = rows[0] ?? null;
    if (quote) {
      this.circuitBreaker.recordSuccess(PROVIDER_TRADINGVIEW_SCAN);
      setBoundedMap(this.tvQuoteCache, tvSymbol, { at: Date.now(), quote }, MAX_TV_QUOTE_CACHE_ENTRIES);
      return quote;
    }
    this.circuitBreaker.recordFailure(PROVIDER_TRADINGVIEW_SCAN);
    return cached?.quote ?? null;
  }

  async searchTradingView(query: string, market: TradingViewMarket | "all" = "all", limit = 15): Promise<TradingViewQuote[]> {
    return searchTradingViewSymbols(query, market, limit);
  }

  async getTradingViewScreener(market: Exclude<TradingViewMarket, "global"> = "america"): Promise<TradingViewQuote[]> {
    return fetchTradingViewScreener(market);
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    // Warm up active symbol immediately
    await this.getBars(this.activeSymbol, this.activeTimeframe, 300);

    // 1.5s unified tick cadence: polls live Binance klines for crypto-live,
    // polls live TradingView Scanner every 3s for tradingview, or advances synthetic ticks.
    this.pollTimer = setInterval(() => {
      void this.pulseActiveSymbol();
    }, 1500);
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pulseActiveSymbol(): Promise<void> {
    if (!this.running) return;
    const symbol = this.activeSymbol;
    const timeframe = this.activeTimeframe;
    const spec = this.customSymbols.get(symbol) ?? findSymbolSpec(symbol);
    const key = this.cacheKey(symbol, timeframe);

    let cachedEntry = this.barCache.get(key);
    let bars = cachedEntry?.bars;
    if (!bars || bars.length === 0) {
      bars = await this.getBars(symbol, timeframe, 300);
      if (bars.length === 0) return;
      cachedEntry = this.barCache.get(key);
    }
    if (cachedEntry) {
      cachedEntry.at = Date.now();
    }

    const currentSource =
      this.dataSourceByKey.get(key) ??
      (spec.feedMode === "crypto-live"
        ? "binance-live"
        : spec.feedMode === "tradingview"
          ? "tradingview-live"
          : "synthetic-us");

    // 1. TradingView Live Polling (every 3s via Scanner API -> updates active candle live!)
    if (spec.feedMode === "tradingview" && currentSource.startsWith("tradingview")) {
      const now = Date.now();
      if (now - this.lastTvPulseAt < 3000) return;
      this.lastTvPulseAt = now;
      const quote = await this.getTradingViewTa(symbol);
      if (!quote) return;
      const { tick, closedBar } = applyTradingViewQuotePulse({
        bars, quote, symbol, timeframe, source: currentSource, now,
      });
      this.lastPrices.set(symbol, tick);
      this.bus.emit("tick", tick);
      if (closedBar) this.bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
      return;
    }

    // 2. Binance Live Crypto Polling
    if (spec.feedMode === "crypto-live" && currentSource === "binance-live") {
      if (this.circuitBreaker.isOpen(PROVIDER_BINANCE)) return;
      const latest = await this.fetchBinanceKlines(symbol, timeframe, 3);
      if (latest && latest.length > 0) {
        this.circuitBreaker.recordSuccess(PROVIDER_BINANCE);
        const closedBar = mergeIncomingBinanceBars(bars, latest);
        this.emitTick(symbol, timeframe, bars[bars.length - 1]!, bars, "binance-live");
        if (closedBar) this.bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
        return;
      }
      this.circuitBreaker.recordFailure(PROVIDER_BINANCE);
      return;
    }

    // 3. Synthetic US or offline fallback tick
    const tfMs = timeframeToMs(timeframe);
    const prevLast = bars[bars.length - 1]!;
    const { bar: nextBar, closedBar } = stepSyntheticTick(spec, prevLast, tfMs, Date.now());
    if (closedBar) {
      bars[bars.length - 1] = closedBar;
      bars.push(nextBar);
      if (bars.length > MAX_BARS_CACHE) bars.shift();
      this.emitTick(symbol, timeframe, nextBar, bars, currentSource);
      this.bus.emit("barClosed", { symbol, timeframe, bar: closedBar, bars: bars.slice() });
    } else {
      bars[bars.length - 1] = nextBar;
      this.emitTick(symbol, timeframe, nextBar, bars, currentSource);
    }
  }

  private async fetchBinanceKlines(symbol: string, timeframe: Timeframe, limit: number): Promise<MarketBar[] | null> {
    return fetchBinanceKlinesRest(symbol, timeframe, limit);
  }

  private computeChangePct(bars: MarketBar[], currentPrice: number): number {
    return computeFeedChangePct(bars, currentPrice);
  }

  private recordTickOnly(
    symbol: string,
    timeframe: Timeframe,
    bar: MarketBar,
    bars: MarketBar[],
    source: string,
  ): PriceTick {
    const tick: PriceTick = {
      symbol,
      timeframe,
      price: bar.close,
      time: Date.now(),
      change24hPct: this.computeChangePct(bars, bar.close),
      bar,
      source,
    };
    setBoundedMap(this.lastPrices, symbol, tick, MAX_LAST_PRICES_ENTRIES);
    return tick;
  }

  private emitTick(symbol: string, timeframe: Timeframe, bar: MarketBar, bars: MarketBar[], source: string): void {
    const tick = this.recordTickOnly(symbol, timeframe, bar, bars, source);
    this.bus.emit("tick", tick);
  }

  private cacheTtlMs(timeframe: Timeframe): number {
    return feedCacheTtlMs(timeframe);
  }

  private cacheKey(symbol: string, timeframe: Timeframe): string {
    return feedCacheKey(symbol, timeframe);
  }
}

export {
  DEFAULT_FEED_COOLDOWN_MS,
  DEFAULT_FEED_FAILURE_THRESHOLD,
  MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
  PROVIDER_TRADINGVIEW_BARS,
  PROVIDER_TRADINGVIEW_SCAN,
  PROVIDER_YAHOO,
  type ProviderHealthEntry,
} from "./circuit-breaker.js";
export { SYMBOL_CATALOG, findSymbolSpec, getDefaultSymbolForMode } from "./synthetic.js";
export {
  fetchTradingViewBars,
  fetchTradingViewQuotes,
  fetchTradingViewScreener,
  inferTradingViewMarket,
  inferTradingViewSymbol,
  resolveKnownTradingViewShorthand,
  searchTradingViewSymbols,
  type TradingViewMarket,
  type TradingViewQuote,
  type TradingViewRating,
} from "./tradingview.js";
