import type { FeedMode, MarketBar, SymbolSpec, Timeframe } from "@luxalgo-ai/shared";
import { timeframeToMs } from "@luxalgo-ai/shared";

export const SYMBOL_CATALOG: readonly SymbolSpec[] = [
  // Live Crypto (Keyless Binance public market data)
  { symbol: "BTCUSDT", name: "Bitcoin / Tether", assetClass: "crypto", feedMode: "crypto-live", basePrice: 92400, tickSize: 0.01, exchange: "BINANCE" },
  { symbol: "ETHUSDT", name: "Ethereum / Tether", assetClass: "crypto", feedMode: "crypto-live", basePrice: 3420, tickSize: 0.01, exchange: "BINANCE" },
  { symbol: "SOLUSDT", name: "Solana / Tether", assetClass: "crypto", feedMode: "crypto-live", basePrice: 188.5, tickSize: 0.01, exchange: "BINANCE" },
  { symbol: "BNBUSDT", name: "BNB / Tether", assetClass: "crypto", feedMode: "crypto-live", basePrice: 645, tickSize: 0.01, exchange: "BINANCE" },
  // TradingView Live Multi-Asset Feed (US Stocks, Thai SET, Gold, Forex, Crypto — keyless!)
  { symbol: "NASDAQ:NVDA", name: "NVIDIA Corp. (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 141.2, tickSize: 0.01, exchange: "NASDAQ" },
  { symbol: "AMEX:SPY", name: "S&P 500 ETF (TV)", assetClass: "etf", feedMode: "tradingview", basePrice: 600, tickSize: 0.01, exchange: "AMEX" },
  { symbol: "NASDAQ:AAPL", name: "Apple Inc. (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 235, tickSize: 0.01, exchange: "NASDAQ" },
  { symbol: "NASDAQ:TSLA", name: "Tesla Inc. (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 360, tickSize: 0.01, exchange: "NASDAQ" },
  { symbol: "OANDA:XAUUSD", name: "Gold / USD (TV)", assetClass: "commodity", feedMode: "tradingview", basePrice: 3648, tickSize: 0.01, exchange: "OANDA" },
  { symbol: "FX:EURUSD", name: "EUR / USD (TV)", assetClass: "forex", feedMode: "tradingview", basePrice: 1.07, tickSize: 0.0001, exchange: "FX" },
  { symbol: "FX:USDTHB", name: "USD / THB (TV)", assetClass: "forex", feedMode: "tradingview", basePrice: 34.2, tickSize: 0.001, exchange: "FX" },
  { symbol: "BINANCE:BTCUSDT", name: "Bitcoin / USDT (TV)", assetClass: "crypto", feedMode: "tradingview", basePrice: 92400, tickSize: 0.01, exchange: "BINANCE" },
  { symbol: "SET:PTT", name: "PTT PCL — หุ้นไทย (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 38, tickSize: 0.25, exchange: "SET" },
  { symbol: "SET:DELTA", name: "Delta Thailand — หุ้นไทย (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 180, tickSize: 0.5, exchange: "SET" },
  { symbol: "SET:AOT", name: "Airports of Thailand (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 60, tickSize: 0.25, exchange: "SET" },
  { symbol: "SET:KBANK", name: "Kasikornbank — หุ้นไทย (TV)", assetClass: "equity", feedMode: "tradingview", basePrice: 155, tickSize: 0.5, exchange: "SET" },
  // Synthetic US Equities & ETFs (100% offline deterministic + live simulated ticks)
  { symbol: "NVDA", name: "NVIDIA Corp. (Sim)", assetClass: "equity", feedMode: "synthetic-us", basePrice: 138.4, tickSize: 0.01, exchange: "SYNTH-NASDAQ" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF (Sim)", assetClass: "etf", feedMode: "synthetic-us", basePrice: 598.2, tickSize: 0.01, exchange: "SYNTH-ARCA" },
  { symbol: "AAPL", name: "Apple Inc. (Sim)", assetClass: "equity", feedMode: "synthetic-us", basePrice: 234.6, tickSize: 0.01, exchange: "SYNTH-NASDAQ" },
  { symbol: "TSLA", name: "Tesla Inc. (Sim)", assetClass: "equity", feedMode: "synthetic-us", basePrice: 362.1, tickSize: 0.01, exchange: "SYNTH-NASDAQ" },
  { symbol: "QQQ", name: "Invesco QQQ Trust (Sim)", assetClass: "etf", feedMode: "synthetic-us", basePrice: 518.9, tickSize: 0.01, exchange: "SYNTH-NASDAQ" },
] as const;

const SYNTH_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

export function findSymbolSpec(symbol: string): SymbolSpec {
  const upper = (typeof symbol === "string" ? symbol : "").replace(SYNTH_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  const found = SYMBOL_CATALOG.find((s) => s.symbol === upper);
  if (found) return found;
  if (upper.includes(":")) {
    const [exchange, ticker] = upper.split(":");
    const isForex = exchange === "FX" || exchange === "FX_IDC";
    const isCrypto = ["BINANCE", "BYBIT", "COINBASE", "OKX", "KRAKEN"].includes(exchange ?? "");
    const isCommodity = ["OANDA", "TVC", "COMEX", "NYMEX"].includes(exchange ?? "");
    return {
      symbol: upper,
      name: `${ticker ?? upper} (${exchange} • TV)`,
      assetClass: isCrypto ? "crypto" : isForex ? "forex" : isCommodity ? "commodity" : "equity",
      feedMode: "tradingview",
      basePrice: isForex ? 1.05 : 100,
      tickSize: isForex ? 0.0001 : 0.01,
      exchange: exchange || "TRADINGVIEW",
    };
  }
  return {
    symbol: upper,
    name: `${upper} (Custom)`,
    assetClass: upper.endsWith("USDT") ? "crypto" : "equity",
    feedMode: upper.endsWith("USDT") ? "crypto-live" : "synthetic-us",
    basePrice: 100,
    tickSize: 0.01,
    exchange: "CUSTOM",
  };
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function roundToTick(value: number, tickSize: number): number {
  if (!Number.isFinite(value)) return 0;
  const safeTick = Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 0.01;
  const decimals = Math.min(12, Math.max(0, Math.round(-Math.log10(safeTick))));
  return Number((Math.round(value / safeTick) * safeTick).toFixed(decimals));
}

export function generateSyntheticBars(
  spec: SymbolSpec,
  timeframe: Timeframe,
  count: number,
  nowMs = Date.now(),
): MarketBar[] {
  const safeCount = Number.isFinite(count) && count >= 1 ? Math.min(2000, Math.floor(count)) : 0;
  if (safeCount <= 0) return [];
  const tfMs = timeframeToMs(timeframe);
  const safeNowMs = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const currentBucket = Math.floor(safeNowMs / tfMs) * tfMs;
  const startBucket = currentBucket - (safeCount - 1) * tfMs;
  const safeTickSize = Number.isFinite(spec.tickSize) && spec.tickSize > 0 ? spec.tickSize : 0.01;
  const safeSymbol = typeof spec.symbol === "string" ? spec.symbol : "";
  const rand = mulberry32(hashSeed(`${safeSymbol}:${timeframe}:luxalgo-ai-v1`));

  // Volatility scales with sqrt(timeframe in minutes), capped at 2.2%/bar so 1d synthetic equities stay realistic
  const tfMinutes = tfMs / 60_000;
  const volPerBar = Math.min(0.022, 0.0014 * Math.sqrt(tfMinutes));

  const bars: MarketBar[] = [];
  const safeBasePrice = Number.isFinite(spec.basePrice) && spec.basePrice > 0 ? spec.basePrice : 100;
  let price = safeBasePrice * (0.97 + rand() * 0.06);
  let regimeDrift = 0;

  for (let i = 0; i < safeCount; i++) {
    if (i % 24 === 0) {
      // Gentle trend regime oscillation so EMA/Donchian strategies generate crisp signals
      regimeDrift = (rand() - 0.49) * volPerBar * 0.9;
    }
    const open = roundToTick(price, safeTickSize);
    const z1 = (rand() + rand() + rand() - 1.5) * 1.15;
    const z2 = rand();
    const z3 = rand();

    const changePct = regimeDrift + z1 * volPerBar;
    const close = roundToTick(Math.max(safeTickSize * 10, open * (1 + changePct)), safeTickSize);
    const bodyHigh = Math.max(open, close);
    const bodyLow = Math.min(open, close);
    const upperWick = bodyHigh * (z2 * volPerBar * 0.75);
    const lowerWick = bodyLow * (z3 * volPerBar * 0.75);
    const high = roundToTick(bodyHigh + upperWick, safeTickSize);
    const low = roundToTick(Math.max(safeTickSize * 5, bodyLow - lowerWick), safeTickSize);

    const baseVol = spec.assetClass === "crypto" ? 45 : 85_000;
    const volume = Number((baseVol * (0.55 + rand() * 1.65) * Math.sqrt(tfMinutes)).toFixed(2));

    bars.push({
      time: startBucket + i * tfMs,
      open,
      high,
      low,
      close,
      volume,
    });
    price = close;
  }
  return bars;
}

export function stepSyntheticTick(spec: SymbolSpec, currentBar: MarketBar, tfMs: number, nowMs: number): {
  bar: MarketBar;
  closedBar?: MarketBar;
} {
  const safeTfMs = Number.isFinite(tfMs) && tfMs > 0 ? tfMs : 60_000;
  const safeNowMs = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const safeTickSize = Number.isFinite(spec.tickSize) && spec.tickSize > 0 ? spec.tickSize : 0.01;
  const bucket = Math.floor(safeNowMs / safeTfMs) * safeTfMs;
  const vol = 0.00055 * Math.sqrt(Math.max(1, safeTfMs / 60_000));
  const delta = (Math.random() - 0.497) * vol;
  const baseClose = Number.isFinite(currentBar.close) && currentBar.close > 0 ? currentBar.close : Math.max(safeTickSize * 10, spec.basePrice > 0 && Number.isFinite(spec.basePrice) ? spec.basePrice : 100);
  const baseHigh = Number.isFinite(currentBar.high) && currentBar.high > 0 ? currentBar.high : baseClose;
  const baseLow = Number.isFinite(currentBar.low) && currentBar.low > 0 ? currentBar.low : baseClose;
  const baseVol = Number.isFinite(currentBar.volume) && currentBar.volume >= 0 ? currentBar.volume : 0;

  if (!Number.isFinite(currentBar.time) || bucket > currentBar.time) {
    const nextOpen = baseClose;
    const nextClose = roundToTick(Math.max(safeTickSize * 10, nextOpen * (1 + delta)), safeTickSize);
    const nextBar: MarketBar = {
      time: bucket,
      open: nextOpen,
      high: Math.max(nextOpen, nextClose),
      low: Math.min(nextOpen, nextClose),
      close: nextClose,
      volume: Number(((spec.assetClass === "crypto" ? 5 : 4500) * (0.4 + Math.random())).toFixed(2)),
    };
    return { bar: nextBar, closedBar: currentBar };
  }

  const nextClose = roundToTick(Math.max(safeTickSize * 10, baseClose * (1 + delta)), safeTickSize);
  const updated: MarketBar = {
    ...currentBar,
    high: Math.max(baseHigh, nextClose),
    low: Math.min(baseLow, nextClose),
    close: nextClose,
    volume: Number((baseVol + (spec.assetClass === "crypto" ? 2.5 : 1800) * Math.random()).toFixed(2)),
  };
  return { bar: updated };
}

export function getDefaultSymbolForMode(mode: FeedMode): string {
  if (mode === "crypto-live") return "BTCUSDT";
  if (mode === "tradingview") return "NASDAQ:NVDA";
  return "NVDA";
}
