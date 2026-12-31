/**
 * TradingView types, presets, symbol normalization, and scanner row parser
 * extracted from `tradingview.ts` (Wave 92, Cycle 523 modular headroom refactor).
 */
import type { Timeframe } from "@luxalgo-ai/shared";

export type TradingViewMarket = "america" | "thailand" | "crypto" | "forex" | "cfd" | "global";

export type TradingViewRating = "STRONG_BUY" | "BUY" | "NEUTRAL" | "SELL" | "STRONG_SELL";

export interface TradingViewQuote {
  symbol: string;
  ticker: string;
  exchange: string;
  description: string;
  market: TradingViewMarket;
  close: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  changePct: number | null;
  rsi: number | null;
  macd: number | null;
  macdSignal: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  adx: number | null;
  atr: number | null;
  recommendAll: number | null;
  recommendMa: number | null;
  recommendOsc: number | null;
  rating: TradingViewRating;
  maRating: TradingViewRating;
  oscRating: TradingViewRating;
  fetchedAt: string;
}

export const TV_SCAN_COLUMNS = [
  "name",
  "description",
  "exchange",
  "close",
  "open",
  "high",
  "low",
  "volume",
  "change",
  "RSI",
  "MACD.macd",
  "MACD.signal",
  "EMA20",
  "EMA50",
  "EMA200",
  "ADX",
  "ATR",
  "Recommend.All",
  "Recommend.MA",
  "Recommend.Other",
] as const;

export const TV_KNOWN_SHORTHANDS: Record<string, string> = {
  BTCUSDT: "BINANCE:BTCUSDT",
  ETHUSDT: "BINANCE:ETHUSDT",
  SOLUSDT: "BINANCE:SOLUSDT",
  BNBUSDT: "BINANCE:BNBUSDT",
  NVDA: "NASDAQ:NVDA",
  AAPL: "NASDAQ:AAPL",
  TSLA: "NASDAQ:TSLA",
  MSFT: "NASDAQ:MSFT",
  AMZN: "NASDAQ:AMZN",
  META: "NASDAQ:META",
  GOOGL: "NASDAQ:GOOGL",
  QQQ: "NASDAQ:QQQ",
  SPY: "AMEX:SPY",
  XAUUSD: "OANDA:XAUUSD",
  GOLD: "OANDA:XAUUSD",
  USOIL: "TVC:USOIL",
  SPX: "SP:SPX",
  EURUSD: "FX:EURUSD",
  USDJPY: "FX:USDJPY",
  GBPUSD: "FX:GBPUSD",
  USDTHB: "FX:USDTHB",
  PTT: "SET:PTT",
  DELTA: "SET:DELTA",
  AOT: "SET:AOT",
  KBANK: "SET:KBANK",
  SCB: "SET:SCB",
  ADVANC: "SET:ADVANC",
  BDMS: "SET:BDMS",
  CPALL: "SET:CPALL",
};

export const TV_SCREENER_PRESETS: Record<Exclude<TradingViewMarket, "global">, string[]> = {
  america: [
    "NASDAQ:NVDA",
    "NASDAQ:AAPL",
    "NASDAQ:MSFT",
    "NASDAQ:TSLA",
    "NASDAQ:AMZN",
    "NASDAQ:META",
    "NASDAQ:GOOGL",
    "AMEX:SPY",
    "NASDAQ:QQQ",
    "NASDAQ:AMD",
    "NYSE:PLTR",
    "NASDAQ:COIN",
  ],
  thailand: [
    "SET:PTT",
    "SET:DELTA",
    "SET:AOT",
    "SET:KBANK",
    "SET:SCB",
    "SET:ADVANC",
    "SET:BDMS",
    "SET:CPALL",
    "SET:PTTEP",
    "SET:GULF",
    "SET:BBL",
    "SET:TRUE",
  ],
  crypto: [
    "BINANCE:BTCUSDT",
    "BINANCE:ETHUSDT",
    "BINANCE:SOLUSDT",
    "BINANCE:BNBUSDT",
    "BINANCE:XRPUSDT",
    "BINANCE:DOGEUSDT",
    "BINANCE:ADAUSDT",
    "BINANCE:AVAXUSDT",
    "BINANCE:LINKUSDT",
    "BINANCE:SUIUSDT",
  ],
  forex: [
    "FX:EURUSD",
    "FX:USDJPY",
    "FX:GBPUSD",
    "FX:USDTHB",
    "FX:AUDUSD",
    "FX:USDCHF",
    "FX:USDCAD",
    "FX:EURJPY",
  ],
  cfd: [
    "OANDA:XAUUSD",
    "OANDA:XAGUSD",
    "TVC:USOIL",
    "SP:SPX",
    "TVC:NDX",
    "TVC:DJI",
    "TVC:DXY",
    "TVC:VIX",
  ],
};

