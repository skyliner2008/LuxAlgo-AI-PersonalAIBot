/**
 * Settings initialization/patching and Stage 1 Market Analyst delegate helpers
 * extracted from `orchestrator.ts` (Wave 69, Cycle 405) to keep
 * `MultiAgentOrchestrator` concise (`< 700` lines) with zero API changes.
 */
import type { NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  type GeminiLiveSessionManager,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  sanitizeGeminiLiveModel,
} from "./live-engine.js";
import {
  buildMarketAnalystFallbackSummary,
  buildMarketAnalystPrompt,
  parseLlmBiasJson,
} from "./orchestrator-prompts.js";
import { buildTrailingStopPlan } from "./orchestrator-risk.js";
import { computeHtfBiasFromEmas, evaluateQuantRegimeSignal } from "./regime-scoring.js";
import { runLlmWithTools, sanitizeGeminiModel } from "./router.js";
import type {
  AgentMemoryNote,
  AgentStageTrace,
  LlmSettings,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export function initAgentSchema(db: NodeSqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_memory (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      category TEXT NOT NULL,
      symbol TEXT,
      content TEXT NOT NULL,
      source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      started_at TEXT NOT NULL,
      symbol TEXT NOT NULL,
      final_action TEXT NOT NULL,
      json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_runs_started ON agent_runs(started_at DESC);
  `);
}

export function loadInitialAgentSettings(db: NodeSqliteDatabase, env: NodeJS.ProcessEnv): LlmSettings {
  const defaultGeminiKey = env.GEMINI_API_KEY ?? "";
  const { model: defaultModel } = sanitizeGeminiModel(env.GEMINI_MODEL ?? "gemini-helium");
  const { model: defaultLiveModel } = sanitizeGeminiLiveModel(env.GEMINI_LIVE_MODEL ?? "gemini-live-1");

  const savedSettings = db.prepare("SELECT value FROM agent_kv WHERE key = ?").get<{ value: string }>("settings");
  const parsed = savedSettings ? (JSON.parse(savedSettings.value) as Partial<LlmSettings>) : {};
  const effectiveGeminiKey = parsed.geminiApiKey || defaultGeminiKey;
  const { model: cleanLiveModel } = sanitizeGeminiLiveModel(parsed.liveModel ?? defaultLiveModel);
  const effectiveTransport = resolveEffectiveLiveTransport(cleanLiveModel, parsed.liveTransport ?? "live-interactions");

  return {
    provider: parsed.provider ?? (effectiveGeminiKey ? "gemini-live" : "local-quant"),
    geminiApiKey: effectiveGeminiKey,
    geminiModel: sanitizeGeminiModel(parsed.geminiModel ?? defaultModel).model,
    liveModel: cleanLiveModel,
    liveTransport: effectiveTransport,
    liveVoice: parsed.liveVoice || "Fola",
    liveThinkingLevel: normalizeLiveThinkingLevel(cleanLiveModel, parsed.liveThinkingLevel ?? "minimal"),
    liveOutputMode: parsed.liveOutputMode ?? "text+audio",
    liveTpmLimit: parsed.liveTpmLimit && parsed.liveTpmLimit >= 5_000 ? parsed.liveTpmLimit : 65_000,
    realtimePulseEnabled: Boolean(parsed.realtimePulseEnabled ?? false),
    realtimePulseIntervalSec: Math.max(5, Math.min(300, parsed.realtimePulseIntervalSec ?? 15)),
    openaiBaseUrl: parsed.openaiBaseUrl ?? (env.OLLAMA_BASE_URL || "http://localhost:11434/v1"),
    openaiApiKey: parsed.openaiApiKey ?? (env.OPENAI_API_KEY || ""),
    openaiModel: parsed.openaiModel ?? "llama3.2",
    temperature: parsed.temperature ?? 0.2,
    maxToolRounds: parsed.maxToolRounds ?? 5,
    minConfidenceToTrade: parsed.minConfidenceToTrade ?? 60,
    autoReflectOnClose: parsed.autoReflectOnClose ?? true,
  };
}

export function mergeAgentSettingsPatch(prev: LlmSettings, patch: Partial<LlmSettings>): LlmSettings {
  const nextGeminiKey =
    patch.geminiApiKey !== undefined && !patch.geminiApiKey.startsWith("••••")
      ? patch.geminiApiKey.trim()
      : prev.geminiApiKey;
  const nextOpenAiKey =
    patch.openaiApiKey !== undefined && !patch.openaiApiKey.startsWith("••••")
      ? patch.openaiApiKey.trim()
      : prev.openaiApiKey;

  const { model: cleanModel } = sanitizeGeminiModel(patch.geminiModel ?? prev.geminiModel);
  const { model: cleanLiveModel } = sanitizeGeminiLiveModel(patch.liveModel ?? prev.liveModel);
  const cleanTransport = resolveEffectiveLiveTransport(cleanLiveModel, patch.liveTransport ?? prev.liveTransport);
  const cleanThinking = normalizeLiveThinkingLevel(cleanLiveModel, patch.liveThinkingLevel ?? prev.liveThinkingLevel);
  const cleanTpm = Math.max(5_000, Math.round(patch.liveTpmLimit ?? prev.liveTpmLimit));
  const cleanInterval = Math.max(5, Math.min(300, Math.round(patch.realtimePulseIntervalSec ?? prev.realtimePulseIntervalSec)));

  const next: LlmSettings = {
    ...prev,
    ...patch,
    geminiApiKey: nextGeminiKey,
    openaiApiKey: nextOpenAiKey,
    geminiModel: cleanModel,
    liveModel: cleanLiveModel,
    liveTransport: cleanTransport,
    liveThinkingLevel: cleanThinking,
    liveTpmLimit: cleanTpm,
    realtimePulseIntervalSec: cleanInterval,
  };

  if (patch.geminiApiKey && !patch.geminiApiKey.startsWith("••••") && nextGeminiKey && !patch.provider && next.provider === "local-quant") {
    next.provider = "gemini-live";
  }
  return next;
}

export interface LiveRiskMarketContext {
  timeframe?: string;
  quoteTimestampMs?: number | null;
  signalTimestampMs?: number | null;
  bid?: number | null;
  ask?: number | null;
  spreadBps?: number | null;
  openPrice?: number | null;
  prevClose?: number | null;
  rollingBarDollarVolumeUsd?: number | null;
  baselineAtrs?: readonly number[] | null;
  baselineSpreadsBps?: readonly number[] | null;
  realizedAnnualVolPct?: number | null;
  fillLatencyMs?: number | null;
  fundingRateBpsPer8h?: number | null;
  topOfBookDepthUsd?: number | null;
  expectedHoldHours?: number | null;
}

export interface Stage1MarketAnalystOutput {
  stage: AgentStageTrace;
  bias: "long" | "short" | "neutral";
  confidence: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  atrValue: number;
  trailingPlan: ReturnType<typeof buildTrailingStopPlan>;
  providerUsed: string;
  modelUsed: string;
  tokensUsed: number;
  analystSummary: string;
  marketContext: LiveRiskMarketContext;
}

export async function runStage1MarketAnalyst(params: {
  symbol: string;
  settings: LlmSettings;
  liveManager: GeminiLiveSessionManager;
  getTools: () => ToolSpec[];
  memoryNotes: AgentMemoryNote[];
  invokeTool: (name: string, args: Record<string, unknown>) => Promise<{ trace: ToolCallTrace; data: unknown }>;
  chartImageBase64?: string;
  htfBias?: "long" | "short" | "neutral" | null;
}): Promise<Stage1MarketAnalystOutput> {
  const { symbol, settings, liveManager, getTools, memoryNotes, invokeTool } = params;
  const analystTools: ToolCallTrace[] = [];
  const [mktRes, pineRes, edgeRes, whaleRes, trkRes, tvRes] = await Promise.all([
    invokeTool("market_get_snapshot", { symbol }),
    invokeTool("pine_run_strategy", { symbol }),
    invokeTool("edge_symbol_snapshot", { symbol }),
    invokeTool("whale_symbol_summary", { symbol }),
    invokeTool("trackers_symbol_summary", { symbol }),
    invokeTool("tradingview_get_ta", { symbol }),
  ]);
  analystTools.push(mktRes.trace, pineRes.trace, edgeRes.trace, whaleRes.trace, trkRes.trace, tvRes.trace);

  const mkt = mktRes.data as {
    price?: number;
    change24hPct?: number;
    timeframe?: string;
    bid?: number | null;
    ask?: number | null;
    spreadBps?: number | null;
    quoteTimestampMs?: number | null;
    latestBar?: { open?: number; close?: number; volume?: number; time?: number } | null;
    previousBar?: { close?: number } | null;
  } | null;
  const pine = pineRes.data as {
    strategyId?: string;
    latestSignal?: { action: "buy" | "sell"; price: number; message: string } | null;
    strategy?: { netProfit?: number; winRatePct?: number; profitFactor?: number | null } | null;
  } | null;
  const edge = edgeRes.data as { edges?: Array<{ title: string; rate: number | null; n: number; status: string }> } | null;
  const whale = whaleRes.data as {
    resolvedUnderlying?: string;
    gex?: { totalGex?: number; zeroGamma?: number | null } | null;
    topEvents?: Array<{ kind: string; side: string; premium: number; score: { total: number } }>;
  } | null;
  const tv = tvRes.data as {
    close?: number;
    rating?: string;
    rsi?: number | null;
    macd?: number | null;
    adx?: number | null;
    atr?: number | null;
    ema20?: number | null;
    ema50?: number | null;
    ema200?: number | null;
  } | null;

  const currentPrice = mkt?.price ?? pine?.latestSignal?.price ?? 100;
  const orbEdge = edge?.edges?.find((e) => e.title.includes("ORB"));
  const whaleMatchesSymbol = Boolean(whale?.resolvedUnderlying) && whale!.resolvedUnderlying!.toUpperCase() === symbol.toUpperCase();
  const bullWhales = whaleMatchesSymbol ? (whale?.topEvents ?? []).filter((e) => e.side === "buy").length : 0;
  const bearWhales = whaleMatchesSymbol ? (whale?.topEvents ?? []).filter((e) => e.side === "sell").length : 0;
  const derivedHtfBias =
    params.htfBias ??
    computeHtfBiasFromEmas(tv?.close ?? currentPrice, tv?.ema50, tv?.ema200) ??
    computeHtfBiasFromEmas(tv?.close ?? currentPrice, tv?.ema20, tv?.ema50);
  const regimeEval = evaluateQuantRegimeSignal({
    pineAction: pine?.latestSignal?.action ?? null,
    tvRating: tv?.rating ?? null,
    tvRsi: tv?.rsi ?? null,
    tvAdx: tv?.adx ?? null,
    orbRate: orbEdge?.rate ?? null,
    orbN: orbEdge?.n ?? null,
    whaleMatchesSymbol,
    bullWhales,
    bearWhales,
    htfBias: derivedHtfBias,
  });

  let bias: "long" | "short" | "neutral" = regimeEval.bias;
  let confidence = regimeEval.confidence;
  let providerUsed = "local-quant";
  let modelUsed = "deterministic-quant-v1";
  let tokensUsed = 0;
  let analystSummary = buildMarketAnalystFallbackSummary({
    symbol,
    currentPrice,
    bias,
    confidence,
    pineStrategyId: pine?.strategyId,
    pineMessage: pine?.latestSignal?.message,
    tvRating: tv?.rating,
    tvRsi: tv?.rsi,
    orbEdge,
    whaleMatchesSymbol,
    whaleUnderlying: whale?.resolvedUnderlying,
    bullWhales,
    bearWhales,
  });
  let analystThoughts: string[] = [
    `Loaded ${memoryNotes.length} Playbook/Reflection memory notes.`,
    `Synthesized PineTS + TradingView TA + edge-stats + whale-options + market-trackers signals.`,
  ];

  if (settings.provider !== "local-quant") {
    const llmPrompt = buildMarketAnalystPrompt({
      symbol,
      currentPrice,
      memoryNotes,
      pineLatestSignal: pine?.latestSignal,
      pineStrategy: pine?.strategy,
      tv,
      edges: edge?.edges ?? [],
      whaleUnderlying: whale?.resolvedUnderlying,
      whaleGex: whale?.gex,
      whaleTopEvents: whale?.topEvents ?? [],
      trackersData: trkRes.data,
    });
    const turn = await runLlmWithTools({
      settings,
      systemInstruction: "You are a disciplined quantitative trading analyst. Respond with compact valid JSON only.",
      prompt: llmPrompt,
      tools: settings.provider === "gemini-live" ? getTools() : [],
      liveManager,
      multimodal: {
        text: llmPrompt,
        includeAudioOutput: false,
        ...(params.chartImageBase64
          ? { images: [{ dataB64: params.chartImageBase64, mimeType: "image/jpeg", label: "chart" }] }
          : {}),
      },
    });
    providerUsed = turn.providerUsed;
    modelUsed = turn.modelUsed;
    if (typeof turn.tokensUsed === "number" && Number.isFinite(turn.tokensUsed) && turn.tokensUsed > 0) {
      tokensUsed = Math.round(turn.tokensUsed);
    }
    if (turn.toolCalls.length > 0) analystTools.push(...turn.toolCalls);
    if (turn.thoughts.length > 0) analystThoughts = [...analystThoughts, ...turn.thoughts];
    if (turn.text) {
      const parsed = parseLlmBiasJson(turn.text, 360);
      if (parsed.bias) bias = parsed.bias;
      if (parsed.confidence !== undefined) confidence = parsed.confidence;
      if (parsed.rationale) analystSummary = `Bias: ${bias.toUpperCase()} (${confidence}%) — ${parsed.rationale}`;
      else if (parsed.fallbackText) analystSummary = parsed.fallbackText;
    }
  }

  const stopLoss = Number((bias === "long" ? currentPrice * (1 - 0.015) : currentPrice * (1 + 0.015)).toFixed(2));
  const takeProfit = Number((bias === "long" ? currentPrice * (1 + 0.03) : currentPrice * (1 - 0.03)).toFixed(2));
  const atrValue = typeof tv?.atr === "number" && Number.isFinite(tv.atr) && tv.atr > 0 ? tv.atr : currentPrice * 0.01;
  const trailingPlan = buildTrailingStopPlan({ bias, currentPrice, stopLoss, atrValue });
  const rawBarTs = typeof mkt?.latestBar?.time === "number" && Number.isFinite(mkt.latestBar.time) && mkt.latestBar.time > 0
    ? (mkt.latestBar.time < 1e12 ? mkt.latestBar.time * 1000 : mkt.latestBar.time)
    : null;
  const barDollarVol =
    typeof mkt?.latestBar?.close === "number" && Number.isFinite(mkt.latestBar.close) && mkt.latestBar.close > 0 &&
    typeof mkt?.latestBar?.volume === "number" && Number.isFinite(mkt.latestBar.volume) && mkt.latestBar.volume > 0
      ? mkt.latestBar.close * mkt.latestBar.volume
      : null;
  const resolvedQuoteTs =
    typeof mkt?.quoteTimestampMs === "number" && Number.isFinite(mkt.quoteTimestampMs) && mkt.quoteTimestampMs > 0
      ? mkt.quoteTimestampMs
      : rawBarTs;
  const marketContext: LiveRiskMarketContext = {
    timeframe: mkt?.timeframe ?? "15m",
    quoteTimestampMs: resolvedQuoteTs,
    signalTimestampMs: resolvedQuoteTs,
    bid: typeof mkt?.bid === "number" && Number.isFinite(mkt.bid) && mkt.bid > 0 ? mkt.bid : null,
    ask: typeof mkt?.ask === "number" && Number.isFinite(mkt.ask) && mkt.ask > 0 ? mkt.ask : null,
    spreadBps: typeof mkt?.spreadBps === "number" && Number.isFinite(mkt.spreadBps) && mkt.spreadBps >= 0 ? mkt.spreadBps : null,
    openPrice: typeof mkt?.latestBar?.open === "number" && Number.isFinite(mkt.latestBar.open) && mkt.latestBar.open > 0 ? mkt.latestBar.open : null,
    prevClose: typeof mkt?.previousBar?.close === "number" && Number.isFinite(mkt.previousBar.close) && mkt.previousBar.close > 0 ? mkt.previousBar.close : null,
    rollingBarDollarVolumeUsd: barDollarVol,
  };

  return {
    stage: {
      role: "analyst",
      title: "1. Market Analyst Agent",
      status: "ok",
      summary: analystSummary,
      thoughts: analystThoughts,
      toolCalls: analystTools,
      data: { bias, confidence, currentPrice, stopLoss, takeProfit, htfBias: derivedHtfBias, htfAlignment: regimeEval.htfAlignment, trailingPlan },
    },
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
    marketContext,
  };
}
