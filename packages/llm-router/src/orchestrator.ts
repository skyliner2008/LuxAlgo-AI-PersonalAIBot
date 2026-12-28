import { randomUUID } from "node:crypto";
import { openSqlite, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  GeminiLiveSessionManager,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  sanitizeGeminiLiveModel,
} from "./live-engine.js";
import { runLlmWithTools, sanitizeGeminiModel } from "./router.js";
import { computeHtfBiasFromEmas, evaluateQuantRegimeSignal } from "./regime-scoring.js";
import { findSupersededMemoryIds, rankAgentMemories } from "./memory-policy.js";
import {
  buildLiveSystemInstructionText,
  buildLocalQuantChatReply,
  buildMarketAnalystFallbackSummary,
  buildMarketAnalystPrompt,
  buildRealtimePulseFallbackSummary,
  buildRealtimePulsePrompt,
  parseLlmBiasJson,
} from "./orchestrator-prompts.js";
import { buildTrailingStopPlan, evaluateStage2RiskOfficer, executeStage3Order } from "./orchestrator-risk.js";
import type {
  AgentMemoryNote,
  AgentRunRecord,
  AgentStageTrace,
  ChatMessageRecord,
  LiveInsightRecord,
  LiveSessionStatus,
  LlmSettings,
  MultimodalTurnInput,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export interface OrchestratorContext {
  getTools: () => ToolSpec[];
  getActiveSymbol: () => string;
  getAutonomyMode: () => "full-auto" | "co-pilot" | "paused";
  isKillSwitchOn: () => boolean;
  onDecisionMark?: (mark: {
    symbol: string;
    price: number;
    action: "buy" | "sell" | "close" | "skip" | "blocked";
    title: string;
    summary: string;
    source: "agent";
  }) => void;
  onRunComplete?: (record: AgentRunRecord) => void;
  onLiveInsight?: (insight: LiveInsightRecord) => void;
  onLiveStatusChange?: (status: LiveSessionStatus) => void;
}

export class MultiAgentOrchestrator {
  readonly live: GeminiLiveSessionManager;
  private readonly db: NodeSqliteDatabase;
  private readonly ctx: OrchestratorContext;
  private settings: LlmSettings;
  private readonly recentRuns: AgentRunRecord[] = [];
  private readonly chatHistory: ChatMessageRecord[] = [];
  private readonly liveInsights: LiveInsightRecord[] = [];
  private pulseTimer: ReturnType<typeof setTimeout> | null = null;
  private pulseInFlight = false;
  private pulseCount = 0;
  private lastPulseAt: string | null = null;
  private lastPulseSymbol: string | null = null;
  private closed = false;

  constructor(options: { dbPath: string; ctx: OrchestratorContext; env?: NodeJS.ProcessEnv }) {
    this.ctx = options.ctx;
    this.db = openSqlite(options.dbPath);
    this.db.exec(`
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

    const env = options.env ?? process.env;
    const defaultGeminiKey = env.GEMINI_API_KEY ?? "";
    const { model: defaultModel } = sanitizeGeminiModel(env.GEMINI_MODEL ?? "gemini-helium");
    const { model: defaultLiveModel } = sanitizeGeminiLiveModel(env.GEMINI_LIVE_MODEL ?? "gemini-live-1");

    const savedSettings = this.db.prepare("SELECT value FROM agent_kv WHERE key = ?").get<{ value: string }>("settings");
    const parsed = savedSettings ? (JSON.parse(savedSettings.value) as Partial<LlmSettings>) : {};
    const effectiveGeminiKey = parsed.geminiApiKey || defaultGeminiKey;
    const { model: cleanLiveModel } = sanitizeGeminiLiveModel(parsed.liveModel ?? defaultLiveModel);
    const effectiveTransport = resolveEffectiveLiveTransport(cleanLiveModel, parsed.liveTransport ?? "live-interactions");

    this.settings = {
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

    this.live = new GeminiLiveSessionManager({
      tpmLimit: this.settings.liveTpmLimit,
      getTools: () => this.ctx.getTools(),
      onStatusChange: (st) => this.ctx.onLiveStatusChange?.(st),
    });

    const storedRuns = this.db
      .prepare("SELECT json FROM agent_runs ORDER BY started_at DESC LIMIT 30")
      .all<{ json: string }>();
    for (const r of storedRuns.reverse()) {
      try {
        this.recentRuns.push(JSON.parse(r.json) as AgentRunRecord);
      } catch {
        // skip corrupt row
      }
    }

    if (this.listMemory().length === 0) {
      this.addMemory({
        category: "playbook",
        content:
          "Always verify statistical edge (edge-stats Wilson 95% CI, N >= 30) and prop-firm-sim RuleState drawdown headroom before authorizing Full-Auto entries.",
        source: "coach",
      });
    }

    if (this.settings.realtimePulseEnabled) {
      this.scheduleNextPulse(3_000);
    }
  }

  getSettings(maskSecrets = true): LlmSettings & { hasGeminiKey: boolean; hasOpenAiKey: boolean } {
    return {
      ...this.settings,
      geminiApiKey: maskSecrets && this.settings.geminiApiKey ? "••••••••" + this.settings.geminiApiKey.slice(-4) : this.settings.geminiApiKey,
      openaiApiKey: maskSecrets && this.settings.openaiApiKey ? "••••••••" + this.settings.openaiApiKey.slice(-4) : this.settings.openaiApiKey,
      hasGeminiKey: Boolean(this.settings.geminiApiKey.trim()),
      hasOpenAiKey: Boolean(this.settings.openaiApiKey.trim()),
    };
  }

  updateSettings(patch: Partial<LlmSettings>): ReturnType<MultiAgentOrchestrator["getSettings"]> {
    const nextGeminiKey =
      patch.geminiApiKey !== undefined && !patch.geminiApiKey.startsWith("••••")
        ? patch.geminiApiKey.trim()
        : this.settings.geminiApiKey;
    const nextOpenAiKey =
      patch.openaiApiKey !== undefined && !patch.openaiApiKey.startsWith("••••")
        ? patch.openaiApiKey.trim()
        : this.settings.openaiApiKey;

    const { model: cleanModel } = sanitizeGeminiModel(patch.geminiModel ?? this.settings.geminiModel);
    const { model: cleanLiveModel } = sanitizeGeminiLiveModel(patch.liveModel ?? this.settings.liveModel);
    const cleanTransport = resolveEffectiveLiveTransport(cleanLiveModel, patch.liveTransport ?? this.settings.liveTransport);
    const cleanThinking = normalizeLiveThinkingLevel(cleanLiveModel, patch.liveThinkingLevel ?? this.settings.liveThinkingLevel);
    const cleanTpm = Math.max(5_000, Math.round(patch.liveTpmLimit ?? this.settings.liveTpmLimit));
    const cleanInterval = Math.max(5, Math.min(300, Math.round(patch.realtimePulseIntervalSec ?? this.settings.realtimePulseIntervalSec)));

    this.settings = {
      ...this.settings,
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

    if (patch.geminiApiKey && !patch.geminiApiKey.startsWith("••••") && nextGeminiKey && !patch.provider && this.settings.provider === "local-quant") {
      this.settings.provider = "gemini-live";
    }

    this.live.tpm.setLimitTpm(this.settings.liveTpmLimit);
    this.syncPulseLoopState();

    this.db
      .prepare("INSERT INTO agent_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("settings", JSON.stringify(this.settings));

    this.ctx.onLiveStatusChange?.(this.getLiveStatus());
    return this.getSettings(true);
  }

  getLiveStatus(): LiveSessionStatus {
    this.live.setPulseMeta({
      enabled: this.settings.realtimePulseEnabled,
      intervalSec: this.settings.realtimePulseIntervalSec,
      running: this.pulseInFlight,
      pulseCount: this.pulseCount,
      lastPulseAt: this.lastPulseAt,
      lastSymbol: this.lastPulseSymbol,
    });
    return this.live.getStatus(this.settings);
  }

  listLiveInsights(): LiveInsightRecord[] {
    return this.liveInsights.slice().reverse();
  }

  private buildLiveSystemInstruction(lang: "en" | "th" = "en"): string {
    const symbol = this.ctx.getActiveSymbol();
    return buildLiveSystemInstructionText({
      symbol,
      autonomyMode: this.ctx.getAutonomyMode(),
      killSwitchOn: this.ctx.isKillSwitchOn(),
      memoryNotes: this.recallMemoryForPrompt(symbol, 6),
      lang,
    });
  }

  async connectLive(lang: "en" | "th" = "en"): Promise<LiveSessionStatus> {
    return this.live.ensureConnected(this.settings, this.buildLiveSystemInstruction(lang), lang);
  }

  async disconnectLive(): Promise<LiveSessionStatus> {
    await this.live.disconnect();
    return this.getLiveStatus();
  }

  async createBrowserWebRtcSession(params?: { lang?: "en" | "th"; modelOverride?: string }) {
    const lang = params?.lang ?? "en";
    return this.live.createBrowserWebRtcSession({
      settings: this.settings,
      systemInstruction: this.buildLiveSystemInstruction(lang),
      lang,
      modelOverride: params?.modelOverride,
    });
  }

  async executeToolByName(name: string, args: Record<string, unknown>): Promise<{ trace: ToolCallTrace; data: unknown }> {
    return this.invokeTool(name, args);
  }

  setRealtimePulse(options: { enabled?: boolean; intervalSec?: number }): LiveSessionStatus {
    const patch: Partial<LlmSettings> = {};
    if (options.enabled !== undefined) patch.realtimePulseEnabled = Boolean(options.enabled);
    if (options.intervalSec !== undefined) {
      patch.realtimePulseIntervalSec = Math.max(5, Math.min(300, Math.round(options.intervalSec)));
    }
    this.updateSettings(patch);
    return this.getLiveStatus();
  }

  private syncPulseLoopState(): void {
    if (this.pulseTimer) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    if (this.settings.realtimePulseEnabled) {
      const tpmStatus = this.live.tpm.getStatus(this.settings.realtimePulseIntervalSec);
      this.scheduleNextPulse(tpmStatus.recommendedPulseIntervalSec * 1000);
    }
  }

  private scheduleNextPulse(delayMs: number): void {
    if (this.pulseTimer) clearTimeout(this.pulseTimer);
    if (!this.settings.realtimePulseEnabled) return;
    this.pulseTimer = setTimeout(() => {
      this.pulseTimer = null;
      void this.runRealtimePulse({ trigger: "scheduled-pulse" }).finally(() => {
        if (this.settings.realtimePulseEnabled) {
          const tpmStatus = this.live.tpm.getStatus(this.settings.realtimePulseIntervalSec);
          this.scheduleNextPulse(Math.max(5_000, tpmStatus.recommendedPulseIntervalSec * 1000));
        }
      });
    }, Math.max(2_000, delayMs));
  }

  async runRealtimePulse(params?: {
    symbol?: string;
    trigger?: string;
    lang?: "en" | "th";
    chartImageBase64?: string;
    includeAudioOutput?: boolean;
  }): Promise<LiveInsightRecord> {
    if (this.pulseInFlight) {
      const latest = this.liveInsights[this.liveInsights.length - 1];
      if (latest) return latest;
    }

    this.pulseInFlight = true;
    const symbol = (params?.symbol ?? this.ctx.getActiveSymbol()).toUpperCase();
    this.lastPulseSymbol = symbol;
    this.ctx.onLiveStatusChange?.(this.getLiveStatus());

    try {
      const [mktRes, pineRes, tvRes, riskRes] = await Promise.all([
        this.invokeTool("market_get_snapshot", { symbol }),
        this.invokeTool("pine_run_strategy", { symbol }),
        this.invokeTool("tradingview_get_ta", { symbol }),
        this.invokeTool("risk_get_state", {}),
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
        lang: params?.lang,
      });
      let tokensUsed = 0;
      let audioWavBase64: string | undefined;

      if (this.settings.provider !== "local-quant" && this.settings.geminiApiKey.trim()) {
        const tpmSnap = this.live.tpm.getStatus(this.settings.realtimePulseIntervalSec);
        const compactPrompt = buildRealtimePulsePrompt({
          symbol,
          price,
          change24hPct: mkt?.change24hPct,
          trigger: params?.trigger,
          compactMode: tpmSnap.compactMode,
          tpmUtilizationPct: tpmSnap.utilizationPct,
          pineStrategyId: pine?.strategyId,
          pineLatestSignal: pine?.latestSignal,
          tv,
          dailyHeadroom: risk?.hud?.dailyHeadroom,
          maxHeadroom: risk?.hud?.maxHeadroom,
          hasChartImage: Boolean(params?.chartImageBase64),
          lang: params?.lang,
        });
        const turn = await runLlmWithTools({
          settings: this.settings,
          systemInstruction: this.buildLiveSystemInstruction(params?.lang ?? "en"),
          prompt: compactPrompt,
          tools: tpmSnap.compactMode ? [] : this.ctx.getTools(),
          liveManager: this.live,
          multimodal: {
            text: compactPrompt,
            lang: params?.lang ?? "en",
            includeAudioOutput: Boolean(params?.includeAudioOutput),
            ...(params?.chartImageBase64
              ? { images: [{ dataB64: params.chartImageBase64, mimeType: "image/jpeg", label: "vela-chart" }] }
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
        confidence >= this.settings.minConfidenceToTrade &&
        this.ctx.getAutonomyMode() === "full-auto" &&
        !this.ctx.isKillSwitchOn() &&
        params?.trigger !== "manual-pulse-readonly"
      ) {
        const run = await this.runCycle({ symbol, trigger: `live-pulse:${providerUsed}` });
        triggeredAgentAction = run.finalAction;
      }

      this.pulseCount += 1;
      this.lastPulseAt = new Date().toISOString();
      const tpmAfter = this.live.tpm.getStatus(this.settings.realtimePulseIntervalSec);
      const insight: LiveInsightRecord = {
        id: randomUUID(),
        at: this.lastPulseAt,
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
      this.liveInsights.push(insight);
      if (this.liveInsights.length > 30) this.liveInsights.shift();
      this.ctx.onLiveInsight?.(insight);
      this.ctx.onLiveStatusChange?.(this.getLiveStatus());
      return insight;
    } finally {
      this.pulseInFlight = false;
      this.ctx.onLiveStatusChange?.(this.getLiveStatus());
    }
  }

  listMemory(): AgentMemoryNote[] {
    const rows = this.db
      .prepare("SELECT * FROM agent_memory ORDER BY created_at DESC LIMIT 50")
      .all<{
        id: string;
        created_at: string;
        category: AgentMemoryNote["category"];
        symbol: string | null;
        content: string;
        source: AgentMemoryNote["source"];
      }>();
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      category: r.category,
      ...(r.symbol ? { symbol: r.symbol } : {}),
      content: r.content,
      source: r.source,
    }));
  }

  recallMemoryForPrompt(symbol?: string, limit = 6, nowMs = Date.now()): AgentMemoryNote[] {
    return rankAgentMemories(this.listMemory(), { symbol, nowMs, limit }).map((r) => r.note);
  }

  addMemory(note: Omit<AgentMemoryNote, "id" | "createdAt">): AgentMemoryNote {
    const entry: AgentMemoryNote = { id: randomUUID(), createdAt: new Date().toISOString(), ...note };
    for (const oldId of findSupersededMemoryIds(entry, this.listMemory())) {
      this.db.prepare("DELETE FROM agent_memory WHERE id = ?").run(oldId);
    }
    this.db
      .prepare("INSERT INTO agent_memory (id, created_at, category, symbol, content, source) VALUES (?, ?, ?, ?, ?, ?)")
      .run(entry.id, entry.createdAt, entry.category, entry.symbol ?? null, entry.content, entry.source);
    return entry;
  }

  deleteMemory(id: string): void {
    this.db.prepare("DELETE FROM agent_memory WHERE id = ?").run(id);
  }

  listRuns(): AgentRunRecord[] {
    return this.recentRuns.slice().reverse();
  }

  getChatHistory(): ChatMessageRecord[] {
    return this.chatHistory.slice(-40);
  }

  clearChat(): void {
    this.chatHistory.length = 0;
  }

  private saveRun(record: AgentRunRecord): void {
    this.recentRuns.push(record);
    if (this.recentRuns.length > 40) this.recentRuns.shift();
    this.db
      .prepare("INSERT OR REPLACE INTO agent_runs (id, started_at, symbol, final_action, json) VALUES (?, ?, ?, ?, ?)")
      .run(record.id, record.startedAt, record.symbol, record.finalAction, JSON.stringify(record));
    this.ctx.onRunComplete?.(record);
  }

  private async invokeTool(name: string, args: Record<string, unknown>): Promise<{ trace: ToolCallTrace; data: unknown }> {
    const tool = this.ctx.getTools().find((t) => t.name === name);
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

  /** Executes the 4-Agent Autonomous Cycle: Analyst -> Risk Officer -> Execution -> Reflection Coach. */
  async runCycle(params?: {
    symbol?: string;
    trigger?: string;
    forceExecuteInCoPilot?: boolean;
    chartImageBase64?: string;
    htfBias?: "long" | "short" | "neutral" | null;
  }): Promise<AgentRunRecord> {
    const startedAt = new Date().toISOString();
    const symbol = (params?.symbol ?? this.ctx.getActiveSymbol()).toUpperCase();
    const trigger = params?.trigger ?? "manual-cycle";
    const stages: AgentStageTrace[] = [];

    // ── STAGE 1: MARKET ANALYST AGENT ──────────────────────────────────────────
    const analystTools: ToolCallTrace[] = [];
    const [mktRes, pineRes, edgeRes, whaleRes, trkRes, tvRes] = await Promise.all([
      this.invokeTool("market_get_snapshot", { symbol }),
      this.invokeTool("pine_run_strategy", { symbol }),
      this.invokeTool("edge_symbol_snapshot", { symbol }),
      this.invokeTool("whale_symbol_summary", { symbol }),
      this.invokeTool("trackers_symbol_summary", { symbol }),
      this.invokeTool("tradingview_get_ta", { symbol }),
    ]);
    analystTools.push(mktRes.trace, pineRes.trace, edgeRes.trace, whaleRes.trace, trkRes.trace, tvRes.trace);

    const mkt = mktRes.data as { price?: number; change24hPct?: number } | null;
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
    const memoryNotes = this.recallMemoryForPrompt(symbol, 6);
    const currentPrice = mkt?.price ?? pine?.latestSignal?.price ?? 100;
    const orbEdge = edge?.edges?.find((e) => e.title.includes("ORB"));
    const whaleMatchesSymbol = Boolean(whale?.resolvedUnderlying) && whale!.resolvedUnderlying!.toUpperCase() === symbol.toUpperCase();
    const bullWhales = whaleMatchesSymbol ? (whale?.topEvents ?? []).filter((e) => e.side === "buy").length : 0;
    const bearWhales = whaleMatchesSymbol ? (whale?.topEvents ?? []).filter((e) => e.side === "sell").length : 0;
    const derivedHtfBias =
      params?.htfBias ??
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

    if (this.settings.provider !== "local-quant") {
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
        settings: this.settings,
        systemInstruction: "You are a disciplined quantitative trading analyst. Respond with compact valid JSON only.",
        prompt: llmPrompt,
        tools: this.settings.provider === "gemini-live" ? this.ctx.getTools() : [],
        liveManager: this.live,
        multimodal: {
          text: llmPrompt,
          includeAudioOutput: false,
          ...(params?.chartImageBase64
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

    stages.push({
      role: "analyst",
      title: "1. Market Analyst Agent",
      status: "ok",
      summary: analystSummary,
      thoughts: analystThoughts,
      toolCalls: analystTools,
      data: { bias, confidence, currentPrice, stopLoss, takeProfit, htfBias: derivedHtfBias, htfAlignment: regimeEval.htfAlignment, trailingPlan },
    });

    // ── STAGE 2: RISK OFFICER AGENT ────────────────────────────────────────────
    const riskOut = await evaluateStage2RiskOfficer({
      symbol,
      bias,
      confidence,
      currentPrice,
      stopLoss,
      takeProfit,
      atrValue,
      trailingPlan,
      minConfidenceToTrade: this.settings.minConfidenceToTrade,
      killSwitchOn: this.ctx.isKillSwitchOn(),
      invokeTool: (name, args) => this.invokeTool(name, args),
    });
    stages.push(riskOut.stage);

    // ── STAGE 3: EXECUTION AGENT ───────────────────────────────────────────────
    const execOut = await executeStage3Order({
      symbol,
      bias,
      currentPrice,
      stopLoss,
      takeProfit,
      proposedQty: riskOut.proposedQty,
      riskApproved: riskOut.riskApproved,
      riskReasons: riskOut.riskReasons,
      analystSummary,
      providerUsed,
      autonomy: this.ctx.getAutonomyMode(),
      forceExecuteInCoPilot: params?.forceExecuteInCoPilot,
      invokeTool: (name, args) => this.invokeTool(name, args),
      onDecisionMark: this.ctx.onDecisionMark,
    });
    stages.push(execOut.stage);
    const { finalAction, orderSummary } = execOut;

    // ── STAGE 4: REFLECTION COACH AGENT ────────────────────────────────────────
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

    const record: AgentRunRecord = {
      id: randomUUID(),
      startedAt,
      finishedAt: new Date().toISOString(),
      trigger,
      symbol,
      providerUsed,
      modelUsed,
      stages,
      finalAction,
      ...(orderSummary ? { orderSummary } : {}),
      ...(tokensUsed > 0 ? { tokensUsed } : {}),
    };
    this.saveRun(record);
    return record;
  }

  async runReflection(symbol?: string): Promise<AgentMemoryNote> {
    const cleanSymbol = symbol ? symbol.toUpperCase() : undefined;
    if (this.closed) {
      return {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        category: "reflection",
        ...(cleanSymbol ? { symbol: cleanSymbol } : {}),
        content: "Skipped reflection during shutdown.",
        source: "coach",
      };
    }
    const jRes = await this.invokeTool("journal_get_overview", {});
    const j = jRes.data as {
      metrics?: { closedTrades?: number; netPnl?: number; winRate?: number | null };
      edgeScore?: { score?: number | null };
      trades?: Array<{ symbol: string; direction: string; status: string; netPnl: number }>;
    } | null;

    let reflectionText = `Journal snapshot: ${j?.metrics?.closedTrades ?? 0} closed trades, Net P&L $${(j?.metrics?.netPnl ?? 0).toFixed(2)}, Win Rate ${j?.metrics?.winRate != null ? `${(j.metrics.winRate * 100).toFixed(1)}%` : "n/a"}, Edge Score v2=${j?.edgeScore?.score ?? "pending"}. Keep risking <=1% per setup and adhere to OCO TP/SL brackets.`;
    if (!this.closed && this.settings.provider !== "local-quant") {
      const turn = await runLlmWithTools({
        settings: this.settings,
        systemInstruction: "You are a strict quantitative trading coach. Give one 2-sentence actionable playbook rule based on the trader's journal metrics.",
        prompt: `Review these auto-synced journal metrics and recent trades: ${JSON.stringify({ metrics: j?.metrics, edgeScore: j?.edgeScore, recentTrades: (j?.trades ?? []).slice(0, 6) })}`,
        tools: [],
        liveManager: this.live,
        multimodal: { includeAudioOutput: false },
      });
      if (turn.text.trim()) reflectionText = turn.text.trim().slice(0, 420);
    }
    if (this.closed) {
      return {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        category: "reflection",
        ...(cleanSymbol ? { symbol: cleanSymbol } : {}),
        content: reflectionText,
        source: "coach",
      };
    }
    return this.addMemory({ category: "reflection", ...(cleanSymbol ? { symbol: cleanSymbol } : {}), content: reflectionText, source: "coach" });
  }

  async chat(userMessage: string, lang?: "en" | "th", multimodal?: MultimodalTurnInput): Promise<ChatMessageRecord> {
    const cleanText =
      (userMessage || "").trim() ||
      (multimodal?.audioBase64 ? "[Voice Query]" : multimodal?.images?.length ? "[Analyze attached chart/image]" : multimodal?.videoFrameBase64 ? "[Analyze live video frame]" : "");
    const isThai = lang === "th" || /[\u0E00-\u0E7F]/.test(cleanText);

    const attachments: Array<"image" | "audio" | "video" | "chart"> = [];
    if (multimodal?.images?.length) {
      for (const img of multimodal.images) attachments.push(img.label === "vela-chart" ? "chart" : "image");
    }
    if (multimodal?.audioBase64) attachments.push("audio");
    if (multimodal?.videoFrameBase64) attachments.push("video");

    this.chatHistory.push({
      id: randomUUID(),
      role: "user",
      content: cleanText,
      createdAt: new Date().toISOString(),
      ...(attachments.length > 0 ? { attachments } : {}),
    });

    const turn = await runLlmWithTools({
      settings: this.settings,
      systemInstruction: this.buildLiveSystemInstruction(isThai ? "th" : "en"),
      prompt: cleanText,
      tools: this.ctx.getTools(),
      liveManager: this.live,
      multimodal: { ...multimodal, text: cleanText, lang: isThai ? "th" : "en" },
    });

    const toolCalls = [...turn.toolCalls];
    const replyText =
      turn.text ||
      (await buildLocalQuantChatReply({
        cleanText,
        symbol: this.ctx.getActiveSymbol(),
        isThai,
        attachments,
        fallbackReason: turn.fallbackReason,
        invokeTool: (name, args) => this.invokeTool(name, args),
        getLiveStatus: () => this.getLiveStatus(),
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
    this.chatHistory.push(assistantRec);
    return assistantRec;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.pulseTimer) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    void this.live.disconnect();
    this.db.close();
  }
}