const TV_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function resolveKnownTradingViewShorthand(raw: string): string | null {
  const upper = (typeof raw === "string" ? raw : "").replace(TV_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  return TV_KNOWN_SHORTHANDS[upper] ?? null;
}

export function inferTradingViewSymbol(raw: string): string {
  const upper = (typeof raw === "string" ? raw : "").replace(TV_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  if (!upper) return "";
  if (upper.includes(":")) return upper;
  if (TV_KNOWN_SHORTHANDS[upper]) return TV_KNOWN_SHORTHANDS[upper]!;
  if (upper.endsWith("USDT") || upper.endsWith("USDC")) return `BINANCE:${upper}`;
  return `NASDAQ:${upper}`;
}

export function inferTradingViewMarket(tvSymbol: string): TradingViewMarket {
  const upper = (typeof tvSymbol === "string" ? tvSymbol : "").replace(TV_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  const exchange = upper.includes(":") ? upper.split(":")[0]! : "";
  if (exchange === "SET" || exchange === "MAI") return "thailand";
  if (["BINANCE", "BYBIT", "COINBASE", "OKX", "KRAKEN", "BITSTAMP", "KUCOIN", "CRYPTO"].includes(exchange)) {
    return "crypto";
  }
  if (exchange === "FX" || exchange === "FX_IDC" || exchange === "SAXO") return "forex";
  if (["OANDA", "TVC", "SP", "DJ", "COMEX", "NYMEX", "FOREXCOM", "CAPITALCOM"].includes(exchange)) {
    return "cfd";
  }
  if (["NASDAQ", "NYSE", "AMEX", "ARCA", "CBOE", "BATS"].includes(exchange)) return "america";
  return "global";
}

export function scoreToRating(score: number | null): TradingViewRating {
  if (score === null || !Number.isFinite(score)) return "NEUTRAL";
  if (score >= 0.5) return "STRONG_BUY";
  if (score >= 0.1) return "BUY";
  if (score <= -0.5) return "STRONG_SELL";
  if (score <= -0.1) return "SELL";
  return "NEUTRAL";
}

function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function toTvResolution(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1";
    case "5m":
      return "5";
    case "15m":
      return "15";
    case "1h":
      return "60";
    case "4h":
      return "240";
    case "1d":
      return "1D";
  }
}

export function packTvMessage(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  return `~m~${json.length}~m~${json}`;
}

export function parseTvScannerRow(row: { s?: string; d?: unknown[] }, market: TradingViewMarket): TradingViewQuote | null {
  if (!row || typeof row.s !== "string" || !Array.isArray(row.d)) return null;
  const d = row.d;
  const close = asNum(d[3]);
  if (close === null || close <= 0) return null;
  const recommendAll = asNum(d[17]);
  const recommendMa = asNum(d[18]);
  const recommendOsc = asNum(d[19]);
  const symbol = row.s.replace(TV_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  if (!symbol) return null;
  const [exFromSym, tkFromSym] = symbol.includes(":") ? symbol.split(":") : ["", symbol];
  const cleanStr = (v: unknown) => (typeof v === "string" ? v.replace(TV_HIDDEN_CHARS_RE, "").trim() : "");
  const d0 = cleanStr(d[0]);
  const d1 = cleanStr(d[1]);
  const d2 = cleanStr(d[2]);

  return {
    symbol,
    ticker: d0 || (tkFromSym ?? symbol),
    description: d1 || symbol,
    exchange: d2 || (exFromSym ?? ""),
    market,
    close,
    open: asNum(d[4]),
    high: asNum(d[5]),
    low: asNum(d[6]),
    volume: asNum(d[7]),
    changePct: asNum(d[8]) !== null ? Number((asNum(d[8]) as number).toFixed(2)) : null,
    rsi: asNum(d[9]) !== null ? Number((asNum(d[9]) as number).toFixed(2)) : null,
    macd: asNum(d[10]) !== null ? Number((asNum(d[10]) as number).toFixed(4)) : null,
    macdSignal: asNum(d[11]) !== null ? Number((asNum(d[11]) as number).toFixed(4)) : null,
    ema20: asNum(d[12]) !== null ? Number((asNum(d[12]) as number).toFixed(2)) : null,
    ema50: asNum(d[13]) !== null ? Number((asNum(d[13]) as number).toFixed(2)) : null,
    ema200: asNum(d[14]) !== null ? Number((asNum(d[14]) as number).toFixed(2)) : null,
    adx: asNum(d[15]) !== null ? Number((asNum(d[15]) as number).toFixed(2)) : null,
    atr: asNum(d[16]) !== null ? Number((asNum(d[16]) as number).toFixed(4)) : null,
    recommendAll: recommendAll !== null ? Number(recommendAll.toFixed(3)) : null,
    recommendMa: recommendMa !== null ? Number(recommendMa.toFixed(3)) : null,
    recommendOsc: recommendOsc !== null ? Number(recommendOsc.toFixed(3)) : null,
    rating: scoreToRating(recommendAll),
    maRating: scoreToRating(recommendMa),
    oscRating: scoreToRating(recommendOsc),
    fetchedAt: new Date().toISOString(),
  };
}
