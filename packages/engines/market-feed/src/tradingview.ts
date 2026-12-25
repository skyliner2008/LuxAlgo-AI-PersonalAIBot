import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import type { MarketBar, Timeframe } from "@luxalgo-ai/shared";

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

const TV_WS_URL = "wss://data.tradingview.com/socket.io/websocket";
const TV_SCANNER_BASE = "https://scanner.tradingview.com";

const SCAN_COLUMNS = [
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

const KNOWN_SHORTHANDS: Record<string, string> = {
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

export function resolveKnownTradingViewShorthand(raw: string): string | null {
  const upper = raw.trim().toUpperCase();
  return KNOWN_SHORTHANDS[upper] ?? null;
}

export function inferTradingViewSymbol(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper.includes(":")) return upper;
  if (KNOWN_SHORTHANDS[upper]) return KNOWN_SHORTHANDS[upper]!;
  if (upper.endsWith("USDT") || upper.endsWith("USDC")) return `BINANCE:${upper}`;
  return `NASDAQ:${upper}`;
}

export function inferTradingViewMarket(tvSymbol: string): TradingViewMarket {
  const upper = tvSymbol.toUpperCase();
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

function toTvResolution(tf: Timeframe): string {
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

function packTvMessage(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  return `~m~${json.length}~m~${json}`;
}

function parseScannerRow(row: { s?: string; d?: unknown[] }, market: TradingViewMarket): TradingViewQuote | null {
  if (!row.s || !Array.isArray(row.d)) return null;
  const d = row.d;
  const close = asNum(d[3]);
  if (close === null) return null;
  const recommendAll = asNum(d[17]);
  const recommendMa = asNum(d[18]);
  const recommendOsc = asNum(d[19]);
  const symbol = row.s.toUpperCase();
  const [exFromSym, tkFromSym] = symbol.includes(":") ? symbol.split(":") : ["", symbol];

  return {
    symbol,
    ticker: typeof d[0] === "string" && d[0] ? d[0] : (tkFromSym ?? symbol),
    description: typeof d[1] === "string" && d[1] ? d[1] : symbol,
    exchange: typeof d[2] === "string" && d[2] ? d[2] : (exFromSym ?? ""),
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

/**
 * Fetch real historical OHLCV candlesticks directly from TradingView's public
 * guest chart WebSocket protocol (`wss://data.tradingview.com/socket.io/websocket`).
 */
export async function fetchTradingViewBars(
  rawSymbol: string,
  timeframe: Timeframe,
  count = 250,
  timeoutMs = 7000,
): Promise<MarketBar[] | null> {
  const tvSymbol = inferTradingViewSymbol(rawSymbol);
  const resolution = toTvResolution(timeframe);
  const clamped = Math.min(500, Math.max(20, count));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: MarketBar[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // ignore close error
      }
      resolve(result);
    };

    const ws = new WebSocket(TV_WS_URL, {
      headers: {
        Origin: "https://www.tradingview.com",
        "User-Agent": "Mozilla/5.0 LuxAlgo-AI/1.0",
      },
    });

    const timer = setTimeout(() => finish(null), timeoutMs);
    const chartSession = `cs_${randomBytes(6).toString("hex")}`;

    ws.on("open", () => {
      try {
        ws.send(packTvMessage({ m: "set_auth_token", p: ["unauthorized_user_token"] }));
        ws.send(packTvMessage({ m: "chart_create_session", p: [chartSession, ""] }));
        ws.send(
          packTvMessage({
            m: "resolve_symbol",
            p: [
              chartSession,
              "sds_sym_1",
              `=${JSON.stringify({ symbol: tvSymbol, adjustment: "splits", session: "regular" })}`,
            ],
          }),
        );
        ws.send(packTvMessage({ m: "create_series", p: [chartSession, "sds_1", "s1", "sds_sym_1", resolution, clamped, ""] }));
      } catch {
        finish(null);
      }
    });

    ws.on("message", (buf) => {
      const raw = buf.toString();
      const parts = raw.split(/~m~\d+~m~/).filter(Boolean);
      for (const part of parts) {
        if (part.startsWith("~h~")) {
          try {
            ws.send(`~m~${part.length}~m~${part}`);
          } catch {
            // ignore
          }
          continue;
        }
        if (!part.startsWith("{")) continue;
        try {
          const msg = JSON.parse(part) as { m?: string; p?: unknown[] };
          if (msg.m === "symbol_error" || msg.m === "series_error") {
            finish(null);
            return;
          }
          if (msg.m === "timescale_update") {
            const payload = msg.p?.[1] as { sds_1?: { s?: Array<{ v?: number[] }> } } | undefined;
            const series = payload?.sds_1?.s;
            if (Array.isArray(series) && series.length > 0) {
              const bars: MarketBar[] = [];
              for (const item of series) {
                const v = item.v;
                if (!Array.isArray(v) || v.length < 5) continue;
                const tsSec = Number(v[0]);
                const open = Number(v[1]);
                const high = Number(v[2]);
                const low = Number(v[3]);
                const close = Number(v[4]);
                const volume = Number(v[5] ?? 0);
                if (
                  !Number.isFinite(tsSec) ||
                  !Number.isFinite(open) ||
                  !Number.isFinite(high) ||
                  !Number.isFinite(low) ||
                  !Number.isFinite(close) ||
                  open <= 0 ||
                  high <= 0 ||
                  low <= 0 ||
                  close <= 0 ||
                  high < low
                ) {
                  continue;
                }
                bars.push({
                  time: Math.round(tsSec * 1000),
                  open,
                  high: Math.max(high, open, close),
                  low: Math.min(low, open, close),
                  close,
                  volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
                });
              }
              const byTime = new Map<number, MarketBar>();
              for (const b of bars) byTime.set(b.time, b);
              const clean = [...byTime.values()].sort((a, b) => a.time - b.time);
              finish(clean.length > 0 ? clean : null);
              return;
            }
          }
        } catch {
          // ignore non-JSON frames
        }
      }
    });

    ws.on("error", () => finish(null));
    ws.on("close", () => finish(null));
  });
}

/**
 * Fetch live quotes & technical indicators (RSI, MACD, EMA20/50/200, ADX, ATR,
 * Recommend.All/MA/Oscillators) from TradingView's public Scanner API.
 */
export async function fetchTradingViewQuotes(
  rawSymbols: string[],
  marketOverride?: TradingViewMarket,
): Promise<TradingViewQuote[]> {
  if (rawSymbols.length === 0) return [];

  // Group tickers by inferred market so cross-market batches work in parallel
  const byMarket = new Map<TradingViewMarket, string[]>();
  for (const raw of rawSymbols) {
    const tvSym = inferTradingViewSymbol(raw);
    const mkt = marketOverride ?? inferTradingViewMarket(tvSym);
    const list = byMarket.get(mkt) ?? [];
    if (!list.includes(tvSym)) list.push(tvSym);
    byMarket.set(mkt, list);
  }

  const results: TradingViewQuote[] = [];
  await Promise.all(
    [...byMarket.entries()].map(async ([market, tickers]) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${TV_SCANNER_BASE}/${market}/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbols: { tickers, query: { types: [] } },
            columns: [...SCAN_COLUMNS],
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        for (const row of json.data ?? []) {
          const parsed = parseScannerRow(row, market);
          if (parsed) results.push(parsed);
        }
      } catch {
        clearTimeout(timeout);
      }
    }),
  );

  // Fallback to `global` for any symbol missed in its inferred market
  const foundSet = new Set(results.map((r) => r.symbol));
  const missing = rawSymbols.map(inferTradingViewSymbol).filter((s) => !foundSet.has(s));
  if (missing.length > 0 && marketOverride !== "global") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${TV_SCANNER_BASE}/global/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbols: { tickers: missing, query: { types: [] } },
          columns: [...SCAN_COLUMNS],
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        for (const row of json.data ?? []) {
          const parsed = parseScannerRow(row, "global");
          if (parsed) results.push(parsed);
        }
      }
    } catch {
      clearTimeout(timeout);
    }
  }

  return results;
}

