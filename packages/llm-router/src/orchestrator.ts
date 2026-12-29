import { randomUUID } from "node:crypto";
import { openSqlite, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import { GeminiLiveSessionManager } from "./live-engine.js";
import { runLlmWithTools } from "./router.js";
import { findSupersededMemoryIds, rankAgentMemories } from "./memory-policy.js";
import {
  initAgentSchema,
  loadInitialAgentSettings,
  mergeAgentSettingsPatch,
  runStage1MarketAnalyst,
} from "./orchestrator-cycle.js";
import {
  buildLiveSystemInstructionText,
  buildLocalQuantChatReply,
} from "./orchestrator-prompts.js";
import { executeRealtimePulse, generateCoachReflectionText, invokeOrchestratorTool } from "./orchestrator-pulse.js";
import { evaluateStage2RiskOfficer, executeStage3Order } from "./orchestrator-risk.js";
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
    initAgentSchema(this.db);
    this.settings = loadInitialAgentSettings(this.db, options.env ?? process.env);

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
    this.settings = mergeAgentSettingsPatch(this.settings, patch);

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
      const insight = await executeRealtimePulse({
        symbol,
        trigger: params?.trigger,
        lang: params?.lang,
        chartImageBase64: params?.chartImageBase64,
        includeAudioOutput: params?.includeAudioOutput,
        settings: this.settings,
        live: this.live,
        getTools: () => this.ctx.getTools(),
        getAutonomyMode: () => this.ctx.getAutonomyMode(),
        isKillSwitchOn: () => this.ctx.isKillSwitchOn(),
        buildLiveSystemInstruction: (l) => this.buildLiveSystemInstruction(l),
        invokeTool: (name, args) => this.invokeTool(name, args),
        runCycle: (p) => this.runCycle(p),
      });
      this.pulseCount += 1;
      this.lastPulseAt = insight.at;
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
    return invokeOrchestratorTool(this.ctx.getTools(), name, args);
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
    const analystOut = await runStage1MarketAnalyst({
      symbol,
      settings: this.settings,
      liveManager: this.live,
      getTools: () => this.ctx.getTools(),
      memoryNotes: this.recallMemoryForPrompt(symbol, 6),
      invokeTool: (name, args) => this.invokeTool(name, args),
      chartImageBase64: params?.chartImageBase64,
      htfBias: params?.htfBias,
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
    const reflectionText = await generateCoachReflectionText({
      settings: this.settings,
      live: this.live,
      invokeTool: (name, args) => this.invokeTool(name, args),
      isClosed: () => this.closed,
    });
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
