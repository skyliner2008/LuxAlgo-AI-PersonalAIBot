import { randomUUID } from "node:crypto";
import { GoogleGenAI, type Session } from "@google/genai";
import { pcm24kChunksToWavBase64 } from "./pcm-wav.js";
import { TpmBudgetGovernor } from "./tpm-governor.js";
import {
  LIVE_RECONNECT_MAX_ATTEMPTS,
  clearPendingTurnTimers,
  computeLiveReconnectDelayMs,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  resolveTurnText,
  sanitizeGeminiLiveModel,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  applyBidiServerContent,
  applyLiveInteractionsTurnEvent,
  buildBidiConnectConfig,
  buildBidiToolResponseEntry,
  buildLiveInteractionsCreatePayload,
  dispatchBidiMultimodal,
  dispatchLiveInteractionsMultimodal,
  executeAndRecordLiveToolCall,
  mintBrowserWebRtcSession,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LiveSessionStatus,
  LlmSettings,
  LlmTurnResult,
  MultimodalTurnInput,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export * from "./live-lifecycle.js";

export class GeminiLiveSessionManager {
  readonly tpm: TpmBudgetGovernor;

  private ai: GoogleGenAI | null = null;
  private activeModel: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1" = "gemini-live-1";
  private requestedModelNotice: string | null = null;
  private activeTransport: GeminiLiveTransport = "live-interactions";
  private activeVoice = "Fola";
  private activeThinking: GeminiLiveThinkingLevel = "minimal";
  private activeOutputMode: "text+audio" | "text" = "text+audio";

  private interactionId: string | null = null;
  private liveConn: LiveInteractionsConn | null = null;
  private bidiSession: Session | null = null;

  private connected = false;
  private connecting = false;
  private lastActivityAt: string | null = null;
  private lastError: string | null = null;
  private reconnections = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionEpoch = 0;
  private connectPromise: Promise<LiveSessionStatus> | null = null;
  private connectPromiseHash = "";
  private cumulativeSessionTokens = 0;

  private pendingTurn: PendingTurn | null = null;
  private turnQueue: Promise<unknown> = Promise.resolve();
  private lastSettingsHash = "";
  private getToolsFn: () => ToolSpec[];
  private onStatusChange?: (status: LiveSessionStatus) => void;

  // Real-time pulse telemetry (updated by orchestrator)
  private pulseMeta = {
    enabled: false,
    intervalSec: 15,
    running: false,
    pulseCount: 0,
    lastPulseAt: null as string | null,
    lastSymbol: null as string | null,
  };

  constructor(options: {
    tpmLimit?: number;
    getTools: () => ToolSpec[];
    onStatusChange?: (status: LiveSessionStatus) => void;
  }) {
    this.tpm = new TpmBudgetGovernor(options.tpmLimit ?? 65_000);
    this.getToolsFn = options.getTools;
    this.onStatusChange = options.onStatusChange;
  }

  setPulseMeta(patch: Partial<GeminiLiveSessionManager["pulseMeta"]>): void {
    this.pulseMeta = { ...this.pulseMeta, ...patch };
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /** Diagnostic snapshot for timer/lifecycle leak audits in automated chaos tests. */
  getLifecycleState(): {
    hasReconnectTimer: boolean;
    hasPendingTurnTimers: boolean;
    reconnectAttempts: number;
    sessionEpoch: number;
    connected: boolean;
    connecting: boolean;
  } {
    const p = this.pendingTurn;
    return {
      hasReconnectTimer: this.reconnectTimer !== null,
      hasPendingTurnTimers: Boolean(p && (p.idleTimer || p.hardTimer || p.drainTimer)),
      reconnectAttempts: this.reconnectAttempts,
      sessionEpoch: this.sessionEpoch,
      connected: this.connected,
      connecting: this.connecting,
    };
  }

  getStatus(settings?: LlmSettings): LiveSessionStatus {
    if (settings) {
      const { model, notice } = sanitizeGeminiLiveModel(settings.liveModel);
      this.requestedModelNotice = notice;
      this.tpm.setLimitTpm(settings.liveTpmLimit || 65_000);
      if (!this.connected) {
        this.activeModel = model;
        this.activeTransport = resolveEffectiveLiveTransport(model, settings.liveTransport);
        this.activeVoice = settings.liveVoice || "Fola";
        this.activeThinking = normalizeLiveThinkingLevel(model, settings.liveThinkingLevel);
        this.activeOutputMode = settings.liveOutputMode || "text+audio";
      }
      this.pulseMeta.enabled = Boolean(settings.realtimePulseEnabled);
      this.pulseMeta.intervalSec = Math.max(5, settings.realtimePulseIntervalSec || 15);
    }

    const tpmStatus = this.tpm.getStatus(this.pulseMeta.intervalSec);
    return {
      connected: this.connected,
      connecting: this.connecting,
      provider: settings?.provider ?? "gemini-live",
      model: this.activeModel,
      requestedModelNotice: this.requestedModelNotice,
      transport: this.activeTransport,
      interactionId: this.interactionId,
      voice: this.activeVoice,
      thinkingLevel: this.activeThinking,
      outputMode: this.activeOutputMode,
      lastActivityAt: this.lastActivityAt,
      lastError: this.lastError,
      reconnections: this.reconnections,
      tpm: tpmStatus,
      realtimePulse: {
        ...this.pulseMeta,
        effectiveIntervalSec: tpmStatus.recommendedPulseIntervalSec,
      },
    };
  }

  private emitStatus(settings?: LlmSettings): void {
    this.onStatusChange?.(this.getStatus(settings));
  }

  private buildSettingsHash(settings: LlmSettings, lang: "en" | "th"): string {
    const { model } = sanitizeGeminiLiveModel(settings.liveModel);
    const transport = resolveEffectiveLiveTransport(model, settings.liveTransport);
    const thinking = normalizeLiveThinkingLevel(model, settings.liveThinkingLevel);
    return [
      settings.geminiApiKey.slice(-6),
      model,
      transport,
      settings.liveVoice || "Fola",
      thinking,
      settings.liveOutputMode || "text+audio",
      lang,
    ].join("|");
  }

  /**
   * Ensure a persistent server-side Gemini Live WebSocket session (`v1beta`) is open.
   * Reusing 1 session keeps Free-Tier RPM (5) and RPD (20) consumption near zero while
   * staying inside the 65,000 TPM budget!
   */
  async ensureConnected(settings: LlmSettings, systemInstruction: string, lang: "en" | "th" = "en"): Promise<LiveSessionStatus> {
    const apiKey = settings.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }

    this.tpm.setLimitTpm(settings.liveTpmLimit || 65_000);
    const { model, notice } = sanitizeGeminiLiveModel(settings.liveModel);
    // Server-side discrete turns use gemini-live-1 or gemini-4-live
    // (gemini-live-duplex-1 runs natively via Browser WebRTC ephemeral tokens).
    const serverModel: "gemini-live-1" | "gemini-4-live" =
      model === "gemini-4-live" ? "gemini-4-live" : "gemini-live-1";
    const transport = resolveEffectiveLiveTransport(serverModel, settings.liveTransport);
    const thinking = normalizeLiveThinkingLevel(serverModel, settings.liveThinkingLevel);
    const voice = settings.liveVoice || "Fola";
    const outputMode = settings.liveOutputMode || "text+audio";

    const nextHash = this.buildSettingsHash(
      { ...settings, liveModel: serverModel, liveTransport: transport, liveThinkingLevel: thinking },
      lang,
    );

    if (this.connected && this.lastSettingsHash === nextHash) {
      return this.getStatus(settings);
    }
    if (this.connectPromise && this.connectPromiseHash === nextHash) {
      return this.connectPromise;
    }
    if (this.connected) {
      await this.disconnect();
    }

    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.connecting = true;
    this.lastError = null;
    this.requestedModelNotice =
      model === "gemini-live-duplex-1"
        ? "Server discrete turns routed via gemini-live-1; Browser WebRTC Voice/Video uses gemini-live-duplex-1 directly."
        : notice;
    this.activeModel = serverModel;
    this.activeTransport = transport;
    this.activeVoice = voice;
    this.activeThinking = thinking;
    this.activeOutputMode = outputMode;
    this.emitStatus(settings);

    const pendingConnect = (async (): Promise<LiveSessionStatus> => {
      try {
        // Pin v1beta everywhere (SDK >= 3.0.0 defaults to v1 which returns 404 for Live APIs!)
        this.ai = new GoogleGenAI({
          apiKey,
          apiVersion: "v1beta",
          httpOptions: { apiVersion: "v1beta", timeout: 20_000 },
        });
        this.cumulativeSessionTokens = 0;

        if (transport === "live-interactions") {
          await this.openLiveInteractionsWs(systemInstruction, lang, epoch);
        } else {
          await this.openBidiGenerateContentWs(systemInstruction, epoch);
        }
        if (this.sessionEpoch !== epoch) {
          throw new Error("Gemini Live connection superseded by disconnect or newer session.");
        }

        this.connected = true;
        this.lastSettingsHash = nextHash;
        this.lastActivityAt = new Date().toISOString();
        this.emitStatus(settings);
        return this.getStatus(settings);
      } catch (err) {
        if (this.sessionEpoch === epoch) {
          this.lastError = err instanceof Error ? err.message : String(err);
          this.connected = false;
          this.emitStatus(settings);
        }
        throw err;
      } finally {
        if (this.sessionEpoch === epoch) {
          this.connecting = false;
        }
        if (this.connectPromiseHash === nextHash) {
          this.connectPromise = null;
          this.connectPromiseHash = "";
        }
      }
    })();

    this.connectPromise = pendingConnect;
    this.connectPromiseHash = nextHash;
    return pendingConnect;
  }

  private async openLiveInteractionsWs(systemInstruction: string, lang: "en" | "th", epoch: number): Promise<void> {
    if (!this.ai) throw new Error("GoogleGenAI client not initialized");
    const createPayload = buildLiveInteractionsCreatePayload({
      model: this.activeModel,
      systemInstruction,
      tools: this.getToolsFn(),
      thinkingLevel: this.activeThinking,
      voice: this.activeVoice,
      language: lang === "th" ? "th-TH" : "en-US",
    });

    const created = (await this.ai.interactions.create(
      createPayload as Parameters<typeof this.ai.interactions.create>[0],
    )) as unknown as { id?: string };
    if (!created?.id) {
      throw new Error("Live Interactions create() returned no interaction id.");
    }
    this.interactionId = created.id;

    const conn = (await this.ai.interactions.connect(
      created.id,
      { transport: "websocket", api_version: "v1beta" },
      { timeout_ms: 20_000 },
    )) as unknown as LiveInteractionsConn;

    if (this.sessionEpoch !== epoch) {
      try {
        conn.detach();
      } catch {
        // ignore close race
      }
      return;
    }
    this.liveConn = conn;
    void this.pumpLiveInteractionsEvents(conn, epoch);
  }

  private scheduleLiveReconnect(conn: LiveInteractionsConn, epoch: number): void {
    const prevId = this.interactionId;
    try {
      conn.detach();
    } catch {
      // ignore detach race
    }
    if (this.sessionEpoch !== epoch) return;
    this.liveConn = null;
    this.connected = false;
    if (this.reconnectAttempts >= LIVE_RECONNECT_MAX_ATTEMPTS || !this.ai || !prevId) {
      this.lastError = `Live reconnect exhausted after ${this.reconnectAttempts}/${LIVE_RECONNECT_MAX_ATTEMPTS} attempt(s).`;
      this.emitStatus();
      return;
    }
    const delayMs = computeLiveReconnectDelayMs(this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnections += 1;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.sessionEpoch !== epoch || this.liveConn !== null || !this.ai || !prevId) return;
      void this.ai.interactions
        .connect(prevId, { transport: "websocket", api_version: "v1beta" }, { timeout_ms: 20_000 })
        .then((rawConn) => {
          const nextConn = rawConn as unknown as LiveInteractionsConn;
          if (this.sessionEpoch !== epoch) {
            try {
              nextConn.detach();
            } catch {
              // ignore detach race
            }
            return;
          }
          this.liveConn = nextConn;
          this.connected = true;
          this.reconnectAttempts = 0;
          this.emitStatus();
          void this.pumpLiveInteractionsEvents(nextConn, epoch);
        })
        .catch((reErr) => {
          if (this.sessionEpoch === epoch) {
            this.lastError = reErr instanceof Error ? reErr.message : String(reErr);
            this.connected = false;
            this.emitStatus();
          }
        });
    }, delayMs);
    this.emitStatus();
  }

  private async pumpLiveInteractionsEvents(conn: LiveInteractionsConn, epoch: number): Promise<void> {
    try {
      for await (const raw of conn.receive()) {
        if (this.liveConn !== conn || this.sessionEpoch !== epoch) break;
        const event = raw as Record<string, unknown>;
        const evType = String(event.event_type ?? "");
        this.lastActivityAt = new Date().toISOString();

        if (evType === "interaction.requires_reconnection") {
          this.scheduleLiveReconnect(conn, epoch);
          return;
        }
        if (evType === "error") {
          const errObj = event.error as { code?: string; message?: string } | undefined;
          const msg = `${errObj?.code ?? "live_error"}: ${errObj?.message ?? JSON.stringify(event)}`;
          this.lastError = msg;
          console.warn(`[GeminiLive] Server error (${this.activeModel}): ${msg}`);
          this.rejectPendingTurn(msg);
          continue;
        }
        if (evType === "function_call") {
          if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
          await this.handleLiveInteractionsFunctionCall(conn, epoch, event);
          if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
          continue;
        }
        const p = this.pendingTurn;
        if (!p) continue;
        applyLiveInteractionsTurnEvent({
          evType,
          event,
          pendingTurn: p,
          outputMode: this.activeOutputMode,
          onTouch: () => this.touchPendingTurn(p),
          onUsageTokens: (totalTokens) => {
            p.latestUsageTokens = totalTokens;
            this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, totalTokens);
          },
          onDrain: (drainMs, reason) => this.schedulePendingTurnDrain(p, drainMs, reason),
          onTerminalError: (message) => {
            console.warn(`[GeminiLive] ${message}`);
            if (this.pendingTurn === p) {
              this.pendingTurn = null;
              clearPendingTurnTimers(p);
              p.reject(new Error(message));
            }
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      console.warn(`[GeminiLive] LiveInteractions event pump error: ${msg}`);
      this.rejectPendingTurn(msg);
    } finally {
      if (this.liveConn === conn && this.sessionEpoch === epoch) {
        this.connected = false;
        this.liveConn = null;
        this.emitStatus();
      }
    }
  }

  private async handleLiveInteractionsFunctionCall(conn: LiveInteractionsConn, epoch: number, event: Record<string, unknown>): Promise<void> {
    const callId = String(event.call_id ?? event.id ?? randomUUID());
    const name = String(event.name ?? "");
    const args = (event.arguments && typeof event.arguments === "object" ? event.arguments : {}) as Record<string, unknown>;
    const toolMap = this.pendingTurn?.toolMap ?? new Map(this.getToolsFn().map((t) => [t.name, t]));
    const out = await executeAndRecordLiveToolCall({
      callId,
      name,
      args,
      toolMap,
      compactMode: Boolean(this.pendingTurn?.compactMode),
      pendingTurn: this.pendingTurn,
    });
    if (this.liveConn !== conn || this.sessionEpoch !== epoch) return;
    try {
      await conn.send({ event_type: "function_result", call_id: callId, name, is_error: !out.ok, result: out.trimmed });
    } catch (sendErr) {
      if (this.sessionEpoch === epoch) {
        this.lastError = sendErr instanceof Error ? sendErr.message : String(sendErr);
      }
    }
  }

  private async openBidiGenerateContentWs(systemInstruction: string, epoch: number): Promise<void> {
    if (!this.ai) throw new Error("GoogleGenAI client not initialized");
    const config = buildBidiConnectConfig({
      systemInstruction,
      tools: this.getToolsFn(),
      thinkingLevel: this.activeThinking,
      voice: this.activeVoice,
      outputMode: this.activeOutputMode,
    });

    let openedSession: Session | null = null;
    const session = await this.ai.live.connect({
      model: this.activeModel,
      config: config as Parameters<typeof this.ai.live.connect>[0]["config"],
      callbacks: {
        onmessage: (msg) => {
          if (this.sessionEpoch !== epoch || (openedSession && this.bidiSession !== openedSession)) return;
          void this.handleBidiMessage(msg as unknown as Record<string, unknown>);
        },
        onerror: (err) => {
          if (this.sessionEpoch !== epoch || (openedSession && this.bidiSession !== openedSession)) return;
          const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
          this.lastError = msg;
          console.warn(`[GeminiLive] BidiWS error (${this.activeModel}): ${msg}`);
          this.rejectPendingTurn(msg);
        },
        onclose: () => {
          if (this.sessionEpoch !== epoch || (openedSession && this.bidiSession !== openedSession)) return;
          this.connected = false;
          this.bidiSession = null;
          if (this.pendingTurn) {
            const p = this.pendingTurn;
            this.pendingTurn = null;
            clearPendingTurnTimers(p);
            if (p.textChunks.length > 0 || p.transcriptMap.size > 0) {
              this.finishPendingTurn(p, "bidi-close-partial");
            } else {
              p.reject(new Error("BidiGenerateContent WebSocket closed before turn completion."));
            }
          }
          this.emitStatus();
        },
      },
    });

    openedSession = session;
    if (this.sessionEpoch !== epoch) {
      try {
        session.close();
      } catch {
        // ignore close race
      }
      return;
    }
    this.bidiSession = session;
    this.interactionId = `bidi:${this.activeModel}`;
  }

  private async handleBidiMessage(msg: Record<string, unknown>): Promise<void> {
    this.lastActivityAt = new Date().toISOString();
    if (msg.goAway) {
      this.reconnections += 1;
      this.connected = false;
    }
    const usageMeta = msg.usageMetadata as { totalTokenCount?: number } | undefined;
    if (usageMeta?.totalTokenCount && this.pendingTurn) {
      this.pendingTurn.latestUsageTokens = usageMeta.totalTokenCount;
      this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, usageMeta.totalTokenCount);
    }

    const toolCall = msg.toolCall as {
      functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
    } | undefined;
    if (toolCall?.functionCalls && toolCall.functionCalls.length > 0 && this.bidiSession) {
      if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
      const toolMap = this.pendingTurn?.toolMap ?? new Map(this.getToolsFn().map((t) => [t.name, t]));
      const functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      for (const call of toolCall.functionCalls) {
        const callId = call.id || randomUUID();
        const name = call.name || "";
        const out = await executeAndRecordLiveToolCall({
          callId,
          name,
          args: call.args ?? {},
          toolMap,
          compactMode: Boolean(this.pendingTurn?.compactMode),
          pendingTurn: this.pendingTurn,
          onTouch: this.pendingTurn ? () => this.pendingTurn && this.touchPendingTurn(this.pendingTurn) : undefined,
        });
        functionResponses.push(buildBidiToolResponseEntry({ callId, name, ...out }));
      }
      this.bidiSession.sendToolResponse({ functionResponses });
      if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
      return;
    }

    const p = this.pendingTurn;
    const sc = msg.serverContent as Record<string, unknown> | undefined;
    if (!p || !sc) return;
    applyBidiServerContent({
      serverContent: sc,
      pendingTurn: p,
      outputMode: this.activeOutputMode,
      thinkingLevel: this.activeThinking,
      onTouch: () => this.touchPendingTurn(p),
      onDrain: (drainMs, reason) => this.schedulePendingTurnDrain(p, drainMs, reason),
    });
  }

  private rejectPendingTurn(message: string): void {
    if (!this.pendingTurn) return;
    const p = this.pendingTurn;
    this.pendingTurn = null;
    clearPendingTurnTimers(p);
    p.reject(new Error(message));
  }

  private touchPendingTurn(p: PendingTurn): void {
    if (this.pendingTurn !== p) return;
    if (p.drainTimer) {
      clearTimeout(p.drainTimer);
      p.drainTimer = null;
    }
    if (p.idleTimer) clearTimeout(p.idleTimer);
    p.idleTimer = setTimeout(() => {
      if (this.pendingTurn === p) {
        this.handlePendingTurnTimeout(p, `inactivity stall (${p.idleTimeoutMs / 1000}s)`);
      }
    }, p.idleTimeoutMs);
  }

  private schedulePendingTurnDrain(p: PendingTurn, drainMs: number, reason: string): void {
    if (this.pendingTurn !== p) return;
    if (p.drainTimer) clearTimeout(p.drainTimer);
    p.drainTimer = setTimeout(() => {
      if (this.pendingTurn === p) {
        this.finishPendingTurn(p, reason);
      }
    }, drainMs);
  }

  private handlePendingTurnTimeout(p: PendingTurn, reason: string): void {
    if (this.pendingTurn !== p) return;
    this.pendingTurn = null;
    clearPendingTurnTimers(p);
    const partialText = resolveTurnText(p);
    const elapsedMs = Math.round(performance.now() - p.startedAtMs);
    console.warn(
      `[GeminiLive] Turn timeout (${this.activeModel}) reason=${reason} elapsed=${elapsedMs}ms chars=${partialText.length} audioChunks=${p.audioChunksB64.length}`,
    );
    if (partialText) {
      p.resolve({
        text: partialText,
        thoughts: [...p.thoughts, `Gemini Live turn finished via ${reason} after ${(elapsedMs / 1000).toFixed(1)}s.`],
        toolCalls: p.toolCalls,
        audioChunksB64: p.audioChunksB64,
        tokensUsed: Math.max(0, p.latestUsageTokens - p.baseUsageTokens),
      });
    } else {
      p.reject(new Error(`Gemini Live (${this.activeModel}) timed out: ${reason}`));
    }
  }

  private finishPendingTurn(p: PendingTurn, reason = "complete"): void {
    if (this.pendingTurn === p) this.pendingTurn = null;
    clearPendingTurnTimers(p);
    const text = resolveTurnText(p);
    const tokensUsed = Math.max(0, p.latestUsageTokens - p.baseUsageTokens);
    const elapsedMs = Math.round(performance.now() - p.startedAtMs);
    console.info(
      `[GeminiLive] Turn OK (${this.activeModel}/${this.activeTransport}) reason=${reason} elapsed=${elapsedMs}ms chars=${text.length} audioChunks=${p.audioChunksB64.length} tools=${p.toolCalls.length} tok=${tokensUsed}`,
    );
    p.resolve({ text, thoughts: p.thoughts, toolCalls: p.toolCalls, audioChunksB64: p.audioChunksB64, tokensUsed });
  }

  /**
   * Run a full multimodal turn (Text + Images + Audio + Video Frame -> Text + Audio + Function Calling)
   * over the persistent Gemini Live session with strict 65,000 TPM budget enforcement.
   */
  async runLiveTurn(params: {
    settings: LlmSettings;
    systemInstruction: string;
    prompt: string;
    tools: ToolSpec[];
    multimodal?: MultimodalTurnInput;
    timeoutMs?: number;
  }): Promise<LlmTurnResult> {
    const runTask = async (): Promise<LlmTurnResult> => {
      const started = performance.now();
      const { settings, systemInstruction, prompt, tools, multimodal } = params;
      this.tpm.setLimitTpm(settings.liveTpmLimit || 65_000);

      const estimatedTokens = this.tpm.estimateTurnTokens({
        text: prompt,
        systemInstruction: this.connected ? undefined : systemInstruction,
        toolCount: this.connected ? 0 : tools.length,
        multimodal,
      });
      const budget = this.tpm.canSpend(estimatedTokens);
      if (!budget.allowed) {
        const waitSec = Math.ceil(budget.waitMs / 1000);
        return {
          providerUsed: "local-quant",
          modelUsed: "tpm-governor-fallback",
          text: "",
          thoughts: [
            `65,000 TPM Free-Tier budget guard active (${budget.status.usedTpm.toLocaleString()}/${budget.status.limitTpm.toLocaleString()} TPM, ${budget.status.utilizationPct}%). Next live slot in ~${waitSec}s — routed safely to Local Quant Mode.`,
          ],
          toolCalls: [],
          durationMs: Number((performance.now() - started).toFixed(1)),
          fallbackReason: `TPM Budget Guard (${budget.status.utilizationPct}% of ${budget.status.limitTpm.toLocaleString()} TPM; retry in ~${waitSec}s)`,
          tpmStatus: budget.status,
        };
      }

      this.tpm.record(estimatedTokens, "request");
      let dispatched = false;

      try {
        const lang = multimodal?.lang ?? (/[\u0E00-\u0E7F]/.test(prompt) ? "th" : "en");
        await this.ensureConnected(settings, systemInstruction, lang);

        const idleTimeoutMs = params.timeoutMs ?? 28_000;
        const maxTurnMs = Math.max(120_000, idleTimeoutMs * 3);
        const toolMap = new Map(tools.map((t) => [t.name, t]));
        const baseUsage = this.cumulativeSessionTokens;

        const turnPromise = new Promise<{
          text: string;
          thoughts: string[];
          toolCalls: ToolCallTrace[];
          audioChunksB64: string[];
          tokensUsed: number;
        }>((resolve, reject) => {
          const pending: PendingTurn = {
            resolve,
            reject,
            textChunks: [],
            transcriptMap: new Map(),
            thoughts: [],
            toolCalls: [],
            audioChunksB64: [],
            baseUsageTokens: baseUsage,
            latestUsageTokens: baseUsage,
            startedAtMs: performance.now(),
            idleTimeoutMs,
            idleTimer: null,
            hardTimer: null,
            drainTimer: null,
            toolMap,
            compactMode: budget.compactMode,
          };
          pending.hardTimer = setTimeout(() => {
            if (this.pendingTurn === pending) {
              this.handlePendingTurnTimeout(pending, `max turn cap (${maxTurnMs / 1000}s)`);
            }
          }, maxTurnMs);
          this.pendingTurn = pending;
          this.touchPendingTurn(pending);
        });

        if (this.activeTransport === "live-interactions" && this.liveConn) {
          dispatched = true;
          await dispatchLiveInteractionsMultimodal(this.liveConn, prompt, multimodal);
        } else if (this.activeTransport === "bidi-ws" && this.bidiSession) {
          dispatched = true;
          dispatchBidiMultimodal(this.bidiSession, prompt, multimodal);
        } else {
          throw new Error("No active Gemini Live connection available.");
        }

        const completed = await turnPromise;
        const actualTokens =
          completed.tokensUsed > 0
            ? completed.tokensUsed
            : estimatedTokens + Math.ceil((completed.text.length || 0) / 3);
        const tpmStatus = this.tpm.reconcile(estimatedTokens, actualTokens);
        const includeAudio =
          (multimodal?.includeAudioOutput ?? this.activeOutputMode === "text+audio") &&
          completed.audioChunksB64.length > 0;
        const audioWavBase64 = includeAudio ? pcm24kChunksToWavBase64(completed.audioChunksB64) : undefined;

        this.emitStatus(settings);
        return {
          providerUsed: "gemini-live",
          modelUsed: `${this.activeModel} (${this.activeTransport})`,
          text: completed.text || (audioWavBase64 ? "[Audio response delivered]" : "Completed live analysis."),
          thoughts: [
            ...(this.requestedModelNotice ? [this.requestedModelNotice] : []),
            ...(budget.compactMode ? ["Compact TPM mode active to preserve 65,000 TPM Free-Tier budget."] : []),
            ...completed.thoughts,
          ],
          toolCalls: completed.toolCalls,
          durationMs: Number((performance.now() - started).toFixed(1)),
          ...(audioWavBase64 ? { audioWavBase64 } : {}),
          tokensUsed: actualTokens,
          tpmStatus,
        };
      } catch (err) {
        if (!dispatched) {
          this.tpm.reconcile(estimatedTokens, 0);
        }
        const reason = err instanceof Error ? err.message : String(err);
        this.lastError = reason;
        await this.disconnect().catch(() => {});
        return {
          providerUsed: "local-quant",
          modelUsed: "deterministic-fallback",
          text: "",
          thoughts: [`Gemini Live (${this.activeModel}) fell back to Local Quant Engine: ${reason}`],
          toolCalls: [],
          durationMs: Number((performance.now() - started).toFixed(1)),
          fallbackReason: reason,
          tpmStatus: this.tpm.getStatus(this.pulseMeta.intervalSec),
        };
      }
    };

    if (params.multimodal?.mode === "immediate" && this.pendingTurn) {
      const p = this.pendingTurn;
      this.pendingTurn = null;
      clearPendingTurnTimers(p);
      this.finishPendingTurn(p, "immediate-barge-in");
    }

    const next = this.turnQueue.then(runTask, runTask);
    this.turnQueue = next.catch(() => undefined);
    return next;
  }

  /**
   * Mint an interaction-scoped ephemeral auth token (`auth_tokens/...`) so the browser can
   * connect via direct native WebRTC WITHOUT ever exposing GEMINI_API_KEY!
   */
  createBrowserWebRtcSession(params: {
    settings: LlmSettings;
    systemInstruction: string;
    lang?: "en" | "th";
    modelOverride?: string;
  }) {
    return mintBrowserWebRtcSession({
      ...params,
      tools: this.getToolsFn(),
      onSessionTokenRecorded: () => {
        this.tpm.record(450, "request");
      },
    });
  }

  async disconnect(): Promise<void> {
    this.sessionEpoch += 1;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.connecting = false;
    this.connectPromise = null;
    this.connectPromiseHash = "";
    this.rejectPendingTurn("Gemini Live session disconnected.");
    if (this.liveConn) {
      const c = this.liveConn;
      this.liveConn = null;
      try {
        await c.complete();
      } catch {
        try {
          c.detach();
        } catch {
          // ignore close race
        }
      }
    }
    if (this.bidiSession) {
      const s = this.bidiSession;
      this.bidiSession = null;
      try {
        s.close();
      } catch {
        // ignore close race
      }
    }
    this.connected = false;
    this.interactionId = null;
    this.lastSettingsHash = "";
    this.emitStatus();
  }
}
