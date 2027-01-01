import type { ToolSpec } from "@luxalgo-ai/llm-router";
import type { Timeframe } from "@luxalgo-ai/shared";
import { computeMarketRegime, runTradeTimeMachine, scanBarsForSetups } from "@luxalgo-ai/engine-risk";
import {
  buildSectorRotationMap,
  fetchForexFactoryCalendar,
  fetchLiveCongressPtrs,
  fetchMultiSourceNews,
} from "@luxalgo-ai/engine-trackers";
import type { LuxAlgoKernel } from "./kernel.js";

/**
 * 6 Market Lab & Day-Trader Unified Tools (AI Quant + 4-Agent Orchestrator + /mcp).
 */
export function buildMarketLabTools(kernel: LuxAlgoKernel): ToolSpec[] {
  return [
    {
      name: "risk_run_time_machine",
      description:
        "Trade Time Machine: replay a trade plan (entry, stopLoss, takeProfit) 10,000 times using historical intraday bootstrap from the symbol's own bars + historical setup backtest, returning TP-first %, SL-first %, avg R, and honest verdict.",
      category: "risk",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string" },
          timeframe: { type: "string" },
          side: { type: "string", enum: ["LONG", "SHORT"] },
          entry: { type: "number" },
          stopLoss: { type: "number" },
          takeProfit: { type: "number" },
          paths: { type: "number", description: "Monte Carlo bootstrap paths (default 10000)" },
          horizonBars: { type: "number", description: "Bars to simulate forward (default 24)" },
        },
      },
      execute: async (args) => {
        const mkt = kernel.market.getState();
        const symbol = typeof args.symbol === "string" && args.symbol.trim() ? args.symbol.trim() : mkt.activeSymbol;
        const tf = (typeof args.timeframe === "string" && args.timeframe.trim() ? args.timeframe.trim() : mkt.activeTimeframe) as Timeframe;
        const side: "LONG" | "SHORT" = String(args.side ?? "LONG").toUpperCase() === "SHORT" ? "SHORT" : "LONG";
        const bars = await kernel.market.getBars(symbol, tf, 250);
        const last = bars[bars.length - 1]?.close ?? 100;
        const entry = Number(args.entry) > 0 ? Number(args.entry) : last;
        const stopLoss = Number(args.stopLoss) > 0 ? Number(args.stopLoss) : side === "LONG" ? entry * 0.994 : entry * 1.006;
        const takeProfit = Number(args.takeProfit) > 0 ? Number(args.takeProfit) : side === "LONG" ? entry * 1.012 : entry * 0.988;
        return runTradeTimeMachine({
          symbol,
          timeframe: tf,
          side,
          entry,
          stopLoss,
          takeProfit,
          bars,
          paths: Number(args.paths) > 0 ? Number(args.paths) : 10_000,
          horizonBars: Number(args.horizonBars) > 0 ? Number(args.horizonBars) : 24,
        });
      },
    },
    {
      name: "intel_get_live_news",
      description:
        "Fetch live breaking news for a symbol from 7 free zero-API-key feeds (Yahoo Finance, Google News, FXStreet, CoinDesk, CoinTelegraph, CNBC, SEC EDGAR 8-K) with automatic catalyst tags.",
      category: "market-trackers",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Symbol such as XAUUSD, BTCUSDT, EURUSD, NVDA" },
          limit: { type: "number" },
        },
      },
      execute: async (args) => {
        const sym = typeof args.symbol === "string" && args.symbol.trim() ? args.symbol.trim() : kernel.market.getState().activeSymbol;
        const limit = Number.isFinite(Number(args.limit)) ? Math.max(1, Math.min(40, Number(args.limit))) : 15;
        return fetchMultiSourceNews(sym, limit);
      },
    },
    {
      name: "intel_get_economic_calendar",
      description:
        "Fetch this week's live Forex Factory Economic Calendar (NFP, CPI, FOMC, GDP, Central Banks) with currency, High/Medium/Low impact, forecast/previous numbers, and active High-Impact blackout alert.",
      category: "market-trackers",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          currency: { type: "string", description: "ALL, USD, EUR, GBP, JPY, AUD, CAD, CHF, NZD, CNY" },
          impact: { type: "string", description: "Comma-separated: High,Medium,Low" },
        },
      },
      execute: async (args) => {
        const currency = typeof args.currency === "string" && args.currency.trim() ? args.currency.trim() : "ALL";
        const imp = typeof args.impact === "string" && args.impact.trim() ? args.impact.split(",").map((s) => s.trim()) : undefined;
        return fetchForexFactoryCalendar({ currency, ...(imp ? { impacts: imp } : {}) });
      },
    },
    {
      name: "intel_scan_setups",
      description:
        "Scan active symbols for ORB-15m, 20-bar breakout, Bull Flag, EMA20 Reclaim, RSI Oversold Bounce, and BB Squeeze setups with strict confirmed-candle-close Entry Timer and Kaufman ER Market Regime.",
      category: "market",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Optional single symbol; defaults to active watchlist scan" },
          timeframe: { type: "string" },
        },
      },
      execute: async (args) => {
        const mkt = kernel.market.getState();
        const tf = (typeof args.timeframe === "string" && args.timeframe.trim() ? args.timeframe.trim() : mkt.activeTimeframe) as Timeframe;
        const symbols = typeof args.symbol === "string" && args.symbol.trim()
          ? [args.symbol.trim()]
          : [...new Set([mkt.activeSymbol, ...kernel.market.getAllTicks().map((t) => t.symbol)])].slice(0, 8);
        const results = await Promise.all(
          symbols.map(async (sym) => {
            const bars = await kernel.market.getBars(sym, tf, 120);
            return { symbol: sym, regime: computeMarketRegime(bars), setups: scanBarsForSetups(sym, tf, bars) };
          }),
        );
        return { timeframe: tf, setups: results.flatMap((r) => r.setups), regimes: results.map((r) => ({ symbol: r.symbol, ...r.regime })) };
      },
    },
    {
      name: "intel_get_sector_rotation",
      description: "Compute live Sector & Asset-Class Rotation Relative-Strength Map across Crypto, Precious Metals, Forex, US Tech, Semis, and SET.",
      category: "market",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () =>
        buildSectorRotationMap(
          kernel.market.getAllTicks().map((t) => ({ symbol: t.symbol, price: t.price, changePct: t.change24hPct })),
        ),
    },
    {
      name: "intel_get_congress_disclosures",
      description: "Fetch live US House Clerk Periodic Transaction Reports (PTR / Pelosi Tracker) directly from disclosures-clerk.house.gov.",
      category: "market-trackers",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          member: { type: "string", description: "Optional member filter (e.g. Pelosi)" },
          limit: { type: "number" },
        },
      },
      execute: async (args) =>
        fetchLiveCongressPtrs({
          ...(typeof args.member === "string" && args.member.trim() ? { member: args.member.trim() } : {}),
          limit: Number.isFinite(Number(args.limit)) ? Number(args.limit) : 20,
        }),
    },
  ];
}
