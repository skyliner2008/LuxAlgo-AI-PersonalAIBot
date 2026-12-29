import { GoogleGenAI, type Session } from "@google/genai";
import { TpmBudgetGovernor } from "./tpm-governor.js";
import {
  clearPendingTurnTimers,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  sanitizeGeminiLiveModel,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  buildLiveSessionStatus,
  closeBidiSessionSafely,
  createAndConnectLiveInteractions,
  detachLiveConnSafely,
  dispatchLiveInteractionsToolCall,
  resolveLiveConnectTargets,
  resolvePendingTurnCompletion,
  resolvePendingTurnTimeout,
} from "./live-turn-helpers.js";
import {
  mintBrowserWebRtcSession,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import {
  connectBidiGenerateContentSession,
  executeLiveTurnTask,
  processBidiMessage,
  runLiveInteractionsEventPump,
  scheduleLiveInteractionsReconnect,
} from "./live-event-pump.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LiveSessionStatus,
  LlmSettings,
  LlmTurnResult,
  MultimodalTurnInput,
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
    return buildLiveSessionStatus({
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
      tpmStatus,
      pulseMeta: this.pulseMeta,
    });
  }

  private emitStatus(settings?: LlmSettings): void {
    this.onStatusChange?.(this.getStatus(settings));
  }

  /**
   * Ensure a persistent server-side Gemini Live WebSocket session (`v1beta`) is open.
   * Reusing 1 session keeps Free-Tier RPM (5) and RPD (20) consumption near zero while
   * staying inside the 65,000 TPM budget!
   */
  async ensureConnected(settings: LlmSettings, systemInstruction: string, lang: "en" | "th" = "en"): Promise<LiveSessionStatus> {
    const target = resolveLiveConnectTargets(settings, lang);
    this.tpm.setLimitTpm(settings.liveTpmLimit || 65_000);
    if (this.connected && this.lastSettingsHash === target.nextHash) return this.getStatus(settings);
    if (this.connectPromise && this.connectPromiseHash === target.nextHash) return this.connectPromise;
    if (this.connected) await this.disconnect();

    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.connecting = true;
    this.lastError = null;
    this.requestedModelNotice = target.notice;
    this.activeModel = target.serverModel;
    this.activeTransport = target.transport;
    this.activeVoice = target.voice;
    this.activeThinking = target.thinking;
    this.activeOutputMode = target.outputMode;
    this.emitStatus(settings);

    const { apiKey, transport, nextHash } = target;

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
    const conn = await createAndConnectLiveInteractions({
      ai: this.ai,
      model: this.activeModel === "gemini-4-live" ? "gemini-4-live" : "gemini-live-1",
      systemInstruction,
      tools: this.getToolsFn(),
      thinkingLevel: this.activeThinking,
      voice: this.activeVoice,
      lang,
      isCurrent: () => this.sessionEpoch === epoch,
      onInteractionId: (id) => { this.interactionId = id; },
    });
    if (!conn) return;
    this.liveConn = conn;
    void this.pumpLiveInteractionsEvents(conn, epoch);
  }

  private scheduleLiveReconnect(conn: LiveInteractionsConn, epoch: number): void {
    const prevId = this.interactionId;
    scheduleLiveInteractionsReconnect({
      conn,
      interactionId: prevId,
      ai: this.ai,
      reconnectAttempts: this.reconnectAttempts,
      isCurrent: () => this.sessionEpoch === epoch,
      onDisconnected: () => { this.liveConn = null; this.connected = false; },
      onExhausted: (message) => { this.lastError = message; this.emitStatus(); },
      onAttemptScheduled: () => {
        this.reconnectAttempts += 1;
        this.reconnections += 1;
        this.clearReconnectTimer();
        return { setTimer: (timer) => { this.reconnectTimer = timer; this.emitStatus(); } };
      },
      shouldRunReconnect: () => {
        this.reconnectTimer = null;
        return this.sessionEpoch === epoch && this.liveConn === null && Boolean(this.ai) && Boolean(prevId);
      },
      onReconnected: (nextConn) => {
        this.liveConn = nextConn;
        this.connected = true;
        this.reconnectAttempts = 0;
        this.emitStatus();
        void this.pumpLiveInteractionsEvents(nextConn, epoch);
      },
      onReconnectError: (message) => { this.lastError = message; this.connected = false; this.emitStatus(); },
    });
  }

  private async pumpLiveInteractionsEvents(conn: LiveInteractionsConn, epoch: number): Promise<void> {
    await runLiveInteractionsEventPump({
      conn,
      activeModel: this.activeModel,
      outputMode: this.activeOutputMode,
      isActiveConn: () => this.liveConn === conn && this.sessionEpoch === epoch,
      onActivity: () => { this.lastActivityAt = new Date().toISOString(); },
      onRequiresReconnection: () => this.scheduleLiveReconnect(conn, epoch),
      onError: (msg) => { this.lastError = msg; this.rejectPendingTurn(msg); },
      onFunctionCall: (event) => this.handleLiveInteractionsFunctionCall(conn, epoch, event),
      getPendingTurn: () => this.pendingTurn,
      onTouchTurn: (p) => this.touchPendingTurn(p),
      onUsageTokens: (p, totalTokens) => {
        p.latestUsageTokens = totalTokens;
        this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, totalTokens);
      },
      onDrainTurn: (p, drainMs, reason) => this.schedulePendingTurnDrain(p, drainMs, reason),
      onTerminalError: (p, message) => {
        if (this.pendingTurn === p) { this.pendingTurn = null; clearPendingTurnTimers(p); p.reject(new Error(message)); }
      },
      onPumpFinally: () => { this.connected = false; this.liveConn = null; this.emitStatus(); },
    });
  }

  private async handleLiveInteractionsFunctionCall(conn: LiveInteractionsConn, epoch: number, event: Record<string, unknown>): Promise<void> {
    const err = await dispatchLiveInteractionsToolCall({ conn, event, pendingTurn: this.pendingTurn, getTools: this.getToolsFn, isCurrent: () => this.liveConn === conn && this.sessionEpoch === epoch });
    if (err && this.sessionEpoch === epoch) this.lastError = err;
  }

  private async openBidiGenerateContentWs(systemInstruction: string, epoch: number): Promise<void> {
    if (!this.ai) throw new Error("GoogleGenAI client not initialized");
    const session = await connectBidiGenerateContentSession({
      ai: this.ai,
      activeModel: this.activeModel,
      systemInstruction,
      tools: this.getToolsFn(),
      thinkingLevel: this.activeThinking,
      voice: this.activeVoice,
      outputMode: this.activeOutputMode,
      isCurrent: (opened) => this.sessionEpoch === epoch && (!opened || this.bidiSession === opened),
      onMessage: (msg) => void this.handleBidiMessage(msg),
      onError: (msg) => {
        this.lastError = msg;
        this.rejectPendingTurn(msg);
      },
      onClose: () => {
        this.connected = false;
        this.bidiSession = null;
        if (this.pendingTurn) {
          const p = this.pendingTurn;
          this.pendingTurn = null;
          clearPendingTurnTimers(p);
          if (p.textChunks.length > 0 || p.transcriptMap.size > 0) this.finishPendingTurn(p, "bidi-close-partial");
          else p.reject(new Error("BidiGenerateContent WebSocket closed before turn completion."));
        }
        this.emitStatus();
      },
    });
    if (!session) return;
    this.bidiSession = session;
    this.interactionId = `bidi:${this.activeModel}`;
  }

  private async handleBidiMessage(msg: Record<string, unknown>): Promise<void> {
    await processBidiMessage({
      msg,
      bidiSession: this.bidiSession,
      pendingTurn: this.pendingTurn,
      outputMode: this.activeOutputMode,
      thinkingLevel: this.activeThinking,
      getTools: this.getToolsFn,
      onActivity: () => {
        this.lastActivityAt = new Date().toISOString();
      },
      onGoAway: () => {
        this.reconnections += 1;
        this.connected = false;
      },
      onUsageTokens: (p, totalTokens) => {
        p.latestUsageTokens = totalTokens;
        this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, totalTokens);
      },
      onTouchTurn: (p) => this.touchPendingTurn(p),
      onDrainTurn: (p, drainMs, reason) => this.schedulePendingTurnDrain(p, drainMs, reason),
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
    const outcome = resolvePendingTurnTimeout({ pending: p, model: this.activeModel, reason });
    if (outcome.partial) {
      p.resolve(outcome.partial);
    } else {
      p.reject(new Error(outcome.errorMessage));
    }
  }

  private finishPendingTurn(p: PendingTurn, reason = "complete"): void {
    if (this.pendingTurn === p) this.pendingTurn = null;
    p.resolve(resolvePendingTurnCompletion({ pending: p, model: this.activeModel, transport: this.activeTransport, reason }));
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
    const runTask = (): Promise<LlmTurnResult> =>
      executeLiveTurnTask({
        ...params,
        tpm: this.tpm,
        isConnected: () => this.connected,
        ensureConnected: (s, sys, lang) => this.ensureConnected(s, sys, lang),
        getCumulativeSessionTokens: () => this.cumulativeSessionTokens,
        getActiveModel: () => this.activeModel,
        getActiveTransport: () => this.activeTransport,
        getActiveOutputMode: () => this.activeOutputMode,
        getRequestedModelNotice: () => this.requestedModelNotice,
        getPulseIntervalSec: () => this.pulseMeta.intervalSec,
        getLiveConn: () => this.liveConn,
        getBidiSession: () => this.bidiSession,
        setPendingTurn: (p) => {
          this.pendingTurn = p;
        },
        isPendingTurn: (p) => this.pendingTurn === p,
        onTouchTurn: (p) => this.touchPendingTurn(p),
        onTimeoutTurn: (p, reason) => this.handlePendingTurnTimeout(p, reason),
        onEmitStatus: (s) => this.emitStatus(s),
        onError: (reason) => {
          this.lastError = reason;
        },
        disconnect: () => this.disconnect(),
      });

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
        detachLiveConnSafely(c);
      }
    }
    if (this.bidiSession) {
      const s = this.bidiSession;
      this.bidiSession = null;
      closeBidiSessionSafely(s);
    }
    this.connected = false;
    this.interactionId = null;
    this.lastSettingsHash = "";
    this.emitStatus();
  }
}
