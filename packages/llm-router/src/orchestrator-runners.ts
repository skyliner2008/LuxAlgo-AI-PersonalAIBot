import { randomUUID } from "node:crypto";
import type { GeminiLiveSessionManager } from "./live-engine.js";
import { runStage1MarketAnalyst } from "./orchestrator-cycle.js";
import { buildLocalQuantChatReply } from "./orchestrator-prompts.js";
import { evaluateStage2RiskOfficer, executeStage3Order } from "./orchestrator-risk.js";
import { runLlmWithTools } from "./router.js";
import type {
  AgentMemoryNote,
  AgentRunRecord,
  AgentStageTrace,
  ChatMessageRecord,
  LiveSessionStatus,
  LlmSettings,
  MultimodalTurnInput,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

/**
 * 4-Agent Autonomous Cycle & Chat Turn runners extracted from `orchestrator.ts`
 * (Wave 98, Cycle 554) — strict acyclic DAG, zero API/parity drift.
 */
export async function executeAutonomousCycle(args: {
  symbol: string;
  trigger: string;
  forceExecuteInCoPilot?: boolean;
  chartImageBase64?: string;
  htfBias?: "long" | "short" | "neutral" | null;
  settings: LlmSettings;
  liveManager: GeminiLiveSessionManager;
  getTools: () => ToolSpec[];
  memoryNotes: AgentMemoryNote[];
  autonomy: "full-auto" | "co-pilot" | "paused";
  killSwitchOn: boolean;
  invokeTool: (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;
  onDecisionMark?: (mark: {
    symbol: string;
    price: number;
    action: "buy" | "sell" | "close" | "skip" | "blocked";
    title: string;
    summary: string;
    source: "agent";
  }) => void;
}): Promise<AgentRunRecord> {
  const startedAt = new Date().toISOString();
  const stages: AgentStageTrace[] = [];

  const analystOut = await runStage1MarketAnalyst({
    symbol: args.symbol,
    settings: args.settings,
    liveManager: args.liveManager,
    getTools: args.getTools,
    memoryNotes: args.memoryNotes,
    invokeTool: args.invokeTool,
    chartImageBase64: args.chartImageBase64,
    htfBias: args.htfBias,
  });
  const {
    bias,
    confidence,
    currentPrice,
    stopLoss,
    takeProfit,
    atrValue,
    trailingPlan,
    providerUsed,
    modelUsed,
    tokensUsed,
    analystSummary,
  } = analystOut;
  stages.push(analystOut.stage);

  const riskOut = await evaluateStage2RiskOfficer({
    symbol: args.symbol,
    bias,
    confidence,
    currentPrice,
    stopLoss,
    takeProfit,
    atrValue,
    trailingPlan,
    minConfidenceToTrade: args.settings.minConfidenceToTrade,
    killSwitchOn: args.killSwitchOn,
    marketContext: analystOut.marketContext,
    invokeTool: args.invokeTool,
  });
  stages.push(riskOut.stage);

  const execOut = await executeStage3Order({
    symbol: args.symbol,
    bias,
    currentPrice,
    stopLoss,
    takeProfit,
    proposedQty: riskOut.proposedQty,
    riskApproved: riskOut.riskApproved,
    riskReasons: riskOut.riskReasons,
    analystSummary,
    providerUsed,
    autonomy: args.autonomy,
    forceExecuteInCoPilot: args.forceExecuteInCoPilot,
    invokeTool: args.invokeTool,
    onDecisionMark: args.onDecisionMark,
  });
  stages.push(execOut.stage);
  const { finalAction, orderSummary } = execOut;

  const closedCount = riskOut.journalData?.metrics?.closedTrades ?? 0;
  stages.push({
    role: "reflection-coach",
    title: "4. Reflection Coach Agent (Journal Memory)",
    status: "ok",
    summary:
      closedCount > 0
        ? `Journal tracks ${closedCount} closed trade(s), Net P&L $${(riskOut.journalData?.metrics?.netPnl ?? 0).toFixed(2)}, Edge Score v2: ${riskOut.journalData?.edgeScore?.score ?? "unlocking at 5 trades"}.`
        : "No closed trades yet — Coach standing by to critique and update Playbook Memory on trade close.",
    thoughts: ["Synced latest Journal Edge Score v2 & closed round-trip metrics."],
    toolCalls: [riskOut.journalTrace],
  });

  return {
    id: randomUUID(),
    startedAt,
    finishedAt: new Date().toISOString(),
    trigger: args.trigger,
    symbol: args.symbol,
    providerUsed,
    modelUsed,
    stages,
    finalAction,
    ...(orderSummary ? { orderSummary } : {}),
    ...(tokensUsed > 0 ? { tokensUsed } : {}),
  };
}

export async function executeChatTurn(args: {
  userMessage: string;
  lang?: "en" | "th";
  multimodal?: MultimodalTurnInput;
  settings: LlmSettings;
  liveManager: GeminiLiveSessionManager;
  getTools: () => ToolSpec[];
  activeSymbol: string;
  buildLiveSystemInstruction: (lang: "en" | "th") => string;
  invokeTool: (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;
  getLiveStatus: () => LiveSessionStatus;
}): Promise<{ userRec: ChatMessageRecord; assistantRec: ChatMessageRecord }> {
  const { multimodal } = args;
  const cleanText =
    (args.userMessage || "").trim() ||
    (multimodal?.audioBase64 ? "[Voice Query]" : multimodal?.images?.length ? "[Analyze attached chart/image]" : multimodal?.videoFrameBase64 ? "[Analyze live video frame]" : "");
  const isThai = args.lang === "th" || /[\u0E00-\u0E7F]/.test(cleanText);

  const attachments: Array<"image" | "audio" | "video" | "chart"> = [];
  if (multimodal?.images?.length) {
    for (const img of multimodal.images) attachments.push(img.label === "vela-chart" ? "chart" : "image");
  }
  if (multimodal?.audioBase64) attachments.push("audio");
  if (multimodal?.videoFrameBase64) attachments.push("video");

  const userRec: ChatMessageRecord = {
    id: randomUUID(),
    role: "user",
    content: cleanText,
    createdAt: new Date().toISOString(),
    ...(attachments.length > 0 ? { attachments } : {}),
  };

  const turn = await runLlmWithTools({
    settings: args.settings,
    systemInstruction: args.buildLiveSystemInstruction(isThai ? "th" : "en"),
    prompt: cleanText,
    tools: args.getTools(),
    liveManager: args.liveManager,
    multimodal: { ...multimodal, text: cleanText, lang: isThai ? "th" : "en" },
  });

  const toolCalls = [...turn.toolCalls];
  const replyText =
    turn.text ||
    (await buildLocalQuantChatReply({
      cleanText,
      symbol: args.activeSymbol,
      isThai,
      attachments,
      fallbackReason: turn.fallbackReason,
      invokeTool: args.invokeTool,
      getLiveStatus: args.getLiveStatus,
      toolCalls,
    }));

  const assistantRec: ChatMessageRecord = {
    id: randomUUID(),
    role: "assistant",
    content: replyText,
    createdAt: new Date().toISOString(),
    providerUsed: turn.providerUsed,
    modelUsed: turn.modelUsed,
    thoughts: [...turn.thoughts],
    toolCalls,
    ...(turn.audioWavBase64 ? { audioWavBase64: turn.audioWavBase64 } : {}),
    ...(turn.tokensUsed ? { tokensUsed: turn.tokensUsed } : {}),
  };

  return { userRec, assistantRec };
}
