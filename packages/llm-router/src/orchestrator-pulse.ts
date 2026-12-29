import { randomUUID } from "node:crypto";
import type { GeminiLiveSessionManager } from "./live-engine.js";
import { runLlmWithTools } from "./router.js";
import {
  buildRealtimePulseFallbackSummary,
  buildRealtimePulsePrompt,
  parseLlmBiasJson,
} from "./orchestrator-prompts.js";
import type {
  AgentRunRecord,
  LiveInsightRecord,
  LlmSettings,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export async function invokeOrchestratorTool(
  tools: ToolSpec[],
  name: string,
  args: Record<string, unknown>,
): Promise<{ trace: ToolCallTrace; data: unknown }> {
  const tool = tools.find((t) => t.name === name);
  const t0 = performance.now();
  if (!tool) {
    return {
      trace: { id: randomUUID(), name, args, resultPreview: `Unknown tool ${name}`, durationMs: 0, ok: false },
      data: null,
    };
  }
  try {
    const data = await tool.execute(args);
    const raw = JSON.stringify(data);
    return {
      trace: {
        id: randomUUID(),
        name,
        args,
        resultPreview: raw.length > 360 ? `${raw.slice(0, 360)}…` : raw,
        durationMs: Number((performance.now() - t0).toFixed(1)),
        ok: true,
      },
      data,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      trace: { id: randomUUID(), name, args, resultPreview: msg, durationMs: Number((performance.now() - t0).toFixed(1)), ok: false },
      data: null,
    };
  }
}

export async function executeRealtimePulse(params: {
  symbol: string;
  trigger?: string;
  lang?: "en" | "th";
  chartImageBase64?: string;
  includeAudioOutput?: boolean;
  settings: LlmSettings;
  live: GeminiLiveSessionManager;
  getTools: () => ToolSpec[];
  getAutonomyMode: () => "full-auto" | "co-pilot" | "paused";
  isKillSwitchOn: () => boolean;
  buildLiveSystemInstruction: (lang?: "en" | "th") => string;
  invokeTool: (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;
  runCycle: (p: { symbol: string; trigger: string }) => Promise<AgentRunRecord>;
}): Promise<LiveInsightRecord> {
  const {
    symbol,
    trigger,
    lang,
    chartImageBase64,
    includeAudioOutput,
    settings,
    live,
    getTools,
    getAutonomyMode,
    isKillSwitchOn,
    buildLiveSystemInstruction,
    invokeTool,
    runCycle,
  } = params;

  const [mktRes, pineRes, tvRes, riskRes] = await Promise.all([
    invokeTool("market_get_snapshot", { symbol }),
    invokeTool("pine_run_strategy", { symbol }),
    invokeTool("tradingview_get_ta", { symbol }),
    invokeTool("risk_get_state", {}),
  ]);

  const toolCalls: ToolCallTrace[] = [mktRes.trace, pineRes.trace, tvRes.trace, riskRes.trace];
  const mkt = mktRes.data as { price?: number; change24hPct?: number } | null;
  const pine = pineRes.data as {
    strategyId?: string;
    latestSignal?: { action: "buy" | "sell"; price: number; message: string } | null;
  } | null;
  const tv = tvRes.data as {
    close?: number;
    rsi?: number | null;
    macd?: number | null;
    ema20?: number | null;
    ema50?: number | null;
    rating?: string;
  } | null;
  const risk = riskRes.data as { hud?: { dailyHeadroom?: number; maxHeadroom?: number } } | null;

  const price = mkt?.price ?? tv?.close ?? pine?.latestSignal?.price ?? 0;
  let bias: "long" | "short" | "neutral" =
    pine?.latestSignal?.action === "buy" ? "long" : pine?.latestSignal?.action === "sell" ? "short" : "neutral";
  if (bias === "neutral" && tv?.rating) {
    if (tv.rating === "STRONG_BUY") bias = "long";
    else if (tv.rating === "STRONG_SELL") bias = "short";
  }
  let confidence = bias === "neutral" ? 45 : 68;
  if (tv?.rating === "STRONG_BUY" && bias === "long") confidence = Math.min(92, confidence + 10);
  if (tv?.rating === "STRONG_SELL" && bias === "short") confidence = Math.min(92, confidence + 10);

  let providerUsed = "local-quant";
  let modelUsed = "realtime-quant-pulse";
  let summary = buildRealtimePulseFallbackSummary({
    symbol,
    price,
    change24hPct: mkt?.change24hPct,
    pineAction: pine?.latestSignal?.action,
    tvRating: tv?.rating,
    tvRsi: tv?.rsi,
    dailyHeadroom: risk?.hud?.dailyHeadroom,
    lang,
  });
  let tokensUsed = 0;
  let audioWavBase64: string | undefined;

  if (settings.provider !== "local-quant" && settings.geminiApiKey.trim()) {
    const tpmSnap = live.tpm.getStatus(settings.realtimePulseIntervalSec);
    const compactPrompt = buildRealtimePulsePrompt({
      symbol,
      price,
      change24hPct: mkt?.change24hPct,
      trigger,
      compactMode: tpmSnap.compactMode,
      tpmUtilizationPct: tpmSnap.utilizationPct,
      pineStrategyId: pine?.strategyId,
      pineLatestSignal: pine?.latestSignal,
      tv,
      dailyHeadroom: risk?.hud?.dailyHeadroom,
      maxHeadroom: risk?.hud?.maxHeadroom,
      hasChartImage: Boolean(chartImageBase64),
      lang,
    });
    const turn = await runLlmWithTools({
      settings,
      systemInstruction: buildLiveSystemInstruction(lang ?? "en"),
      prompt: compactPrompt,
      tools: tpmSnap.compactMode ? [] : getTools(),
      liveManager: live,
      multimodal: {
        text: compactPrompt,
        lang: lang ?? "en",
        includeAudioOutput: Boolean(includeAudioOutput),
        ...(chartImageBase64
          ? { images: [{ dataB64: chartImageBase64, mimeType: "image/jpeg", label: "vela-chart" }] }
          : {}),
      },
    });
    providerUsed = turn.providerUsed;
    modelUsed = turn.modelUsed;
    tokensUsed = turn.tokensUsed ?? 0;
    audioWavBase64 = turn.audioWavBase64;
    if (turn.toolCalls.length > 0) toolCalls.push(...turn.toolCalls);
    if (turn.text) {
      const parsed = parseLlmBiasJson(turn.text, 320);
      if (parsed.bias) bias = parsed.bias;
      if (parsed.confidence !== undefined) confidence = parsed.confidence;
      if (parsed.summary) summary = parsed.summary;
      else if (parsed.fallbackText) summary = parsed.fallbackText;
    }
  }

  let triggeredAgentAction: string | undefined;
  if (
    bias !== "neutral" &&
    confidence >= settings.minConfidenceToTrade &&
    getAutonomyMode() === "full-auto" &&
    !isKillSwitchOn() &&
    trigger !== "manual-pulse-readonly"
  ) {
    const run = await runCycle({ symbol, trigger: `live-pulse:${providerUsed}` });
    triggeredAgentAction = run.finalAction;
  }

  const at = new Date().toISOString();
  const tpmAfter = live.tpm.getStatus(settings.realtimePulseIntervalSec);
  return {
    id: randomUUID(),
    at,
    symbol,
    price,
    bias,
    confidence,
    summary,
    providerUsed,
    modelUsed,
    toolCalls,
    tokensUsed,
    tpmUtilizationPct: tpmAfter.utilizationPct,
    ...(audioWavBase64 ? { audioWavBase64 } : {}),
    ...(triggeredAgentAction ? { triggeredAgentAction } : {}),
  };
}

export async function generateCoachReflectionText(params: {
  settings: LlmSettings;
  live: GeminiLiveSessionManager;
  invokeTool: (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;
  isClosed: () => boolean;
}): Promise<string> {
  const { settings, live, invokeTool, isClosed } = params;
  const jRes = await invokeTool("journal_get_overview", {});
  const j = jRes.data as {
    metrics?: { closedTrades?: number; netPnl?: number; winRate?: number | null };
    edgeScore?: { score?: number | null };
    trades?: Array<{ symbol: string; direction: string; status: string; netPnl: number }>;
  } | null;

  let reflectionText = `Journal snapshot: ${j?.metrics?.closedTrades ?? 0} closed trades, Net P&L $${(j?.metrics?.netPnl ?? 0).toFixed(2)}, Win Rate ${j?.metrics?.winRate != null ? `${(j.metrics.winRate * 100).toFixed(1)}%` : "n/a"}, Edge Score v2=${j?.edgeScore?.score ?? "pending"}. Keep risking <=1% per setup and adhere to OCO TP/SL brackets.`;
  if (!isClosed() && settings.provider !== "local-quant") {
    const turn = await runLlmWithTools({
      settings,
      systemInstruction: "You are a strict quantitative trading coach. Give one 2-sentence actionable playbook rule based on the trader's journal metrics.",
      prompt: `Review these auto-synced journal metrics and recent trades: ${JSON.stringify({ metrics: j?.metrics, edgeScore: j?.edgeScore, recentTrades: (j?.trades ?? []).slice(0, 6) })}`,
      tools: [],
      liveManager: live,
      multimodal: { includeAudioOutput: false },
    });
    if (turn.text.trim()) reflectionText = turn.text.trim().slice(0, 420);
  }
  return reflectionText;
}
