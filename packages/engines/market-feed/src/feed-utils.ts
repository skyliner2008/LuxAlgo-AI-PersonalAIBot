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
  if (!Array.isArray(bars) || bars.length === 0) return [];
  const byTime = new Map<number, MarketBar>();
  for (const b of bars) {
    if (
      !b ||
      typeof b !== "object" ||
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
    const t = Math.floor(b.time);
    byTime.set(t, {
      time: t,
      open: b.open,
      high: Math.max(b.high, b.open, b.close),
      low: Math.min(b.low, b.open, b.close),
      close: b.close,
      volume: Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0,
    });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Aggregates sanitized bars into fixed `bucketMs` candles (exact parity with Mobile
 * `MarketBarNormalizer.aggregateToTimeframe`). Handles unsorted inputs, duplicate epoch ms,
 * NaN/negative volumes, and partial trailing buckets without mutating input bars.
 */
export function aggregateMarketBarsToTimeframe(bars: MarketBar[], bucketMs: number): MarketBar[] {
  const clean = sanitizeMarketBars(bars);
  if (clean.length === 0 || !Number.isFinite(bucketMs) || bucketMs <= 0) return clean;
  const safeBucket = Math.floor(bucketMs);
  if (safeBucket <= 0) return clean;
  const grouped = new Map<number, MarketBar[]>();
  for (const b of clean) {
    const bucketTime = Math.floor(b.time / safeBucket) * safeBucket;
    const arr = grouped.get(bucketTime);
    if (arr) arr.push(b);
    else grouped.set(bucketTime, [b]);
  }
  return [...grouped.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([bucketTime, group]) => {
      let high = group[0]!.high;
      let low = group[0]!.low;
      let vol = 0;
      for (const g of group) {
        if (g.high > high) high = g.high;
        if (g.low < low) low = g.low;
        vol += g.volume;
      }
      return {
        time: bucketTime,
        open: group[0]!.open,
        high,
        low,
        close: group[group.length - 1]!.close,
        volume: Number.isFinite(vol) && vol > 0 ? vol : 0,
      };
    });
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
  const safeCap = Number.isFinite(maxBars) && maxBars >= 1 ? Math.floor(maxBars) : 0;
  return safeCap > 0 && sorted.length > safeCap ? sorted.slice(-safeCap) : sorted;
}

export interface BarContinuityGap {
  fromTime: number;
  toTime: number;
  missingBars: number;
  deltaMs: number;
}

export interface BarContinuityReport {
  totalBars: number;
  expectedIntervalMs: number;
  gapCount: number;
  totalMissingBars: number;
  maxGapBars: number;
  continuityRatio: number;
  gaps: BarContinuityGap[];
}

/**
 * Pure non-mutating Multi-TF bar continuity & gap-detection audit helper
 * (exact parity with Mobile `MarketBarNormalizer.detectBarGaps`).
 */
export function detectMarketBarGaps(
  bars: MarketBar[],
  timeframe: Timeframe,
  maxGapMultiplier = 1.5,
  maxGapsReturned = 20,
): BarContinuityReport {
  const clean = sanitizeMarketBars(bars);
  const expectedIntervalMs = timeframeToMs(timeframe);
  if (clean.length <= 1 || !Number.isFinite(expectedIntervalMs) || expectedIntervalMs <= 0) {
    return {
      totalBars: clean.length,
      expectedIntervalMs: Number.isFinite(expectedIntervalMs) ? Math.max(0, expectedIntervalMs) : 0,
      gapCount: 0,
      totalMissingBars: 0,
      maxGapBars: 0,
      continuityRatio: 1,
      gaps: [],
    };
  }
  const safeMult = Number.isFinite(maxGapMultiplier) ? Math.max(1.01, maxGapMultiplier) : 1.5;
  const safeMaxGaps = Number.isFinite(maxGapsReturned) ? Math.max(0, Math.floor(maxGapsReturned)) : 20;
  const threshold = expectedIntervalMs * safeMult;
  let gapCount = 0;
  let totalMissingBars = 0;
  let maxGapBars = 0;
  const gaps: BarContinuityGap[] = [];
  for (let i = 1; i < clean.length; i++) {
    const prev = clean[i - 1]!;
    const curr = clean[i]!;
    const deltaMs = curr.time - prev.time;
    if (deltaMs > threshold) {
      const rawMiss = Math.round(deltaMs / expectedIntervalMs) - 1;
      const missingBars = Number.isFinite(rawMiss) ? Math.max(1, rawMiss) : 1;
      gapCount++;
      totalMissingBars += missingBars;
      if (missingBars > maxGapBars) maxGapBars = missingBars;
      if (gaps.length < safeMaxGaps) {
        gaps.push({ fromTime: prev.time, toTime: curr.time, missingBars, deltaMs });
      }
    }
  }
  const denom = clean.length + totalMissingBars;
  const continuityRatio = denom > 0 ? Number((clean.length / denom).toFixed(4)) : 1;
  return {
    totalBars: clean.length,
    expectedIntervalMs,
    gapCount,
    totalMissingBars,
    maxGapBars,
    continuityRatio,
    gaps,
  };
}

/**
 * Non-mutating depth guard + Multi-TF continuity audit for live provider failover
 * (exact parity with Mobile `MarketBarNormalizer.auditBarSeries`).
 */
export function auditMarketBarSeries(
  bars: MarketBar[],
  timeframe: Timeframe,
  maxDepth = MAX_BARS_CACHE,
): { bars: MarketBar[]; report: BarContinuityReport } {
  const safeCap = Number.isFinite(maxDepth) && maxDepth >= 1 ? Math.min(MAX_BARS_CACHE, Math.floor(maxDepth)) : 1;
  const clean = sanitizeMarketBars(bars);
  const bounded = clean.length > safeCap ? clean.slice(-safeCap) : clean;
  const report = detectMarketBarGaps(bounded, timeframe);
  return { bars: bounded, report };
}

export function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): K | undefined {
  const safeCap = Number.isFinite(maxEntries) ? Math.max(0, Math.floor(maxEntries)) : 0;
  if (safeCap <= 0) return undefined;
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= safeCap) {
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
  const cleanSymbol = normalizeFeedSymbol(symbol);
  if (!cleanSymbol) return null;
  const safeLimit = Number.isFinite(limit) && limit >= 1 ? Math.min(1000, Math.floor(limit)) : 250;
  for (const host of BINANCE_REST_HOSTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `${host}/api/v3/klines?symbol=${encodeURIComponent(cleanSymbol)}&interval=${encodeURIComponent(timeframe)}&limit=${safeLimit}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) continue;
      const rows = (await res.json()) as BinanceKline[];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const parsed = sanitizeMarketBars(
        rows
          .filter((row) => Array.isArray(row) && row.length >= 6)
          .map((row) => ({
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
      // Fall through to next Binance host
    } finally {
      clearTimeout(timeout);
    }
  }
  return null;
}

export function computeFeedChangePct(bars: MarketBar[], currentPrice: number): number {
  const ref = Array.isArray(bars) ? bars[0]?.open : undefined;
  if (
    typeof ref !== "number" ||
    !Number.isFinite(ref) ||
    ref <= 0 ||
    !Number.isFinite(currentPrice) ||
    currentPrice <= 0
  ) {
    return 0;
  }
  const pct = ((currentPrice - ref) / ref) * 100;
  if (!Number.isFinite(pct)) return 0;
  const rounded = Number(pct.toFixed(2));
  return Number.isFinite(rounded) ? (rounded === 0 ? 0 : rounded) : 0;
}

const FEED_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function feedCacheTtlMs(timeframe: Timeframe): number {
  const tf = String(timeframe ?? "").replace(FEED_HIDDEN_CHARS_RE, "").trim().toLowerCase();
  switch (tf) {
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

export function normalizeFeedSymbol(raw: string): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw
    .replace(FEED_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/^:+/, "");
  if (!trimmed) return "";
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx).trim();
    const body = trimmed.slice(colonIdx + 1).replace(/[/]/g, "").trim();
    if (!body) return "";
    return prefix ? `${prefix}:${body}` : body;
  }
  return trimmed.replace(/[/]/g, "");
}

export function feedCacheKey(symbol: string, timeframe: Timeframe): string {
  const norm = normalizeFeedSymbol(symbol);
  if (!norm) return "";
  const tf = String(timeframe ?? "").replace(FEED_HIDDEN_CHARS_RE, "").trim().toLowerCase();
  return tf ? `${norm}:${tf}` : norm;
}

export function applyTradingViewQuotePulse(params: {
  bars: MarketBar[];
  quote: TradingViewQuote;
  symbol: string;
  timeframe: Timeframe;
  source: string;
  now: number;
}): { tick: PriceTick; closedBar?: MarketBar } {
  const { bars, quote, symbol, timeframe, source } = params;
  const now = Number.isFinite(params.now) && params.now > 0 ? params.now : Date.now();
  const tfMs = timeframeToMs(timeframe);
  const bucket = Math.floor(now / tfMs) * tfMs;
  const prevLast = bars[bars.length - 1];
  const prevClose =
    prevLast && typeof prevLast.close === "number" && Number.isFinite(prevLast.close) && prevLast.close > 0
      ? prevLast.close
      : NaN;
  const safeClose =
    quote && typeof quote.close === "number" && Number.isFinite(quote.close) && quote.close > 0
      ? quote.close
      : Number.isFinite(prevClose)
        ? prevClose
        : 0;
  let closedBar: MarketBar | undefined;

  if (!prevLast || typeof prevLast !== "object" || !Number.isFinite(prevLast.time) || !Number.isFinite(prevClose)) {
    const fresh: MarketBar = {
      time: bucket,
      open: safeClose,
      high: safeClose,
      low: safeClose,
      close: safeClose,
      volume: 0,
    };
    if (safeClose > 0) bars.push(fresh);
  } else if (bucket > prevLast.time && now - prevLast.time < tfMs * 6) {
    closedBar = prevLast;
    const fresh: MarketBar = {
      time: bucket,
      open: prevClose,
      high: Math.max(prevClose, safeClose),
      low: Math.min(prevClose, safeClose),
      close: safeClose,
      volume: 0,
    };
    bars.push(fresh);
    if (bars.length > MAX_BARS_CACHE) bars.shift();
  } else {
    const prevHigh =
      typeof prevLast.high === "number" && Number.isFinite(prevLast.high) && prevLast.high > 0
        ? prevLast.high
        : safeClose;
    const prevLow =
      typeof prevLast.low === "number" && Number.isFinite(prevLast.low) && prevLast.low > 0
        ? prevLast.low
        : safeClose;
    bars[bars.length - 1] = {
      ...prevLast,
      high: Math.max(prevHigh, safeClose),
      low: Math.min(prevLow, safeClose),
      close: safeClose,
    };
  }

  const activeBar =
    bars[bars.length - 1] ?? {
      time: bucket,
      open: safeClose,
      high: safeClose,
      low: safeClose,
      close: safeClose,
      volume: 0,
    };
  const tick: PriceTick = {
    symbol,
    timeframe,
    price: safeClose,
    time: now,
    change24hPct:
      quote && typeof quote.changePct === "number" && Number.isFinite(quote.changePct)
        ? quote.changePct
        : computeFeedChangePct(bars, safeClose),
    bar: activeBar,
    source,
  };
  return { tick, ...(closedBar ? { closedBar } : {}) };
}

export function mergeIncomingBinanceBars(bars: MarketBar[], latest: MarketBar[]): MarketBar | undefined {
  if (!Array.isArray(bars) || !Array.isArray(latest) || latest.length === 0) return undefined;
  let closedBar: MarketBar | undefined;
  const cleanLatest = sanitizeMarketBars(latest);
  for (const incoming of cleanLatest) {
    const prevLast = bars[bars.length - 1];
    if (!prevLast || typeof prevLast !== "object" || !Number.isFinite(prevLast.time)) {
      bars.push(incoming);
    } else if (incoming.time === prevLast.time) {
      bars[bars.length - 1] = incoming;
    } else if (incoming.time > prevLast.time) {
      closedBar = prevLast;
      bars.push(incoming);
      while (bars.length > MAX_BARS_CACHE) bars.shift();
    }
  }
  return closedBar;
}