const SCREENER_PRESETS: Record<Exclude<TradingViewMarket, "global">, string[]> = {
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

export async function fetchTradingViewScreener(
  market: Exclude<TradingViewMarket, "global"> = "america",
): Promise<TradingViewQuote[]> {
  const tickers = SCREENER_PRESETS[market] ?? SCREENER_PRESETS.america;
  const rows = await fetchTradingViewQuotes(tickers, market);
  // Keep curated order
  const order = new Map(tickers.map((t, i) => [t, i]));
  return rows.sort((a, b) => (order.get(a.symbol) ?? 999) - (order.get(b.symbol) ?? 999));
}

/**
 * Search live TradingView symbols across US, Thailand SET, Crypto, Forex, CFD, or Global.
 */
export async function searchTradingViewSymbols(
  query: string,
  market: TradingViewMarket | "all" = "all",
  limit = 15,
): Promise<TradingViewQuote[]> {
  const q = query.trim();
  if (!q) {
    return fetchTradingViewScreener(market === "all" || market === "global" ? "america" : market);
  }

  const results: TradingViewQuote[] = [];
  const seen = new Set<string>();
  const addUnique = (items: TradingViewQuote[]) => {
    for (const item of items) {
      if (!seen.has(item.symbol)) {
        seen.add(item.symbol);
        results.push(item);
      }
    }
  };

  // 1. Exact EXCHANGE:SYMBOL or well-known ticker lookup first so exact matches always rank #1
  const upper = q.toUpperCase();
  const exactCandidates: string[] = [];
  if (upper.includes(":")) {
    exactCandidates.push(upper);
  } else {
    if (KNOWN_SHORTHANDS[upper]) exactCandidates.push(KNOWN_SHORTHANDS[upper]!);
    if (market === "thailand") exactCandidates.push(`SET:${upper}`);
    else if (market === "crypto") exactCandidates.push(`BINANCE:${upper.endsWith("USDT") ? upper : `${upper}USDT`}`);
    else if (market === "forex") exactCandidates.push(`FX:${upper}`);
    else if (market === "cfd") exactCandidates.push(`OANDA:${upper}`, `TVC:${upper}`);
    else if (market === "america") exactCandidates.push(`NASDAQ:${upper}`, `NYSE:${upper}`, `AMEX:${upper}`);
    else exactCandidates.push(`NASDAQ:${upper}`, `NYSE:${upper}`, `SET:${upper}`, `BINANCE:${upper}`, `OANDA:${upper}`, `FX:${upper}`);
  }
  if (exactCandidates.length > 0) {
    addUnique(await fetchTradingViewQuotes(exactCandidates));
  }

  // 2. Live TradingView Scanner keyword search sorted by volume descending
  const scanMarkets: TradingViewMarket[] =
    market === "all" ? ["america", "thailand", "crypto", "cfd", "forex"] : [market];

  await Promise.all(
    scanMarkets.map(async (mkt) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${TV_SCANNER_BASE}/${mkt}/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filter: [{ left: "name,description", operation: "match", right: q }],
            columns: [...SCAN_COLUMNS],
            sort: { sortBy: "volume", sortOrder: "desc" },
            range: [0, Math.min(limit, 10)],
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        const parsed = (json.data ?? [])
          .map((row) => parseScannerRow(row, mkt))
          .filter((x): x is TradingViewQuote => x !== null);
        addUnique(parsed);
      } catch {
        clearTimeout(timeout);
      }
    }),
  );

  return results.slice(0, limit);
}
