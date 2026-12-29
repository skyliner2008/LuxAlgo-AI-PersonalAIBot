import type { MarketBar, PriceTick, Timeframe } from "@luxalgo-ai/shared";
import { timeframeToMs } from "@luxalgo-ai/shared";
import type { TradingViewQuote } from "./tradingview.js";

export const BINANCE_REST_HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
];

export const MAX_BARS_CACHE = 500;
export const MAX_BAR_CACHE_ENTRIES = 64;
export const MAX_LAST_PRICES_ENTRIES = 256;
export const MAX_CUSTOM_SYMBOLS_ENTRIES = 256;
export const MAX_TV_QUOTE_CACHE_ENTRIES = 128;

type BinanceKline = [
  number, // open time
  string, // open
  string, // high
  string, // low
  string, // close
  string, // volume
  number, // close time
  ...unknown[],
];

export function sanitizeMarketBars(bars: MarketBar[]): MarketBar[] {
  const byTime = new Map<number, MarketBar>();
  for (const b of bars) {
    if (
      !Number.isFinite(b.time) ||
      !Number.isFinite(b.open) ||
      !Number.isFinite(b.high) ||
      !Number.isFinite(b.low) ||
      !Number.isFinite(b.close) ||
      b.time <= 0 ||
      b.open <= 0 ||
      b.high <= 0 ||
      b.low <= 0 ||
      b.close <= 0 ||
      b.high < b.low
    ) {
      continue;
    }
    byTime.set(b.time, {
      time: b.time,
      open: b.open,
      high: Math.max(b.high, b.open, b.close),
      low: Math.min(b.low, b.open, b.close),
      close: b.close,
      volume: Number.isFinite(b.volume) && b.volume >= 0 ? b.volume : 0,
    });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Cross-source history stitch helper (exact parity with Mobile `MarketBarNormalizer.stitchOlderBars`):
 * sanitizes both slices, deduplicates by timestamp preferring `existing` (live/newer) over `older`,
 * returns strictly ascending monotonic order, and caps at `maxBars` keeping the newest candles.
 */
export function stitchOlderMarketBars(
  existing: MarketBar[],
  older: MarketBar[],
  maxBars = MAX_BARS_CACHE,
): MarketBar[] {
  const cleanOlder = sanitizeMarketBars(older);
  const cleanExisting = sanitizeMarketBars(existing);
  if (cleanOlder.length === 0 && cleanExisting.length === 0) return [];
  const merged = new Map<number, MarketBar>();
  for (const bar of cleanOlder) merged.set(bar.time, bar);
  for (const bar of cleanExisting) merged.set(bar.time, bar);
  const sorted = [...merged.values()].sort((a, b) => a.time - b.time);
  return maxBars > 0 && sorted.length > maxBars ? sorted.slice(-maxBars) : sorted;
}

export function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): K | undefined {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) {
      map.delete(oldest);
      map.set(key, value);
      return oldest;
    }
  }
  map.set(key, value);
  return undefined;
}

export async function fetchBinanceKlinesRest(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
): Promise<MarketBar[] | null> {
  for (const host of BINANCE_REST_HOSTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `${host}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}&limit=${limit}`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) continue;
      const rows = (await res.json()) as BinanceKline[];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const parsed = sanitizeMarketBars(
        rows.map((row) => ({
          time: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
        })),
      );
      if (parsed.length > 0) return parsed;
      continue;
    } catch {
      clearTimeout(timeout);
    }
  }
  return null;
}

export function computeFeedChangePct(bars: MarketBar[], currentPrice: number): number {
  const ref = bars[0]?.open;
  if (!ref || ref <= 0) return 0;
  return Number((((currentPrice - ref) / ref) * 100).toFixed(2));
}

export function feedCacheTtlMs(timeframe: Timeframe): number {
  switch (timeframe) {
    case "1m":
      return 15_000;
    case "5m":
      return 30_000;
    case "15m":
      return 60_000;
    default:
      return 120_000;
  }
}

export function feedCacheKey(symbol: string, timeframe: Timeframe): string {
  return `${symbol.toUpperCase()}:${timeframe}`;
}

export function applyTradingViewQuotePulse(params: {
  bars: MarketBar[];
  quote: TradingViewQuote;
  symbol: string;
  timeframe: Timeframe;
  source: string;
  now: number;
}): { tick: PriceTick; closedBar?: MarketBar } {
  const { bars, quote, symbol, timeframe, source, now } = params;
  const tfMs = timeframeToMs(timeframe);
  const bucket = Math.floor(now / tfMs) * tfMs;
  const prevLast = bars[bars.length - 1]!;
  let closedBar: MarketBar | undefined;

  if (bucket > prevLast.time && now - prevLast.time < tfMs * 6) {
    closedBar = prevLast;
    const fresh: MarketBar = {
      time: bucket,
      open: prevLast.close,
      high: Math.max(prevLast.close, quote.close),
      low: Math.min(prevLast.close, quote.close),
      close: quote.close,
      volume: 0,
    };
    bars.push(fresh);
    if (bars.length > MAX_BARS_CACHE) bars.shift();
  } else {
    bars[bars.length - 1] = {
      ...prevLast,
      high: Math.max(prevLast.high, quote.close),
      low: Math.min(prevLast.low, quote.close),
      close: quote.close,
    };
  }

  const activeBar = bars[bars.length - 1]!;
  const tick: PriceTick = {
    symbol,
    timeframe,
    price: quote.close,
    time: now,
    change24hPct: quote.changePct ?? computeFeedChangePct(bars, quote.close),
    bar: activeBar,
    source,
  };
  return { tick, ...(closedBar ? { closedBar } : {}) };
}

export function mergeIncomingBinanceBars(bars: MarketBar[], latest: MarketBar[]): MarketBar | undefined {
  let closedBar: MarketBar | undefined;
  for (const incoming of latest) {
    const prevLast = bars[bars.length - 1];
    if (!prevLast) {
      bars.push(incoming);
    } else if (incoming.time === prevLast.time) {
      bars[bars.length - 1] = incoming;
    } else if (incoming.time > prevLast.time) {
      closedBar = prevLast;
      bars.push(incoming);
      if (bars.length > MAX_BARS_CACHE) bars.shift();
    }
  }
  return closedBar;
}
