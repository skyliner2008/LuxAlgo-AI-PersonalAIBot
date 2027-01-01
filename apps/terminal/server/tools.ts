import type { TradingViewMarket } from "@luxalgo-ai/engine-market-feed";
import type { ToolSpec } from "@luxalgo-ai/llm-router";
import type { Timeframe } from "@luxalgo-ai/shared";
import type { LuxAlgoKernel } from "./kernel.js";
import { buildExecutionAndAgentTools } from "./tools-execution-agent.js";
import { buildMarketLabTools } from "./tools-market-lab.js";

/**
 * Unified Tool Registry spanning ALL 9 LuxAlgo repositories.
 * Shared simultaneously by:
 *   1. Internal 4-Agent Orchestrator (Analyst, Risk Officer, Execution, Reflection Coach)
 *   2. Global AI Command Drawer Chat (Gemini 4 Interactions API function calling)
 *   3. Unified External MCP Gateway (POST http://127.0.0.1:4000/mcp)
 */
export function buildUnifiedTools(kernel: LuxAlgoKernel): ToolSpec[] {
  return [
    // ── 1. Market Feed & Vela ──────────────────────────────────────────────────
    {
      name: "market_get_snapshot",
      description: "Get active symbol price, 24h change, feed source (Crypto Live or Synthetic US), and recent candle summary.",
      category: "market",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Ticker symbol (defaults to active chart symbol)" },
        },
      },
      execute: async (args) => {
        const mkt = kernel.market.getState();
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol.toUpperCase() : mkt.activeSymbol;
        const bars = await kernel.market.getBars(symbol, mkt.activeTimeframe, 50);
        const last = bars[bars.length - 1];
        const prev = bars.length >= 2 ? bars[bars.length - 2] : null;
        const tick = kernel.market.getAllTicks().find((t) => t.symbol === symbol);
        const tickRec = tick as { bid?: number; ask?: number; time?: number; timestamp?: number } | undefined;
        const rawQuoteTs = tickRec?.time ?? tickRec?.timestamp ?? last?.time ?? null;
        const quoteTimestampMs =
          typeof rawQuoteTs === "number" && Number.isFinite(rawQuoteTs) && rawQuoteTs > 0
            ? rawQuoteTs < 1e12 ? rawQuoteTs * 1000 : rawQuoteTs
            : null;
        return {
          symbol,
          timeframe: mkt.activeTimeframe,
          feedMode: mkt.feedMode,
          source: tick?.source ?? mkt.source,
          price: tick?.price ?? last?.close ?? 0,
          change24hPct: tick?.change24hPct ?? 0,
          bid: typeof tickRec?.bid === "number" && Number.isFinite(tickRec.bid) ? tickRec.bid : null,
          ask: typeof tickRec?.ask === "number" && Number.isFinite(tickRec.ask) ? tickRec.ask : null,
          quoteTimestampMs,
          latestBar: last ?? null,
          previousBar: prev ?? null,
        };
      },
    },
    {
      name: "market_list_symbols",
      description: "List all available symbols across Crypto Live (Binance), TradingView Live (US/SET/Gold/Forex/Crypto), and Synthetic US Equities.",
      category: "market",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => kernel.market.listSymbols(),
    },
    {
      name: "tradingview_get_ta",
      description: "Fetch live quote and TradingView Technical Analysis (RSI 14, MACD, EMA20/50/200, ADX, ATR, Strong Buy/Sell Rating) for any TradingView symbol (e.g., NASDAQ:NVDA, SET:PTT, OANDA:XAUUSD, FX:EURUSD, BINANCE:BTCUSDT).",
      category: "market",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "TradingView symbol or ticker (defaults to active chart symbol)" },
        },
      },
      execute: async (args) => {
        const sym = typeof args.symbol === "string" && args.symbol.trim() ? args.symbol.trim() : undefined;
        return (await kernel.market.getTradingViewTa(sym)) ?? { error: "Symbol not found on TradingView Scanner" };
      },
    },
    {
      name: "tradingview_search_symbols",
      description: "Search live TradingView symbols across US stocks, Thailand SET stocks, Crypto, Forex, and Gold/CFD commodities with live price and technical rating.",
      category: "market",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search keyword or ticker (e.g., NVDA, PTT, DELTA, XAUUSD, BTC)" },
          market: { type: "string", enum: ["all", "america", "thailand", "crypto", "forex", "cfd"] },
        },
        required: ["query"],
      },
      execute: async (args) =>
        kernel.market.searchTradingView(
          String(args.query ?? ""),
          (typeof args.market === "string" ? args.market : "all") as TradingViewMarket | "all",
          10,
        ),
    },

    // ── 2. PineTS Runtime ──────────────────────────────────────────────────────
    {
      name: "pine_list_strategies",
      description: "List installed Pine Script v5/v6 strategies in the terminal.",
      category: "pine",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () =>
        kernel.pine.listStrategies().map((s) => ({
          id: s.id,
          name: s.name,
          enabledForLiveScan: s.enabledForLiveScan,
        })),
    },
    {
      name: "pine_run_strategy",
      description: "Run a Pine Script v5/v6 strategy via PineTS on recent bars and return net profit, win rate, profit factor, and latest signal.",
      category: "pine",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          strategyId: { type: "string", description: "Strategy ID (default: active scanner strategy)" },
          symbol: { type: "string", description: "Symbol to evaluate (default: active chart symbol)" },
          timeframe: { type: "string", description: "Timeframe: 1m, 5m, 15m, 1h, 4h, 1d" },
        },
      },
      execute: async (args) => {
        const mkt = kernel.market.getState();
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol.toUpperCase() : mkt.activeSymbol;
        const timeframe = (typeof args.timeframe === "string" && args.timeframe ? args.timeframe : mkt.activeTimeframe) as Timeframe;
        const strat =
          (typeof args.strategyId === "string" ? kernel.pine.getStrategy(args.strategyId) : undefined) ??
          kernel.pine.listStrategies().find((s) => s.enabledForLiveScan) ??
          kernel.pine.listStrategies()[0];
        if (!strat) return { error: "No Pine strategy available" };
        const bars = await kernel.market.getBars(symbol, timeframe, 250);
        const res = await kernel.pine.run({ strategyId: strat.id, symbol, timeframe, bars });
        return {
          strategyId: res.strategyId,
          symbol: res.symbol,
          timeframe: res.timeframe,
          barsEvaluated: res.barsEvaluated,
          durationMs: res.durationMs,
          strategy: res.strategy,
          latestSignal: res.latestSignal,
          recentAlerts: res.alerts.slice(-5),
        };
      },
    },

    // ── 3. Edge-Stats (DuckDB + Parquet Conditional Probabilities) ─────────────
    {
      name: "edge_symbol_snapshot",
      description: "Compute key conditional probabilities P(outcome | conditions) with sample size N and Wilson 95% CI using DuckDB edge-stats.",
      category: "edge-stats",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Symbol (e.g., NVDA, SPY, BTCUSDT, ETHUSDT)" },
        },
      },
      execute: async (args) => {
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol : kernel.market.getState().activeSymbol;
        return kernel.edgeStats.getSymbolEdgeSnapshot(symbol);
      },
    },
    {
      name: "edge_run_query",
      description: "Run any edge-stats conditional probability DSL query like P(gapFill | gapUp) or P(closeGreen | orbBroke(15m, 'up')).",
      category: "edge-stats",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string" },
          dsl: { type: "string", description: "edge-stats DSL expression, e.g. P(gapFill | gapUp)" },
        },
        required: ["dsl"],
      },
      execute: async (args) => {
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol : kernel.market.getState().activeSymbol;
        const res = await kernel.edgeStats.runQueryDsl({
          symbol,
          dsl: String(args.dsl),
          sessionsLimit: 5,
          force: true,
        });
        return {
          symbol: res.query.symbol,
          dsl: res.query.dsl,
          n: res.n,
          successes: res.successes,
          estimate: res.estimate,
          ci95: res.ci95,
          guards: res.guards,
          stability: res.stability,
          recency: res.recency,
        };
      },
    },
    {
      name: "edge_run_preset",
      description: "Run one of the 42 built-in edge-stats preset reports (e.g., gap-fill, orb-break-close-green).",
      category: "edge-stats",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          presetId: { type: "string" },
          symbol: { type: "string" },
        },
        required: ["presetId"],
      },
      execute: async (args) => {
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol : kernel.market.getState().activeSymbol;
        const res = await kernel.edgeStats.runPresetById({
          presetId: String(args.presetId),
          symbol,
          force: true,
        });
        return {
          preset: res.preset,
          symbol: res.query.symbol,
          dsl: res.query.dsl,
          n: res.n,
          successes: res.successes,
          estimate: res.estimate,
          ci95: res.ci95,
          guards: res.guards,
          stability: res.stability,
        };
      },
    },

    // ── 4. Whale Options (Sweeps, Blocks, Splits, GEX Heatmap, Max Pain) ───────
    {
      name: "whale_symbol_summary",
      description: "Get Whale Options summary: top scored sweeps/blocks/splits, Total GEX, Zero-Gamma flip, Max Pain, and Net Flow leaderboard.",
      category: "whale-options",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "Underlying equity (e.g., NVDA, SPY, TSLA, AAPL, AMD)" },
        },
      },
      execute: async (args) => {
        const symbol = typeof args.symbol === "string" && args.symbol ? args.symbol : kernel.market.getState().activeSymbol;
        const sum = kernel.whale.getSummaryForSymbol(symbol);
        return {
          requestedSymbol: sum.requestedSymbol,
          resolvedUnderlying: sum.resolvedUnderlying,
          gex: sum.gex ? { spot: sum.gex.spot, totalGex: sum.gex.totalGex, zeroGamma: sum.gex.zeroGamma } : null,
          maxPain: sum.maxPain?.expiries?.[0] ?? null,
          topEvents: sum.topEvents.slice(0, 6).map((e) => ({
            id: e.id,
            kind: e.kind,
            side: e.side,
            contract: e.contract,
            premium: e.premium,
            score: e.score,
          })),
          netFlowTop: sum.netFlow.slice(0, 5),
        };
      },
    },
    {
      name: "whale_gex_heatmap",
      description: "Get strike-by-expiry Gamma Exposure (GEX) heatmap and zero-gamma level for an underlying.",
      category: "whale-options",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          underlying: { type: "string" },
          rows: { type: "number" },
        },
      },
      execute: async (args) => {
        const sym = typeof args.underlying === "string" && args.underlying ? args.underlying : "NVDA";
        return kernel.whale.getGexHeatmap(sym, typeof args.rows === "number" ? args.rows : 12);
      },
    },

    // ── 5. Market Trackers (18 US Public Datasets) ─────────────────────────────
    {
      name: "trackers_symbol_summary",
      description: "Get public disclosures for a ticker: Congressional PTR trades, SEC Form 4 Insiders, Federal Contracts, and FOMC/Fed communications.",
      category: "market-trackers",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string" },
        },
      },
      execute: async (args) => {
        const sym = typeof args.symbol === "string" && args.symbol ? args.symbol : kernel.market.getState().activeSymbol;
        return kernel.trackers.getSummaryForSymbol(sym);
      },
    },
    {
      name: "trackers_search",
      description: "Cross-dataset entity search across tickers, Congress members, SEC insiders, and institutional 13F managers.",
      category: "market-trackers",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          q: { type: "string", description: "Search term (ticker, member name, company)" },
        },
        required: ["q"],
      },
      execute: async (args) => kernel.trackers.search(String(args.q ?? "")),
    },

    ...buildExecutionAndAgentTools(kernel),
    ...buildMarketLabTools(kernel),
  ];
}
