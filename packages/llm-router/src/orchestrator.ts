import { randomUUID } from "node:crypto";
import { openSqlite, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  GeminiLiveSessionManager,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  sanitizeGeminiLiveModel,
} from "./live-engine.js";
import { runLlmWithTools, sanitizeGeminiModel } from "./router.js";
import {
  computeDynamicStopUpdate,
  computeHtfBiasFromEmas,
  computeVolatilityScaleFactor,
  countConsecutiveLosses,
  evaluateCircuitBreaker,
  evaluatePortfolioCorrelationGuard,
  evaluateQuantRegimeSignal,
  resolveAssetSlippageBps,
  resolveBaselineAtrPct,
} from "./regime-scoring.js";
import { findSupersededMemoryIds, rankAgentMemories } from "./memory-policy.js";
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

    // Seed initial playbook memory on first launch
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

    // Auto-switch to gemini-live (Real-Time Multimodal default) if user just entered a key while still on local-quant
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
    const memory = this.recallMemoryForPrompt(symbol, 6)
      .map((m) => `- [${m.category}] ${m.content}`)
      .join("\n");
    return [
      `You are the LuxAlgo-AI Real-Time Multimodal Trading Brain powered by Gemini Live.`,
      `Active chart symbol: ${symbol} | Autonomy Mode: ${this.ctx.getAutonomyMode()} | Kill Switch: ${this.ctx.isKillSwitchOn() ? "ACTIVE" : "OFF"}.`,
      `You have Function Calling access to ALL 9 LuxAlgo engines + live TradingView data: Vela chart state, PineTS strategy runner, edge-stats DuckDB conditional probabilities, whale-options GEX/sweeps, market-trackers public disclosures, prop-firm-sim Monte Carlo & RuleState Risk Gate, trade-relay execution & 9 guardrails, broker-sdk, and trade-journal Edge Score v2.`,
      `You accept text, chart/image snapshots, audio voice queries, and video/screen frames, and reply with crisp, actionable quantitative analysis (never fabricate prices or tool results; call tools when needed).`,
      lang === "th"
        ? `Respond clearly and concisely in natural Thai (ภาษาไทย) unless asked for JSON.`
        : `Respond clearly and concisely in English unless the user speaks Thai (in which case reply in natural Thai).`,
      memory ? `Active Playbook Memory:\n${memory}` : "",
    ]
      .filter(Boolean)
      .join("\n");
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

  /**
   * High-Frequency Real-Time Market Analyzer Pulse:
   *  - Runs frequently (default 15s, adaptively paced inside Free-Tier 65,000 TPM)
   *  - Reuses the single persistent Gemini Live session (avoiding RPM/RPD session churn)
   *  - Accepts optional live Vela chart snapshot / video frame for multimodal visual reading
   *  - Broadcasts LiveInsightRecord over WebSocket and optionally hands high-conviction signals to 4-Agent pipeline!
   */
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
      // Gather ultra-compact live telemetry across Market + PineTS + TradingView TA + Risk Gate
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
      let summary =
        params?.lang === "th"
          ? `[ชีพจรเรียลไทม์] ${symbol} @$${price.toFixed(2)} (${mkt?.change24hPct ?? 0}%) • PineTS: ${pine?.latestSignal?.action?.toUpperCase() ?? "NEUTRAL"} • TradingView: ${tv?.rating ?? "—"} (RSI ${tv?.rsi ?? "—"}) • วงเงินเสี่ยงรายวันเหลือ $${(risk?.hud?.dailyHeadroom ?? 0).toLocaleString()}`
          : `[Realtime Pulse] ${symbol} @$${price.toFixed(2)} (${mkt?.change24hPct ?? 0}%) • PineTS: ${pine?.latestSignal?.action?.toUpperCase() ?? "NEUTRAL"} • TradingView: ${tv?.rating ?? "—"} (RSI ${tv?.rsi ?? "—"}) • Daily Risk Headroom $${(risk?.hud?.dailyHeadroom ?? 0).toLocaleString()}`;
      let tokensUsed = 0;
      let audioWavBase64: string | undefined;

      // Route through Gemini Live (or configured LLM) with strict 65,000 TPM Governor protection
      if (this.settings.provider !== "local-quant" && this.settings.geminiApiKey.trim()) {
        const tpmSnap = this.live.tpm.getStatus(this.settings.realtimePulseIntervalSec);
        const compactPrompt = tpmSnap.compactMode
          ? `LIVE PULSE (COMPACT TPM ${tpmSnap.utilizationPct}%): ${symbol} @$${price.toFixed(2)} (${mkt?.change24hPct ?? 0}%), Pine=${pine?.latestSignal?.action ?? "none"}, TV=${tv?.rating ?? "n/a"} RSI=${tv?.rsi ?? "n/a"}, DailyHeadroom=$${risk?.hud?.dailyHeadroom ?? 0}. Return compact JSON ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"summary":"1 concise sentence"}`
          : [
              `REAL-TIME HIGH-FREQUENCY MARKET PULSE (${params?.trigger ?? "live"}) for ${symbol} @ $${price.toFixed(2)} (${mkt?.change24hPct ?? 0}%):`,
              `- PineTS (${pine?.strategyId ?? "default"}): ${JSON.stringify(pine?.latestSignal ?? null)}`,
              `- TradingView Live TA: rating=${tv?.rating ?? "n/a"}, RSI=${tv?.rsi ?? "n/a"}, MACD=${tv?.macd ?? "n/a"}, EMA20=${tv?.ema20 ?? "n/a"}, EMA50=${tv?.ema50 ?? "n/a"}`,
              `- Prop Risk Gate Headroom: Daily=$${risk?.hud?.dailyHeadroom ?? 0}, MaxDD=$${risk?.hud?.maxHeadroom ?? 0}`,
              params?.chartImageBase64 ? `- Live Vela chart image attached — incorporate visual price structure / S&R.` : "",
              `You may call additional tools if needed. Respond with compact JSON ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"summary":"concise 1-2 sentence real-time desk alert${params?.lang === "th" ? " in Thai" : ""}"}`,
            ]
              .filter(Boolean)
              .join("\n");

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
          const match = turn.text.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              const j = JSON.parse(match[0]) as { bias?: string; confidence?: number; summary?: string };
              if (j.bias === "long" || j.bias === "short" || j.bias === "neutral") bias = j.bias;
              if (typeof j.confidence === "number") confidence = Math.min(99, Math.max(0, Math.round(j.confidence)));
              if (j.summary) summary = j.summary;
            } catch {
              summary = turn.text.slice(0, 320);
            }
          } else {
            summary = turn.text.slice(0, 320);
          }
        }
      }

      // If in Full-Auto and high-conviction directional signal, trigger the full 4-Agent Risk-Gated Pipeline!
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
    const entry: AgentMemoryNote = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...note,
    };
    const supersededIds = findSupersededMemoryIds(entry, this.listMemory());
    for (const oldId of supersededIds) {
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
        trace: {
          id: randomUUID(),
          name,
          args,
          resultPreview: msg,
          durationMs: Number((performance.now() - t0).toFixed(1)),
          ok: false,
        },
        data: null,
      };
    }
  }

  /**
   * Executes the full 4-Agent Autonomous Cycle:
   * 1. Market Analyst (PineTS + edge-stats + whale-options + market-trackers + TradingView TA + Memory + Gemini Live!)
   * 2. Risk Officer (Deterministic prop-firm-sim-core RuleState Hard Gate)
   * 3. Execution Agent (trade-relay 9 Guardrails -> Persistent Simulator / Broker)
   * 4. Reflection Coach (journal-core Edge Score v2 -> Agent Playbook Memory)
   */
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
    const whaleMatchesSymbol =
      Boolean(whale?.resolvedUnderlying) &&
      whale!.resolvedUnderlying!.toUpperCase() === symbol.toUpperCase();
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
    let analystSummary =
      `Bias: ${bias.toUpperCase()} (${confidence}% confidence) on ${symbol} @ $${currentPrice.toFixed(2)}. ` +
      `PineTS (${pine?.strategyId ?? "default"}): ${pine?.latestSignal?.message ?? "no active signal"}. ` +
      `TradingView TA: ${tv?.rating ?? "n/a"} (RSI ${tv?.rsi ?? "—"}). ` +
      `Edge-Stats ORB: ${orbEdge?.rate !== null && orbEdge?.rate !== undefined ? `${(orbEdge.rate * 100).toFixed(1)}% (N=${orbEdge.n})` : "n/a"}. ` +
      (whaleMatchesSymbol
        ? `Whale Flow (${whale?.resolvedUnderlying}): ${bullWhales} bullish vs ${bearWhales} bearish prints.`
        : `Whale Flow: n/a for ${symbol} (options data covers US equities/ETFs).`);
    let analystThoughts: string[] = [
      `Loaded ${memoryNotes.length} Playbook/Reflection memory notes.`,
      `Synthesized PineTS + TradingView TA + edge-stats + whale-options + market-trackers signals.`,
    ];

    // If Gemini Live, Gemini Interactions, or OpenAI-compatible is configured, let the live AI synthesize!
    if (this.settings.provider !== "local-quant") {
      const llmPrompt = [
        `You are the Market Analyst Agent inside LuxAlgo-AI Terminal evaluating ${symbol} (current price $${currentPrice.toFixed(2)}).`,
        `Memory notes: ${JSON.stringify(memoryNotes.map((m) => `[${m.category}] ${m.content}`))}`,
        `Evidence gathered from all 9 LuxAlgo engines + TradingView:`,
        `- PineTS: ${JSON.stringify(pine?.latestSignal ?? null)} | Strategy: ${JSON.stringify(pine?.strategy ?? null)}`,
        `- TradingView Live TA: ${JSON.stringify(tv ?? null)}`,
        `- Edge-Stats: ${JSON.stringify((edge?.edges ?? []).slice(0, 4))}`,
        `- Whale Options (${whale?.resolvedUnderlying}): GEX=${JSON.stringify(whale?.gex ?? null)}, top=${JSON.stringify((whale?.topEvents ?? []).slice(0, 4))}`,
        `- Market Trackers: ${JSON.stringify(trkRes.data ?? null).slice(0, 500)}`,
        `Return a concise JSON block ONLY: {"bias":"long"|"short"|"neutral","confidence":0-100,"rationale":"2 sentence quant thesis"}`,
      ].join("\n");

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
        const match = turn.text.match(/\{[\s\S]*\}/);
        if (match) {
          try {
            const j = JSON.parse(match[0]) as { bias?: string; confidence?: number; rationale?: string };
            if (j.bias === "long" || j.bias === "short" || j.bias === "neutral") bias = j.bias;
            if (typeof j.confidence === "number") confidence = Math.min(99, Math.max(0, Math.round(j.confidence)));
            if (j.rationale) analystSummary = `Bias: ${bias.toUpperCase()} (${confidence}%) — ${j.rationale}`;
          } catch {
            analystSummary = turn.text.slice(0, 360);
          }
        }
      }
    }

    const slPct = 0.015;
    const tpPct = 0.03;
    const stopLoss = Number((bias === "long" ? currentPrice * (1 - slPct) : currentPrice * (1 + slPct)).toFixed(2));
    const takeProfit = Number((bias === "long" ? currentPrice * (1 + tpPct) : currentPrice * (1 - tpPct)).toFixed(2));
    const atrValue = typeof tv?.atr === "number" && Number.isFinite(tv.atr) && tv.atr > 0 ? tv.atr : currentPrice * 0.01;
    const bePreview =
      bias === "neutral"
        ? null
        : computeDynamicStopUpdate({
            side: bias,
            entryPrice: currentPrice,
            currentPrice: bias === "long" ? currentPrice + atrValue : currentPrice - atrValue,
            currentStopLoss: stopLoss,
            atrValue,
          });
    const trailingPlan =
      bias === "neutral"
        ? null
        : {
            atrValue: Number(atrValue.toFixed(4)),
            breakevenTriggerPrice: Number((bias === "long" ? currentPrice + atrValue : currentPrice - atrValue).toFixed(2)),
            trailTriggerPrice: Number((bias === "long" ? currentPrice + atrValue * 1.5 : currentPrice - atrValue * 1.5).toFixed(2)),
            trailDistanceUsd: Number((atrValue * 1.2).toFixed(4)),
            breakevenStopPreview: bePreview?.nextStopLoss !== null && bePreview?.nextStopLoss !== undefined ? Number(bePreview.nextStopLoss.toFixed(2)) : null,
          };

    stages.push({
      role: "analyst",
      title: "1. Market Analyst Agent",
      status: "ok",
      summary: analystSummary,
      thoughts: analystThoughts,
      toolCalls: analystTools,
      data: {
        bias,
        confidence,
        currentPrice,
        stopLoss,
        takeProfit,
        htfBias: derivedHtfBias,
        htfAlignment: regimeEval.htfAlignment,
        trailingPlan,
      },
    });

    // ── STAGE 2: RISK OFFICER AGENT (Deterministic prop-firm-sim RuleState Gate) ──
    const riskTools: ToolCallTrace[] = [];
    const execSnapRes = await this.invokeTool("execution_get_snapshot", {});
    riskTools.push(execSnapRes.trace);
    const execSnap = execSnapRes.data as {
      equity?: { equity?: number };
      positions?: Array<{
        symbol: string;
        quantity: number;
        marketValue?: number;
        currentPrice?: number;
        averageEntryPrice?: number;
      }>;
      guardrails?: {
        maxPositionSize?: number | { notional?: number; quantity?: number };
        unlimitedPositionSize?: boolean;
      };
      status?: { guardrails?: { maxPositionSize?: number | { notional?: number; quantity?: number } } };
    } | null;
    const equity = execSnap?.equity?.equity ?? 100_000;
    const rawMaxPos = execSnap?.guardrails?.maxPositionSize ?? execSnap?.status?.guardrails?.maxPositionSize;
    const isUnlimitedPos = Boolean(execSnap?.guardrails?.unlimitedPositionSize);
    const configuredNotionalCap =
      typeof rawMaxPos === "number" ? rawMaxPos : typeof rawMaxPos?.notional === "number" ? rawMaxPos.notional : undefined;
    const configuredQtyCap =
      typeof rawMaxPos === "object" && rawMaxPos !== null && typeof rawMaxPos.quantity === "number"
        ? rawMaxPos.quantity
        : undefined;
    const maxPosNotional = isUnlimitedPos
      ? Infinity
      : configuredNotionalCap !== undefined && configuredNotionalCap > 0
        ? configuredNotionalCap
        : 20_000;
    const maxPosQty = isUnlimitedPos
      ? Infinity
      : configuredQtyCap !== undefined && configuredQtyCap > 0
        ? configuredQtyCap
        : Infinity;
    const riskBudgetUsd = Number((equity * 0.0075).toFixed(2)); // Conservative 0.75% risk per trade
    const stopDist = Math.max(0.01, Math.abs(currentPrice - stopLoss));
    const qtyByRisk = riskBudgetUsd / stopDist;
    const qtyByNotionalCap = Number.isFinite(maxPosNotional)
      ? (maxPosNotional * 0.92) / Math.max(0.01, currentPrice)
      : Infinity;
    const qtyByQtyCap = Number.isFinite(maxPosQty) ? maxPosQty * 0.92 : Infinity;
    const atrPctForSizing = currentPrice > 0 ? (atrValue / currentPrice) * 100 : 0;
    const baselineAtrPct = resolveBaselineAtrPct(symbol);
    const volScale = computeVolatilityScaleFactor({ atrPct: atrPctForSizing, baselineAtrPct });
    const assetSlippageBps = resolveAssetSlippageBps(symbol);
    const rawQty = Math.min(qtyByRisk, qtyByNotionalCap, qtyByQtyCap) * volScale;
    const qtyDecimals = symbol.endsWith("USDT") ? 4 : 2;
    const qtyScale = 10 ** qtyDecimals;
    const proposedQty =
      Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty * qtyScale + 1e-12) / qtyScale : 0;
    const proposedNotionalUsd = Number((proposedQty * currentPrice).toFixed(2));
    const estimatedStopLossUsd = Number((proposedQty * stopDist).toFixed(2));

    const gateRes = await this.invokeTool("risk_check_pretrade", { estimatedStopLossUsd });
    riskTools.push(gateRes.trace);
    const gate = gateRes.data as { approved?: boolean; reasons?: string[]; dailyHeadroom?: number; maxHeadroom?: number } | null;
    const coachRes = await this.invokeTool("journal_get_overview", {});
    const j = coachRes.data as {
      metrics?: { closedTrades?: number; netPnl?: number; winRate?: number | null };
      edgeScore?: { score?: number | null };
      recentTrades?: Array<{ status?: string; closedAt?: string; netPnl?: number }>;
    } | null;

    let riskApproved = Boolean(gate?.approved);
    const riskReasons: string[] = [...(gate?.reasons ?? [])];

    const closedRecent = (j?.recentTrades ?? []).filter((t) => t.status !== "open" && typeof t.netPnl === "number");
    const consecLosses = countConsecutiveLosses(closedRecent.map((t) => t.netPnl as number));
    const latestLossMs = closedRecent.find((t) => (t.netPnl ?? 0) < -1e-9)?.closedAt
      ? Date.parse(closedRecent.find((t) => (t.netPnl ?? 0) < -1e-9)!.closedAt!)
      : 0;
    const breaker = evaluateCircuitBreaker({
      equity,
      dailyStartEquity: equity + Math.max(0, 5_000 - (gate?.dailyHeadroom ?? 5_000)),
      dailyLossLimitUsd: 5_000,
      consecutiveLosses: consecLosses,
      maxConsecutiveLosses: 3,
      lastLossAtMs: Number.isFinite(latestLossMs) ? latestLossMs : 0,
      nowMs: Date.now(),
      cooldownMs: 30 * 60_000,
    });
    if (breaker.blocked && breaker.reason === "CONSECUTIVE_LOSS_COOLDOWN") {
      riskApproved = false;
      riskReasons.unshift(
        `Consecutive-loss circuit breaker active (${consecLosses} losses, cooldown ${Math.ceil(breaker.cooldownRemainingMs / 60_000)}m remaining).`,
      );
    }

    const existingPos = (execSnap?.positions ?? []).find(
      (p) => p.symbol.toUpperCase() === symbol.toUpperCase() && Math.abs(p.quantity) > 1e-6,
    );
    const sameSideExisting = Boolean(
      existingPos && ((bias === "long" && existingPos.quantity > 0) || (bias === "short" && existingPos.quantity < 0)),
    );
    if (sameSideExisting && existingPos) {
      riskApproved = false;
      riskReasons.unshift(
        `Already holding ${existingPos.quantity > 0 ? "LONG" : "SHORT"} ${Math.abs(existingPos.quantity)} ${symbol} — avoiding duplicate position stacking.`,
      );
    }

    const corrGuard =
      bias === "neutral"
        ? null
        : evaluatePortfolioCorrelationGuard({
            equity,
            symbol,
            side: bias,
            proposedNotionalUsd,
            positions: (execSnap?.positions ?? [])
              .filter((p) => Math.abs(p.quantity) > 1e-6)
              .map((p) => ({
                symbol: p.symbol,
                side: p.quantity >= 0 ? ("long" as const) : ("short" as const),
                notionalUsd:
                  typeof p.marketValue === "number" && Number.isFinite(p.marketValue)
                    ? Math.abs(p.marketValue)
                    : Math.abs(p.quantity * (p.currentPrice ?? p.averageEntryPrice ?? 0)),
              })),
          });
    if (corrGuard && !corrGuard.allowed && !sameSideExisting) {
      riskApproved = false;
      if (corrGuard.reason === "PORTFOLIO_GROSS_EXPOSURE_CAP") {
        riskReasons.unshift(
          `Portfolio gross exposure $${corrGuard.projectedGrossExposureUsd.toFixed(0)} exceeds $${corrGuard.maxGrossExposureUsd.toFixed(0)} cap.`,
        );
      } else if (corrGuard.reason === "CORRELATED_EXPOSURE_CAP") {
        riskReasons.unshift(
          `Correlated ${corrGuard.targetCluster} ${bias.toUpperCase()} exposure $${corrGuard.projectedClusterExposureUsd.toFixed(0)} exceeds $${corrGuard.maxClusterExposureUsd.toFixed(0)} cap.`,
        );
      } else {
        riskReasons.unshift(
          `Already holding ${corrGuard.sameSideClusterPositions} correlated ${corrGuard.targetCluster} ${bias.toUpperCase()} position(s) — avoiding stacked cluster risk.`,
        );
      }
    }

    if (bias === "neutral") {
      riskApproved = false;
      riskReasons.unshift("Analyst bias is NEUTRAL — no directional edge to risk capital.");
    } else if (confidence < this.settings.minConfidenceToTrade) {
      riskApproved = false;
      riskReasons.unshift(
        `Analyst confidence (${confidence}%) below minimum threshold (${this.settings.minConfidenceToTrade}%).`,
      );
    } else if (proposedQty <= 0) {
      riskApproved = false;
      riskReasons.unshift(
        `Position size cap (${Number.isFinite(maxPosNotional) ? `$${maxPosNotional.toLocaleString()}` : "qty cap"}) leaves zero allowable quantity for ${symbol} @ $${currentPrice.toFixed(2)}.`,
      );
    }
    if (this.ctx.isKillSwitchOn()) {
      riskApproved = false;
      riskReasons.unshift("Master Kill Switch is ACTIVE.");
    }

    stages.push({
      role: "risk-officer",
      title: "2. Risk Officer Agent (RuleState Gate)",
      status: riskApproved ? "ok" : "blocked",
      summary: riskApproved
        ? `APPROVED ${bias.toUpperCase()} ${proposedQty} ${symbol} (Notional $${proposedNotionalUsd.toLocaleString()}, Est. Risk $${estimatedStopLossUsd.toFixed(2)}, Daily Headroom $${(gate?.dailyHeadroom ?? 0).toLocaleString()}).`
        : `BLOCKED: ${riskReasons.join(" | ")}`,
      thoughts: [
        `Proposed bracket: Entry ~$${currentPrice.toFixed(2)} | SL $${stopLoss} | TP $${takeProfit} (2:1 R:R)${trailingPlan ? ` | ATR BE@${trailingPlan.breakevenTriggerPrice} Trail@${trailingPlan.trailTriggerPrice}` : ""}.`,
        `Checked deterministic prop-firm-sim-core RuleState floors (cap: ${Number.isFinite(maxPosNotional) ? `$${maxPosNotional.toLocaleString()}` : "unlimited"}).`,
      ],
      toolCalls: riskTools,
      data: {
        riskApproved,
        proposedQty,
        proposedNotionalUsd,
        equity,
        riskBudgetUsd,
        maxPosNotional: Number.isFinite(maxPosNotional) ? maxPosNotional : null,
        estimatedStopLossUsd,
        stopLoss,
        takeProfit,
        volScale: Number(volScale.toFixed(4)),
        assetSlippageBps,
        ...(corrGuard
          ? {
              correlationCluster: corrGuard.targetCluster,
              correlationReason: corrGuard.reason,
              grossExposureUsd: Number(corrGuard.projectedGrossExposureUsd.toFixed(2)),
              maxGrossExposureUsd: Number.isFinite(corrGuard.maxGrossExposureUsd)
                ? Number(corrGuard.maxGrossExposureUsd.toFixed(2))
                : null,
              clusterExposureUsd: Number(corrGuard.projectedClusterExposureUsd.toFixed(2)),
              maxClusterExposureUsd: Number.isFinite(corrGuard.maxClusterExposureUsd)
                ? Number(corrGuard.maxClusterExposureUsd.toFixed(2))
                : null,
            }
          : {}),
        reasons: riskReasons,
      },
    });

    // ── STAGE 3: EXECUTION AGENT (trade-relay 9 Guardrails) ─────────────────────
    const execTools: ToolCallTrace[] = [];
    const autonomy = this.ctx.getAutonomyMode();
    let finalAction: AgentRunRecord["finalAction"] = "hold";
    let orderSummary: string | undefined;

    if (!riskApproved) {
      finalAction = bias === "neutral" ? "hold" : "blocked";
      stages.push({
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `No order submitted (${finalAction.toUpperCase()}).`,
        thoughts: ["Respecting Risk Officer Hard Gate verdict."],
        toolCalls: [],
      });
      this.ctx.onDecisionMark?.({
        symbol,
        price: currentPrice,
        action: bias === "neutral" ? "skip" : "blocked",
        title: `AGENT ${finalAction.toUpperCase()} ${symbol}`,
        summary: riskReasons[0] ?? analystSummary,
        source: "agent",
      });
    } else if (autonomy !== "full-auto" && !params?.forceExecuteInCoPilot) {
      finalAction = "proposed";
      orderSummary = `PROPOSED ${bias.toUpperCase()} ${proposedQty} ${symbol} @ ~$${currentPrice.toFixed(2)} (SL $${stopLoss} / TP $${takeProfit})`;
      stages.push({
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `${orderSummary} — Autonomy is ${autonomy.toUpperCase()} (switch to FULL-AUTO or approve to execute).`,
        thoughts: ["Order held for human approval because Autonomy Mode != full-auto."],
        toolCalls: [],
      });
      this.ctx.onDecisionMark?.({
        symbol,
        price: currentPrice,
        action: "skip",
        title: `AGENT PROPOSAL: ${bias.toUpperCase()} ${symbol}`,
        summary: orderSummary,
        source: "agent",
      });
    } else {
      const action = bias === "long" ? "buy" : "sell";
      const orderRes = await this.invokeTool("execution_place_order", {
        action,
        symbol,
        quantity: proposedQty,
        orderType: "market",
        stopLoss,
        takeProfit,
        price: currentPrice,
        source: `agent:${providerUsed}`,
      });
      execTools.push(orderRes.trace);
      const ordOut = orderRes.data as {
        ok?: boolean;
        signalRecord?: { status?: string; error?: string; rejectReason?: string; guardrailFailed?: string };
      } | null;
      const executed = Boolean(ordOut?.ok);
      finalAction = executed ? "executed" : "blocked";
      orderSummary = executed
        ? `EXECUTED ${action.toUpperCase()} ${proposedQty} ${symbol} @ $${currentPrice.toFixed(2)} (OCO SL $${stopLoss} / TP $${takeProfit})`
        : `trade-relay rejected: ${ordOut?.signalRecord?.rejectReason ?? ordOut?.signalRecord?.error ?? ordOut?.signalRecord?.guardrailFailed ?? ordOut?.signalRecord?.status ?? "guardrail"}`;

      stages.push({
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: executed ? "ok" : "blocked",
        summary: orderSummary,
        thoughts: ["Routed through all 9 trade-relay safety guardrails into Persistent Simulator."],
        toolCalls: execTools,
        data: ordOut,
      });
    }

    // ── STAGE 4: REFLECTION COACH AGENT (journal-core Edge Score v2) ───────────
    const closedCount = j?.metrics?.closedTrades ?? 0;
    const coachSummary =
      closedCount > 0
        ? `Journal tracks ${closedCount} closed trade(s), Net P&L $${(j?.metrics?.netPnl ?? 0).toFixed(2)}, Edge Score v2: ${j?.edgeScore?.score ?? "unlocking at 5 trades"}.`
        : "No closed trades yet — Coach standing by to critique and update Playbook Memory on trade close.";

    stages.push({
      role: "reflection-coach",
      title: "4. Reflection Coach Agent (Journal Memory)",
      status: "ok",
      summary: coachSummary,
      thoughts: ["Synced latest Journal Edge Score v2 & closed round-trip metrics."],
      toolCalls: [coachRes.trace],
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

  /**
   * Post-trade Reflection Coach triggered when trades close or requested manually.
   */
  async runReflection(symbol?: string): Promise<AgentMemoryNote> {
    const jRes = await this.invokeTool("journal_get_overview", {});
    const j = jRes.data as {
      metrics?: { closedTrades?: number; wins?: number; losses?: number; netPnl?: number; winRate?: number | null; profitFactor?: number | null };
      edgeScore?: { score?: number | null };
      trades?: Array<{ symbol: string; direction: string; status: string; netPnl: number }>;
    } | null;

    let reflectionText = `Journal snapshot: ${j?.metrics?.closedTrades ?? 0} closed trades, Net P&L $${(j?.metrics?.netPnl ?? 0).toFixed(2)}, Win Rate ${j?.metrics?.winRate != null ? `${(j.metrics.winRate * 100).toFixed(1)}%` : "n/a"}, Edge Score v2=${j?.edgeScore?.score ?? "pending"}. Keep risking <=1% per setup and adhere to OCO TP/SL brackets.`;

    if (this.settings.provider !== "local-quant") {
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

    return this.addMemory({
      category: "reflection",
      ...(symbol ? { symbol: symbol.toUpperCase() } : {}),
      content: reflectionText,
      source: "coach",
    });
  }

  /**
   * Interactive Global AI Command Drawer Chat — full Multimodal (Text, Images/Chart, Audio, Video Frame)
   * + 26-tool Function Calling + Playable Audio Output via Gemini Live!
   */
  async chat(userMessage: string, lang?: "en" | "th", multimodal?: MultimodalTurnInput): Promise<ChatMessageRecord> {
    const cleanText = (userMessage || "").trim() || (multimodal?.audioBase64 ? "[Voice Query]" : multimodal?.images?.length ? "[Analyze attached chart/image]" : multimodal?.videoFrameBase64 ? "[Analyze live video frame]" : "");
    const isThai = lang === "th" || /[\u0E00-\u0E7F]/.test(cleanText);

    const attachments: Array<"image" | "audio" | "video" | "chart"> = [];
    if (multimodal?.images?.length) {
      for (const img of multimodal.images) {
        attachments.push(img.label === "vela-chart" ? "chart" : "image");
      }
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
    this.chatHistory.push(userRec);

    const symbol = this.ctx.getActiveSymbol();
    const systemInstruction = this.buildLiveSystemInstruction(isThai ? "th" : "en");
    const tools = this.ctx.getTools();

    const turn = await runLlmWithTools({
      settings: this.settings,
      systemInstruction,
      prompt: cleanText,
      tools,
      liveManager: this.live,
      multimodal: {
        ...multimodal,
        text: cleanText,
        lang: isThai ? "th" : "en",
      },
    });

    let replyText = turn.text;
    const toolCalls = [...turn.toolCalls];
    const thoughts = [...turn.thoughts];

    // Rich deterministic tool-powered response when in Local Quant Mode (or TPM fallback!)
    if (!replyText) {
      const lower = cleanText.toLowerCase();
      const gathered: string[] = [];

      if (lower.includes("tpm") || lower.includes("live") || lower.includes("โควต้า") || lower.includes("ความเร็ว")) {
        const st = this.getLiveStatus();
        gathered.push(
          isThai
            ? `**สถานะ Gemini Live & งบ 65,000 TPM:** โมเดล **${st.model}** (${st.transport}) • ใช้ไป **${st.tpm.usedTpm.toLocaleString()} / ${st.tpm.limitTpm.toLocaleString()} TPM** (${st.tpm.utilizationPct}%) • โหมดประหยัด: **${st.tpm.compactMode ? "เปิด" : "ปกติ"}** • Real-Time Pulse: **${st.realtimePulse.enabled ? `เปิดทุก ${st.realtimePulse.effectiveIntervalSec} วิ` : "ปิด"}**`
            : `**Gemini Live & 65K TPM Status:** Model **${st.model}** (${st.transport}) • Used **${st.tpm.usedTpm.toLocaleString()} / ${st.tpm.limitTpm.toLocaleString()} TPM** (${st.tpm.utilizationPct}%) • Compact Mode: **${st.tpm.compactMode ? "ON" : "Normal"}** • Real-Time Pulse: **${st.realtimePulse.enabled ? `ON (${st.realtimePulse.effectiveIntervalSec}s)` : "OFF"}**`,
        );
      }

      if (lower.includes("tradingview") || lower.includes("rsi") || lower.includes("macd") || lower.includes("ema") || lower.includes("เทคนิค") || lower.includes("หุ้นไทย") || lower.includes("ทอง")) {
        const r = await this.invokeTool("tradingview_get_ta", { symbol });
        toolCalls.push(r.trace);
        const tv = r.data as {
          symbol?: string;
          close?: number;
          changePct?: number | null;
          rsi?: number | null;
          macd?: number | null;
          ema20?: number | null;
          ema50?: number | null;
          rating?: string;
        } | null;
        if (tv?.close !== undefined) {
          gathered.push(
            isThai
              ? `**TradingView TA (${tv.symbol ?? symbol}):** ราคา **$${tv.close}** (${tv.changePct ?? 0}%), สัญญาณรวม **${tv.rating ?? "NEUTRAL"}**, RSI(14) **${tv.rsi ?? "—"}**, MACD **${tv.macd ?? "—"}**, EMA20 **${tv.ema20 ?? "—"}**, EMA50 **${tv.ema50 ?? "—"}**.`
              : `**TradingView TA (${tv.symbol ?? symbol}):** Price **$${tv.close}** (${tv.changePct ?? 0}%), Rating **${tv.rating ?? "NEUTRAL"}**, RSI(14) **${tv.rsi ?? "—"}**, MACD **${tv.macd ?? "—"}**, EMA20 **${tv.ema20 ?? "—"}**, EMA50 **${tv.ema50 ?? "—"}**.`,
          );
        }
      }

      if (lower.includes("journal") || lower.includes("edge score") || lower.includes("พอร์ต") || lower.includes("สถิติ") || lower.includes("ผลการเทรด")) {
        const r = await this.invokeTool("journal_get_overview", {});
        toolCalls.push(r.trace);
        const j = r.data as { metrics?: { totalTrades?: number; closedTrades?: number; netPnl?: number; winRate?: number | null }; edgeScore?: { score?: number | null } } | null;
        gathered.push(
          `**Journal & Edge Score v2:** ${j?.metrics?.closedTrades ?? 0} closed / ${j?.metrics?.totalTrades ?? 0} total trades, Net P&L **$${(j?.metrics?.netPnl ?? 0).toFixed(2)}**, Win Rate **${j?.metrics?.winRate != null ? `${(j.metrics.winRate * 100).toFixed(1)}%` : "—"}**, Edge Score v2: **${j?.edgeScore?.score ?? "need 5 closed trades"}**.`,
        );
      }

      if (lower.includes("whale") || lower.includes("gex") || lower.includes("option") || lower.includes("ออปชัน")) {
        const r = await this.invokeTool("whale_symbol_summary", { symbol });
        toolCalls.push(r.trace);
        const w = r.data as {
          resolvedUnderlying?: string;
          gex?: { totalGex?: number; zeroGamma?: { level: number } | number | null };
          topEvents?: Array<{ kind: string; side: string; premium: number; score: { total: number } }>;
        } | null;
        const zgVal =
          w?.gex?.zeroGamma && typeof w.gex.zeroGamma === "object"
            ? w.gex.zeroGamma.level
            : typeof w?.gex?.zeroGamma === "number"
              ? w.gex.zeroGamma
              : null;
        gathered.push(
          `**Whale Options (${w?.resolvedUnderlying ?? symbol}):** Total GEX **$${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M**, Zero-Gamma **${zgVal != null ? `$${zgVal.toFixed(2)}` : "n/a"}**, Top flow events: **${w?.topEvents?.length ?? 0}** (highest score: **${w?.topEvents?.[0]?.score?.total?.toFixed(0) ?? "—"}**).`,
        );
      }

      if (lower.includes("congress") || lower.includes("insider") || lower.includes("fed") || lower.includes("tracker") || lower.includes("ข่าว")) {
        const r = await this.invokeTool("trackers_symbol_summary", { symbol });
        toolCalls.push(r.trace);
        const t = r.data as { congress?: unknown[]; insiders?: unknown[]; contracts?: unknown[]; fed?: unknown[] } | null;
        gathered.push(
          `**Market Trackers (${symbol}):** Congress filings **${t?.congress?.length ?? 0}**, SEC Form 4 Insiders **${t?.insiders?.length ?? 0}**, Gov Contracts **${t?.contracts?.length ?? 0}**, Fed Comms **${t?.fed?.length ?? 0}**.`,
        );
      }

      if (lower.includes("risk") || lower.includes("monte") || lower.includes("drawdown") || lower.includes("ความเสี่ยง")) {
        const r = await this.invokeTool("risk_get_state", {});
        toolCalls.push(r.trace);
        const rk = r.data as { hud?: { dailyHeadroom?: number; maxHeadroom?: number; currentEquity?: number } } | null;
        gathered.push(
          `**Risk Gate (prop-firm-sim-core):** Equity **$${(rk?.hud?.currentEquity ?? 0).toLocaleString()}**, Daily Floor Headroom **$${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()}**, Max DD Headroom **$${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}**.`,
        );
      }

      if (gathered.length === 0) {
        const [mRes, pRes, eRes, wRes, rRes] = await Promise.all([
          this.invokeTool("market_get_snapshot", { symbol }),
          this.invokeTool("pine_run_strategy", { symbol }),
          this.invokeTool("edge_symbol_snapshot", { symbol }),
          this.invokeTool("whale_symbol_summary", { symbol }),
          this.invokeTool("risk_get_state", {}),
        ]);
        toolCalls.push(mRes.trace, pRes.trace, eRes.trace, wRes.trace, rRes.trace);
        const m = mRes.data as { price?: number; change24hPct?: number; source?: string } | null;
        const p = pRes.data as { strategyId?: string; latestSignal?: { action: string; message: string } | null } | null;
        const e = eRes.data as { edges?: Array<{ title: string; rate: number | null; n: number }> } | null;
        const w = wRes.data as { resolvedUnderlying?: string; gex?: { totalGex?: number }; topEvents?: unknown[] } | null;
        const rk = rRes.data as { hud?: { dailyHeadroom?: number; maxHeadroom?: number } } | null;

        if (isThai) {
          gathered.push(
            `### สรุปวิเคราะห์เชิงปริมาณ 360°: ${symbol} ($${(m?.price ?? 0).toFixed(2)}, ${m?.change24hPct ?? 0}%)`,
            `- **PineTS (${p?.strategyId ?? "strategy"}):** ${p?.latestSignal ? `${p.latestSignal.action.toUpperCase()} — ${p.latestSignal.message}` : "เป็นกลาง / ยังไม่มีสัญญาณแท่งใหม่"}`,
            `- **Edge-Stats (DuckDB):** ${(e?.edges ?? []).slice(0, 2).map((x) => `${x.title}: ${x.rate != null ? `${(x.rate * 100).toFixed(1)}%` : "n/a"} (N=${x.n})`).join(" | ") || "กำลังซิงก์ข้อมูล..."}`,
            `- **Whale Options (${w?.resolvedUnderlying ?? symbol}):** Net GEX รวม $${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M • รายการเด่น ${w?.topEvents?.length ?? 0} รายการ`,
            `- **ด่านความเสี่ยง (Risk Gate):** วงเงินขาดทุนรายวันคงเหลือ $${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()} | Max DD คงเหลือ $${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}`,
            attachments.length > 0
              ? `- *(ตรวจพบไฟล์แนบ ${attachments.join(", ")} — ใส่ GEMINI_API_KEY และเลือกโหมด Gemini Live ในแท็บ เอเจนต์ AI เพื่อให้ Gemini Live 1 / Gemini 4 Live วิเคราะห์ภาพ เสียง และวิดีโอสดๆ)*`
              : `\n*(${turn.fallbackReason ? `สลับจาก Gemini Live: ${turn.fallbackReason}` : "กำลังใช้โหมด Local Quant — เลือก Gemini Live API + ใส่ GEMINI_API_KEY ในแท็บ เอเจนต์ AI เพื่อเปิดใช้งาน Gemini Live 1 / Gemini 4 Live แบบ Free-Tier 65K TPM"})*`,
          );
        } else {
          gathered.push(
            `### 360° Quant Briefing: ${symbol} ($${(m?.price ?? 0).toFixed(2)}, ${m?.change24hPct ?? 0}%)`,
            `- **PineTS (${p?.strategyId ?? "strategy"}):** ${p?.latestSignal ? `${p.latestSignal.action.toUpperCase()} — ${p.latestSignal.message}` : "Neutral / no fresh bar signal"}`,
            `- **Edge-Stats (DuckDB):** ${(e?.edges ?? []).slice(0, 2).map((x) => `${x.title}: ${x.rate != null ? `${(x.rate * 100).toFixed(1)}%` : "n/a"} (N=${x.n})`).join(" | ") || "Syncing store..."}`,
            `- **Whale Options (${w?.resolvedUnderlying ?? symbol}):** Total GEX $${((w?.gex?.totalGex ?? 0) / 1e6).toFixed(2)}M • ${w?.topEvents?.length ?? 0} high-score flows`,
            `- **Risk Gate:** Daily Headroom $${(rk?.hud?.dailyHeadroom ?? 0).toLocaleString()} | Max DD Headroom $${(rk?.hud?.maxHeadroom ?? 0).toLocaleString()}`,
            attachments.length > 0
              ? `- *(Multimodal input detected: ${attachments.join(", ")} — configure GEMINI_API_KEY & select Gemini Live API in Agents tab for native multimodal Text/Image/Audio/Video reasoning)*`
              : `\n*(${turn.fallbackReason ? `Fallback from Gemini Live: ${turn.fallbackReason}` : "Local Quant Mode active — select Gemini Live API + GEMINI_API_KEY in Agents tab for Gemini Live 1 / Gemini 4 Live Free-Tier 65K TPM"})*`,
          );
        }
      }

      replyText = gathered.join("\n");
    }

    const assistantRec: ChatMessageRecord = {
      id: randomUUID(),
      role: "assistant",
      content: replyText,
      createdAt: new Date().toISOString(),
      providerUsed: turn.providerUsed,
      modelUsed: turn.modelUsed,
      thoughts,
      toolCalls,
      ...(turn.audioWavBase64 ? { audioWavBase64: turn.audioWavBase64 } : {}),
      ...(turn.tokensUsed ? { tokensUsed: turn.tokensUsed } : {}),
    };
    this.chatHistory.push(assistantRec);
    return assistantRec;
  }

  close(): void {
    if (this.pulseTimer) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
    }
    void this.live.disconnect();
    this.db.close();
  }
}
