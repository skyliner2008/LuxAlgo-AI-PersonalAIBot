/**
 * Deterministic Stage 3 Execution Agent dispatch (trade-relay submission,
 * risk-gate respect, and co-pilot proposal handling).
 * Extracted from `orchestrator-risk.ts` (Cycle 766).
 */

import type { AgentRunRecord, AgentStageTrace } from "./types.js";
import type { InvokeToolFn } from "./orchestrator-prompts.js";

export async function executeStage3Order(params: {
  symbol: string;
  bias: "long" | "short" | "neutral";
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  proposedQty: number;
  riskApproved: boolean;
  riskReasons: readonly string[];
  analystSummary: string;
  providerUsed: string;
  autonomy: "full-auto" | "co-pilot" | "paused";
  forceExecuteInCoPilot?: boolean;
  invokeTool: InvokeToolFn;
  onDecisionMark?: (mark: {
    symbol: string;
    price: number;
    action: "buy" | "sell" | "close" | "skip" | "blocked";
    title: string;
    summary: string;
    source: "agent";
  }) => void;
}): Promise<{ stage: AgentStageTrace; finalAction: AgentRunRecord["finalAction"]; orderSummary?: string }> {
  const { symbol, bias, currentPrice, stopLoss, takeProfit, proposedQty, autonomy } = params;
  if (!params.riskApproved) {
    const finalAction: AgentRunRecord["finalAction"] = bias === "neutral" ? "hold" : "blocked";
    params.onDecisionMark?.({
      symbol,
      price: currentPrice,
      action: bias === "neutral" ? "skip" : "blocked",
      title: `AGENT ${finalAction.toUpperCase()} ${symbol}`,
      summary: params.riskReasons[0] ?? params.analystSummary,
      source: "agent",
    });
    return {
      finalAction,
      stage: {
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `No order submitted (${finalAction.toUpperCase()}).`,
        thoughts: ["Respecting Risk Officer Hard Gate verdict."],
        toolCalls: [],
      },
    };
  }
  if (autonomy !== "full-auto" && !params.forceExecuteInCoPilot) {
    const orderSummary = `PROPOSED ${bias.toUpperCase()} ${proposedQty} ${symbol} @ ~$${currentPrice.toFixed(2)} (SL $${stopLoss} / TP $${takeProfit})`;
    params.onDecisionMark?.({
      symbol,
      price: currentPrice,
      action: "skip",
      title: `AGENT PROPOSAL: ${bias.toUpperCase()} ${symbol}`,
      summary: orderSummary,
      source: "agent",
    });
    return {
      finalAction: "proposed",
      orderSummary,
      stage: {
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `${orderSummary} — Autonomy is ${autonomy.toUpperCase()} (switch to FULL-AUTO or approve to execute).`,
        thoughts: ["Order held for human approval because Autonomy Mode != full-auto."],
        toolCalls: [],
      },
    };
  }
  const action = bias === "long" ? "buy" : "sell";
  const orderRes = await params.invokeTool("execution_place_order", {
    action,
    symbol,
    quantity: proposedQty,
    orderType: "market",
    stopLoss,
    takeProfit,
    price: currentPrice,
    source: `agent:${params.providerUsed}`,
  });
  const ordOut = orderRes.data as {
    ok?: boolean;
    signalRecord?: { status?: string; error?: string; rejectReason?: string; guardrailFailed?: string };
  } | null;
  const executed = Boolean(ordOut?.ok);
  const orderSummary = executed
    ? `EXECUTED ${action.toUpperCase()} ${proposedQty} ${symbol} @ $${currentPrice.toFixed(2)} (OCO SL $${stopLoss} / TP $${takeProfit})`
    : `trade-relay rejected: ${ordOut?.signalRecord?.rejectReason ?? ordOut?.signalRecord?.error ?? ordOut?.signalRecord?.guardrailFailed ?? ordOut?.signalRecord?.status ?? "guardrail"}`;
  return {
    finalAction: executed ? "executed" : "blocked",
    orderSummary,
    stage: {
      role: "execution",
      title: "3. Execution Agent (trade-relay)",
      status: executed ? "ok" : "blocked",
      summary: orderSummary,
      thoughts: ["Routed through all 9 trade-relay safety guardrails into Persistent Simulator."],
      toolCalls: [orderRes.trace],
      data: ordOut,
    },
  };
}
