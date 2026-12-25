import type { TradingViewMarket } from "@luxalgo-ai/engine-market-feed";
import type { ToolSpec } from "@luxalgo-ai/llm-router";
import type { Timeframe } from "@luxalgo-ai/shared";
import { runSafetyChaosSuite } from "./chaos.js";
import type { LuxAlgoKernel } from "./kernel.js";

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
        const tick = kernel.market.getAllTicks().find((t) => t.symbol === symbol);
        return {
          symbol,
          timeframe: mkt.activeTimeframe,
          feedMode: mkt.feedMode,
          source: tick?.source ?? mkt.source,
          price: tick?.price ?? last?.close ?? 0,
          change24hPct: tick?.change24hPct ?? 0,
          latestBar: last ?? null,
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

    // ── 6. Prop Firm Sim & Live Risk Gate ──────────────────────────────────────
    {
      name: "risk_get_state",
      description: "Inspect live prop-firm-sim RuleState: daily loss floor, trailing max drawdown floor, remaining dollar headroom, and config.",
      category: "risk",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => ({
        hud: kernel.risk.getHudState(),
        config: kernel.risk.getConfig(),
      }),
    },
    {
      name: "risk_check_pretrade",
      description: "Run deterministic pre-trade hard gate against daily loss floor, trailing max drawdown floor, and per-trade risk cap.",
      category: "risk",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          estimatedStopLossUsd: { type: "number", description: "Worst-case dollar loss if stop-loss triggers" },
          isReduceOnly: { type: "boolean" },
        },
        required: ["estimatedStopLossUsd"],
      },
      execute: async (args) =>
        kernel.risk.checkPreTrade({
          estimatedStopLossUsd: Number(args.estimatedStopLossUsd ?? 0),
          isReduceOnly: Boolean(args.isReduceOnly),
        }),
    },
    {
      name: "risk_monte_carlo",
      description: "Run Monte Carlo challenge simulation via @luxalgo/prop-firm-sim-core to evaluate pass probability, EV, and blown probability.",
      category: "risk",
      readOnly: true,
      parameters: {
        type: "object",
        properties: {
          winRate: { type: "number", description: "Fraction 0..1 (e.g. 0.54)" },
          avgWinR: { type: "number", description: "Average win in R multiples (e.g. 1.8)" },
          tradesPerDay: { type: "number" },
          riskPct: { type: "number", description: "Risk per trade in percent (e.g. 1.0)" },
        },
      },
      execute: async (args) => {
        const res = kernel.risk.runMonteCarlo({
          winRate: Number(args.winRate ?? 0.54),
          avgWinR: Number(args.avgWinR ?? 1.8),
          tradesPerDay: Number(args.tradesPerDay ?? 3),
          riskPct: Number(args.riskPct ?? 1.0),
          paths: 2000,
        });
        return {
          perAttempt: res.perAttempt,
          ev: res.ev,
          funded: res.funded,
        };
      },
    },

    // ── 7. Execution, Guardrails & Broker SDK ──────────────────────────────────
    {
      name: "execution_get_snapshot",
      description: "Inspect live Persistent Simulator equity, cash, open positions, working OCO bracket orders, Kill Switch, and 9 guardrails.",
      category: "execution",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => kernel.execution.getSnapshot(),
    },
    {
      name: "execution_place_order",
      description: "Place a paper/simulator order through BOTH the prop-firm-sim Risk Gate and all 9 trade-relay safety guardrails.",
      category: "execution",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["buy", "sell", "close"] },
          symbol: { type: "string" },
          quantity: { type: "number" },
          notional: { type: "number" },
          orderType: { type: "string", enum: ["market", "limit", "stop", "trailing_stop"] },
          limitPrice: { type: "number" },
          stopPrice: { type: "number" },
          stopLoss: { type: "number" },
          takeProfit: { type: "number" },
          price: { type: "number" },
        },
        required: ["action", "symbol"],
      },
      execute: async (args) => {
        const { riskCheck, signalRecord } = await kernel.placeOrderWithRiskGate({
          action: (args.action as "buy" | "sell" | "close") ?? "buy",
          symbol: String(args.symbol ?? kernel.market.getState().activeSymbol),
          ...(args.quantity !== undefined ? { quantity: Number(args.quantity) } : {}),
          ...(args.notional !== undefined ? { notional: Number(args.notional) } : {}),
          ...(args.orderType ? { orderType: args.orderType as "market" | "limit" | "stop" | "trailing_stop" } : {}),
          ...(args.limitPrice !== undefined ? { limitPrice: Number(args.limitPrice) } : {}),
          ...(args.stopPrice !== undefined ? { stopPrice: Number(args.stopPrice) } : {}),
          ...(args.stopLoss !== undefined ? { stopLoss: Number(args.stopLoss) } : {}),
          ...(args.takeProfit !== undefined ? { takeProfit: Number(args.takeProfit) } : {}),
          ...(args.price !== undefined ? { price: Number(args.price) } : {}),
          source: typeof args.source === "string" ? args.source : "mcp-or-agent",
        });
        return {
          ok: riskCheck.approved && signalRecord?.status === "executed",
          riskCheck,
          signalRecord,
        };
      },
    },
    {
      name: "execution_kill_switch",
      description: "Arm Master Kill Switch (on=true is ALWAYS allowed to halt all execution immediately; on=false resumes).",
      category: "execution",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          on: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["on"],
      },
      execute: async (args) => {
        const on = Boolean(args.on);
        const ks = kernel.execution.setKillSwitch(on, String(args.reason ?? "Agent/MCP Kill Switch"));
        if (on) kernel.setAutonomyMode("paused");
        return ks;
      },
    },
    {
      name: "execution_list_brokers",
      description: "List all 22 brokers supported by @luxalgo/broker-sdk plus execution capabilities.",
      category: "execution",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => kernel.execution.listBrokerCatalog(),
    },
    {
      name: "broker_list_venues_and_watch",
      description: "List active/configured execution venues (Simulator, Alpaca Paper/Live, Binance Testnet, Tradier Sandbox) and connected Watch-Only portfolio accounts with masked credentials.",
      category: "execution",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => ({
        activeVenueId: kernel.execution.getActiveVenueId(),
        venues: kernel.execution.listExecutionVenues(),
        watchAccounts: kernel.execution.listWatchAccounts(),
      }),
    },
    {
      name: "system_run_chaos_tests",
      description: "Run the isolated 7-check Safety & Chaos verification suite (Kill Switch persistence, dedupe, notional cap, daily loss breach, live acknowledgement gate, OCO reload, backup secret redaction).",
      category: "execution",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => runSafetyChaosSuite(kernel),
    },

    // ── 8. Journal & Agent Memory ──────────────────────────────────────────────
    {
      name: "journal_get_overview",
      description: "Get auto-synced Journal metrics, Edge Score v2 (0-100), symbol performance, and recent FIFO round-trip trades.",
      category: "journal",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => {
        const ov = kernel.journal.getOverview();
        return {
          metrics: ov.metrics,
          edgeScore: ov.edgeScore,
          bySymbol: ov.bySymbol,
          recentTrades: ov.trades.slice(0, 12),
        };
      },
    },
    {
      name: "agent_list_memory",
      description: "List Playbook, Mistake, Regime, and Reflection memory notes guiding the Market Analyst Agent.",
      category: "agent",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => kernel.agents.listMemory(),
    },
    {
      name: "agent_add_memory",
      description: "Save a new Playbook or Reflection lesson into persistent Agent Memory.",
      category: "agent",
      readOnly: false,
      parameters: {
        type: "object",
        properties: {
          category: { type: "string", enum: ["playbook", "mistake", "regime", "reflection"] },
          symbol: { type: "string" },
          content: { type: "string" },
        },
        required: ["content"],
      },
      execute: async (args) =>
        kernel.agents.addMemory({
          category: (args.category as "playbook" | "mistake" | "regime" | "reflection") ?? "reflection",
          ...(typeof args.symbol === "string" && args.symbol ? { symbol: args.symbol.toUpperCase() } : {}),
          content: String(args.content),
          source: "coach",
        }),
    },
    {
      name: "agent_get_live_tpm_status",
      description: "Inspect Gemini Live session state (gemini-live-1 / gemini-4-live), real-time pulse cadence, and remaining Free-Tier 65,000 TPM budget headroom.",
      category: "agent",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => ({
        liveStatus: kernel.agents.getLiveStatus(),
        recentInsights: kernel.agents.listLiveInsights().slice(0, 5),
      }),
    },
  ];
}
