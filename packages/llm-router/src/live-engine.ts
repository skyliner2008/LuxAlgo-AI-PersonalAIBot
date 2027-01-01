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
  detachLiveConnSafely,
  resolveLiveConnectTargets,
} from "./live-turn-helpers.js";
import {
  mintBrowserWebRtcSession,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import { executeLiveTurnTask } from "./live-event-pump.js";
import {
  finishHostPendingTurn,
  handleHostPendingTurnTimeout,
  openHostBidiGenerateContentWs,
  openHostLiveInteractionsWs,
  rejectHostPendingTurn,
  touchHostPendingTurn,
  type LiveEngineHost,
} from "./live-session-adapters.js";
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

const LIVE_ENGINE_HIDDEN_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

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

  private readonly host: LiveEngineHost;

  constructor(options: {
    tpmLimit?: number;
    getTools: () => ToolSpec[];
    onStatusChange?: (status: LiveSessionStatus) => void;
  }) {
    this.tpm = new TpmBudgetGovernor(options.tpmLimit ?? 65_000);
    this.getToolsFn = options.getTools;
    this.onStatusChange = options.onStatusChange;
    this.host = {
      getAi: () => this.ai,
      getActiveModel: () => this.activeModel,
      getActiveTransport: () => this.activeTransport,
      getActiveVoice: () => this.activeVoice,
      getActiveThinking: () => this.activeThinking,
      getActiveOutputMode: () => this.activeOutputMode,
      getSessionEpoch: () => this.sessionEpoch,
      getInteractionId: () => this.interactionId,
      setInteractionId: (id) => { this.interactionId = id; },
      getLiveConn: () => this.liveConn,
      setLiveConn: (conn) => { this.liveConn = conn; },
      getBidiSession: () => this.bidiSession,
      setBidiSession: (session) => { this.bidiSession = session; },
      setConnected: (c) => { this.connected = c; },
      setLastActivityAt: (iso) => { this.lastActivityAt = iso; },
      setLastError: (err) => { this.lastError = err; },
      recordCumulativeTokens: (tot) => {
        if (Number.isFinite(tot) && tot > 0) {
          this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, tot);
        }
      },
      incrementReconnections: () => { this.reconnections += 1; },
      getReconnectAttempts: () => this.reconnectAttempts,
      setReconnectAttempts: (n) => { this.reconnectAttempts = n; },
      clearReconnectTimer: () => this.clearReconnectTimer(),
      setReconnectTimer: (timer) => { this.reconnectTimer = timer; },
      getPendingTurn: () => this.pendingTurn,
      setPendingTurn: (p) => { this.pendingTurn = p; },
      getTools: () => this.getToolsFn(),
      emitStatus: () => this.emitStatus(),
    };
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
      this.tpm.setLimitTpm(
        Number.isFinite(settings.liveTpmLimit) && settings.liveTpmLimit > 0 ? settings.liveTpmLimit : 65_000,
      );
      if (!this.connected) {
        this.activeModel = model;
        this.activeTransport = resolveEffectiveLiveTransport(model, settings.liveTransport);
        this.activeVoice =
          (typeof settings.liveVoice === "string" ? settings.liveVoice : "")
            .replace(LIVE_ENGINE_HIDDEN_RE, "")
            .trim() || "Fola";
        this.activeThinking = normalizeLiveThinkingLevel(model, settings.liveThinkingLevel);
        this.activeOutputMode = settings.liveOutputMode === "text" ? "text" : "text+audio";
      }
      this.pulseMeta.enabled = Boolean(settings.realtimePulseEnabled);
      this.pulseMeta.intervalSec = Math.max(
        5,
        Number.isFinite(settings.realtimePulseIntervalSec) ? settings.realtimePulseIntervalSec : 15,
      );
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
    this.tpm.setLimitTpm(
      Number.isFinite(settings.liveTpmLimit) && settings.liveTpmLimit > 0 ? settings.liveTpmLimit : 65_000,
    );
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
          await openHostLiveInteractionsWs(this.host, systemInstruction, lang, epoch);
        } else {
          await openHostBidiGenerateContentWs(this.host, systemInstruction, epoch);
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
        onTouchTurn: (p) => touchHostPendingTurn(this.host, p),
        onTimeoutTurn: (p, reason) => handleHostPendingTurnTimeout(this.host, p, reason),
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
      finishHostPendingTurn(this.host, p, "immediate-barge-in");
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
    rejectHostPendingTurn(this.host, "Gemini Live session disconnected.");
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
