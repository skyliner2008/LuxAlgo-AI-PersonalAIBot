import type { ToolSpec } from "@luxalgo-ai/llm-router";
import { runSafetyChaosSuite } from "./chaos.js";
import type { LuxAlgoKernel } from "./kernel.js";

/**
 * Execution, Prop-Firm Risk Gate, Journal & Agent Memory tools (sections 6-8)
 * extracted from `apps/terminal/server/tools.ts` (Wave 97, Cycle 549).
 */
export function buildExecutionAndAgentTools(kernel: LuxAlgoKernel): ToolSpec[] {
  return [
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
