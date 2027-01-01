import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import type { MarketBar, Timeframe } from "@luxalgo-ai/shared";
import {
  TV_KNOWN_SHORTHANDS,
  TV_SCAN_COLUMNS,
  TV_SCREENER_PRESETS,
  inferTradingViewMarket,
  inferTradingViewSymbol,
  packTvMessage,
  parseTvScannerRow,
  toTvResolution,
  type TradingViewMarket,
  type TradingViewQuote,
} from "./tradingview-types.js";

export {
  resolveKnownTradingViewShorthand,
  inferTradingViewSymbol,
  inferTradingViewMarket,
  scoreToRating,
  type TradingViewMarket,
  type TradingViewRating,
  type TradingViewQuote,
} from "./tradingview-types.js";

const TV_WS_URL = "wss://data.tradingview.com/socket.io/websocket";
const TV_SCANNER_BASE = "https://scanner.tradingview.com";
const TV_FRAME_SPLIT_RE = /~m~\d+~m~/;
const TV_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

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
  if (!tvSymbol) return null;
  const resolution = toTvResolution(timeframe);
  const clamped = Number.isFinite(count) ? Math.min(500, Math.max(20, Math.floor(count))) : 250;
  const safeTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(30_000, Math.floor(timeoutMs)) : 7000;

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

    const timer = setTimeout(() => finish(null), safeTimeoutMs);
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
      const parts = raw.split(TV_FRAME_SPLIT_RE).filter(Boolean);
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
                const v = item?.v;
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
  if (!Array.isArray(rawSymbols) || rawSymbols.length === 0) return [];

  // Group tickers by inferred market so cross-market batches work in parallel
  const byMarket = new Map<TradingViewMarket, string[]>();
  for (const raw of rawSymbols) {
    const tvSym = inferTradingViewSymbol(raw);
    if (!tvSym) continue;
    const mkt = marketOverride ?? inferTradingViewMarket(tvSym);
    const list = byMarket.get(mkt) ?? [];
    if (!list.includes(tvSym)) list.push(tvSym);
    byMarket.set(mkt, list);
  }
  if (byMarket.size === 0) return [];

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
            columns: [...TV_SCAN_COLUMNS],
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        if (Array.isArray(json?.data)) {
          for (const row of json.data) {
            const parsed = parseTvScannerRow(row, market);
            if (parsed) results.push(parsed);
          }
        }
      } catch {
        clearTimeout(timeout);
      }
    }),
  );

  // Fallback to `global` for any symbol missed in its inferred market
  const foundSet = new Set(results.map((r) => r.symbol));
  const missing = [...new Set(rawSymbols.map(inferTradingViewSymbol).filter((s) => s && !foundSet.has(s)))];
  if (missing.length > 0 && marketOverride !== "global") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${TV_SCANNER_BASE}/global/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbols: { tickers: missing, query: { types: [] } },
          columns: [...TV_SCAN_COLUMNS],
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        if (Array.isArray(json?.data)) {
          for (const row of json.data) {
            const parsed = parseTvScannerRow(row, "global");
            if (parsed) results.push(parsed);
          }
        }
      }
    } catch {
      clearTimeout(timeout);
    }
  }

  return results;
}

export async function fetchTradingViewScreener(
  market: Exclude<TradingViewMarket, "global"> = "america",
): Promise<TradingViewQuote[]> {
  const tickers = TV_SCREENER_PRESETS[market] ?? TV_SCREENER_PRESETS.america;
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
  const safeLimit = Number.isFinite(limit) && limit >= 1 ? Math.min(50, Math.floor(limit)) : 15;
  const q = (typeof query === "string" ? query : "")
    .replace(TV_HIDDEN_CHARS_RE, "")
    .trim();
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
    if (TV_KNOWN_SHORTHANDS[upper]) exactCandidates.push(TV_KNOWN_SHORTHANDS[upper]!);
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
            columns: [...TV_SCAN_COLUMNS],
            sort: { sortBy: "volume", sortOrder: "desc" },
            range: [0, Math.min(safeLimit, 10)],
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) return;
        const json = (await res.json()) as { data?: Array<{ s?: string; d?: unknown[] }> };
        const parsed = (Array.isArray(json?.data) ? json.data : [])
          .map((row) => parseTvScannerRow(row, mkt))
          .filter((x): x is TradingViewQuote => x !== null);
        addUnique(parsed);
      } catch {
        clearTimeout(timeout);
      }
    }),
  );

  return results.slice(0, safeLimit);
}
