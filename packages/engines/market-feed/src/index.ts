import type { FeedMode, KernelEventBus, MarketBar, PriceTick, SymbolSpec, Timeframe } from "@luxalgo-ai/shared";
import {
  SYMBOL_CATALOG,
  findSymbolSpec,
  getDefaultSymbolForMode,
} from "./synthetic.js";
import { loadProviderBars } from "./feed-loader.js";
import {
  MarketProviderCircuitBreaker,
  PROVIDER_TRADINGVIEW_SCAN,
  type ProviderHealthEntry,
} from "./circuit-breaker.js";
import {
  fetchTradingViewQuotes,
  fetchTradingViewScreener,
  inferTradingViewSymbol,
  searchTradingViewSymbols,
  type TradingViewMarket,
  type TradingViewQuote,
} from "./tradingview.js";
import {
  pulseMarketFeedSymbol,
  resolveFeedSymbolSpec,
  type CachedBarSeries,
} from "./feed-pulse.js";
import {
  MAX_BARS_CACHE,
  MAX_CUSTOM_SYMBOLS_ENTRIES,
  MAX_BAR_CACHE_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MAX_TV_QUOTE_CACHE_ENTRIES,
  computeFeedChangePct,
  feedCacheKey,
  normalizeFeedSymbol,
  feedCacheTtlMs,
  fetchBinanceKlinesRest,
  setBoundedMap,
} from "./feed-utils.js";

export {
  MAX_BAR_CACHE_ENTRIES,
  MAX_CUSTOM_SYMBOLS_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MAX_TV_QUOTE_CACHE_ENTRIES,
  aggregateMarketBarsToTimeframe,
  auditMarketBarSeries,
  detectMarketBarGaps,
  sanitizeMarketBars,
  stitchOlderMarketBars,
  type BarContinuityGap,
  type BarContinuityReport,
} from "./feed-utils.js";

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
    this.activeSymbol = normalizeFeedSymbol(options.initialSymbol ?? "") || getDefaultSymbolForMode(this.mode);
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
    const upper = normalizeFeedSymbol(spec.symbol);
    if (!upper) return;
    if (SYMBOL_CATALOG.some((s) => s.symbol === upper)) return;
    setBoundedMap(this.customSymbols, upper, { ...spec, symbol: upper }, MAX_CUSTOM_SYMBOLS_ENTRIES);
  }

  getLastPrice(symbol: string): number | undefined {
    const upper = normalizeFeedSymbol(symbol);
    if (!upper) return undefined;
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
      const spec = resolveFeedSymbolSpec({
        rawSymbol: next.symbol,
        ...(next.feedMode ? { feedMode: next.feedMode } : {}),
        customSymbols: this.customSymbols,
      });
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
    const upper = normalizeFeedSymbol(symbol);
    if (!upper) return [];
    const spec = resolveFeedSymbolSpec({
      rawSymbol: upper,
      customSymbols: this.customSymbols,
    });
    const key = this.cacheKey(spec.symbol, timeframe);
    const clampedLimit = Number.isFinite(limit) ? Math.min(Math.max(10, Math.floor(limit)), MAX_BARS_CACHE) : 300;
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

    const { bars, source } = await loadProviderBars({
      spec,
      timeframe,
      cachedBars: cached?.bars,
      circuitBreaker: this.circuitBreaker,
    });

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
    if (!tvSymbol) return null;
    const cached = this.tvQuoteCache.get(tvSymbol);
    if (cached && Date.now() - cached.at < 4000) return cached.quote;
    if (this.circuitBreaker.isOpen(PROVIDER_TRADINGVIEW_SCAN)) {
      return cached?.quote ?? null;
    }
    const rows = await fetchTradingViewQuotes([tvSymbol]).catch(() => []);
    const quote = Array.isArray(rows) ? rows[0] ?? null : null;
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
    try {
      this.lastTvPulseAt = await pulseMarketFeedSymbol({
        symbol,
        timeframe,
        spec,
        key,
        bus: this.bus,
        barCache: this.barCache,
        lastPrices: this.lastPrices,
        dataSourceByKey: this.dataSourceByKey,
        circuitBreaker: this.circuitBreaker,
        lastTvPulseAt: this.lastTvPulseAt,
        getBars: (s, tf, lim) => this.getBars(s, tf, lim),
        getTradingViewTa: (s) => this.getTradingViewTa(s),
        emitTick: (s, tf, b, bs, src) => this.emitTick(s, tf, b, bs, src),
      });
    } catch {
      // Keep polling loop resilient to transient provider rejections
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
