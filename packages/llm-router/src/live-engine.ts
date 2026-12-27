import { randomUUID } from "node:crypto";
import { GoogleGenAI, Modality, type Session } from "@google/genai";
import { extractRawPcm16kBase64, pcm24kChunksToWavBase64 } from "./pcm-wav.js";
import { TpmBudgetGovernor } from "./tpm-governor.js";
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

const LEGACY_LIVE_MODEL_PREFIXES = [
  "gemini-3.8-live",
  "gemini-3.5-live",
  "gemini-3.5-transcribe",
  "gemini-3.1-flash-live",
  "gemini-2.5",
  "gemini-live-2.5",
  "gemini-2.0",
  "gemini-1.5",
];

const SUPPORTED_LIVE_MODELS = new Set(["gemini-live-1", "gemini-4-live", "gemini-live-duplex-1"]);

export const LIVE_TOOL_CALL_TIMEOUT_MS = 10_000;
export const LIVE_RECONNECT_BASE_MS = 1_000;
export const LIVE_RECONNECT_MAX_MS = 30_000;
export const LIVE_RECONNECT_MAX_ATTEMPTS = 5;

/**
 * Deterministic bounded exponential backoff with symmetric jitter (`1s -> 30s`)
 * for Gemini Live WebSocket reconnection loops.
 */
export function computeLiveReconnectDelayMs(
  attempt: number,
  options?: { baseMs?: number; maxMs?: number; jitterFraction?: number; randomValue?: number },
): number {
  const baseMs = Number.isFinite(options?.baseMs) && (options?.baseMs ?? 0) > 0 ? options!.baseMs! : LIVE_RECONNECT_BASE_MS;
  const maxMs = Number.isFinite(options?.maxMs) && (options?.maxMs ?? 0) >= baseMs ? options!.maxMs! : LIVE_RECONNECT_MAX_MS;
  const jitterFraction =
    Number.isFinite(options?.jitterFraction) && (options?.jitterFraction ?? 0) >= 0
      ? Math.min(0.5, options!.jitterFraction!)
      : 0.2;
  const rand = Number.isFinite(options?.randomValue)
    ? Math.max(0, Math.min(1, options!.randomValue!))
    : Math.random();
  const safeAttempt = Math.max(0, Math.floor(Number.isFinite(attempt) ? attempt : 0));
  const rawExp = Math.min(maxMs, baseMs * 2 ** Math.min(safeAttempt, 10));
  const jittered = rawExp * (1 + (rand * 2 - 1) * jitterFraction);
  return Math.round(Math.max(baseMs, Math.min(maxMs, jittered)));
}

export interface LiveToolTimeoutResult {
  ok: boolean;
  timedOut: boolean;
  result: unknown;
}

/**
 * Executes a Gemini Live tool call under a bounded timeout (`10s` default) so slow
 * market or PineTS calls never stall an active voice turn. Returns a structured error
 * payload on timeout or failure (exact parity with Mobile `GeminiVoiceSessionHelper`).
 */
export async function executeToolWithTimeout(
  toolName: string,
  executeFn: () => Promise<unknown>,
  timeoutMs = LIVE_TOOL_CALL_TIMEOUT_MS,
): Promise<LiveToolTimeoutResult> {
  const safeTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : LIVE_TOOL_CALL_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutSentinel = Symbol("tool-timeout");
  try {
    const outcome = await Promise.race([
      executeFn(),
      new Promise<typeof timeoutSentinel>((resolve) => {
        timer = setTimeout(() => resolve(timeoutSentinel), safeTimeoutMs);
      }),
    ]);
    if (outcome === timeoutSentinel) {
      return {
        ok: false,
        timedOut: true,
        result: {
          ok: false,
          error: "tool_timeout",
          tool: toolName,
          timeoutMs: safeTimeoutMs,
          message: `Tool "${toolName}" exceeded ${(safeTimeoutMs / 1000).toFixed(1)}s timeout; continuing live voice turn.`,
        },
      };
    }
    return { ok: true, timedOut: false, result: outcome };
  } catch (err) {
    return {
      ok: false,
      timedOut: false,
      result: {
        ok: false,
        error: "tool_error",
        tool: toolName,
        message: err instanceof Error ? err.message : String(err),
      },
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Flushes buffered 24kHz PCM chunks in-place on user barge-in and returns dropped count. */
export function flushAudioBufferOnBargeIn(audioChunksB64: string[]): number {
  const dropped = audioChunksB64.length;
  audioChunksB64.length = 0;
  return dropped;
}

export function sanitizeGeminiLiveModel(requested: string): {
  model: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1";
  substituted: boolean;
  notice: string | null;
} {
  const trimmed = (requested || "").trim();
  if (!trimmed) {
    return { model: "gemini-live-1", substituted: false, notice: null };
  }
  if (LEGACY_LIVE_MODEL_PREFIXES.some((p) => trimmed.startsWith(p))) {
    return {
      model: "gemini-live-1",
      substituted: true,
      notice: `Legacy model "${trimmed}" auto-upgraded to "gemini-live-1" (Stable default, 65K TPM Free Tier).`,
    };
  }
  if (SUPPORTED_LIVE_MODELS.has(trimmed)) {
    return {
      model: trimmed as "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1",
      substituted: false,
      notice: null,
    };
  }
  return {
    model: "gemini-live-1",
    substituted: true,
    notice: `Unknown live model "${trimmed}" routed to "gemini-live-1" (Stable default).`,
  };
}

export function resolveEffectiveLiveTransport(
  model: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1",
  preferred: GeminiLiveTransport,
): GeminiLiveTransport {
  if (model === "gemini-4-live") return "bidi-ws";
  if (model === "gemini-live-duplex-1") return "live-interactions";
  return preferred === "bidi-ws" ? "bidi-ws" : "live-interactions";
}

export function normalizeLiveThinkingLevel(
  model: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1",
  level: GeminiLiveThinkingLevel | undefined,
): GeminiLiveThinkingLevel {
  const clean: GeminiLiveThinkingLevel =
    level === "low" || level === "medium" || level === "high" || level === "minimal" ? level : "minimal";
  // gemini-live-duplex-1 rejects "minimal" with INVALID_ARGUMENT
  if (model === "gemini-live-duplex-1" && clean === "minimal") {
    return "low";
  }
  return clean;
}

function previewJson(value: unknown, maxLen = 420): string {
  try {
    const s = typeof value === "string" ? value : JSON.stringify(value);
    return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
  } catch {
    return String(value);
  }
}

function stripDataUrlPrefix(b64: string): string {
  return b64.includes(",") ? b64.slice(b64.indexOf(",") + 1) : b64;
}

interface PendingTurn {
  resolve: (result: {
    text: string;
    thoughts: string[];
    toolCalls: ToolCallTrace[];
    audioChunksB64: string[];
    tokensUsed: number;
  }) => void;
  reject: (err: Error) => void;
  textChunks: string[];
  transcriptMap: Map<string, string>;
  thoughts: string[];
  toolCalls: ToolCallTrace[];
  audioChunksB64: string[];
  baseUsageTokens: number;
  latestUsageTokens: number;
  startedAtMs: number;
  idleTimeoutMs: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  hardTimer: ReturnType<typeof setTimeout> | null;
  drainTimer: ReturnType<typeof setTimeout> | null;
  toolMap: Map<string, ToolSpec>;
  compactMode: boolean;
}

interface LiveInteractionsConn {
  id: string;
  send: (input: unknown) => Promise<void>;
  receive: () => AsyncGenerator<Record<string, unknown>>;
  complete: () => Promise<void>;
  detach: () => void;
  cancel: () => Promise<void>;
}

export class GeminiLiveSessionManager {
  readonly tpm: TpmBudgetGovernor;

  private ai: GoogleGenAI | null = null;
  private activeApiKey = "";
  private activeModel: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1" = "gemini-live-1";
  private requestedModelNotice: string | null = null;
  private activeTransport: GeminiLiveTransport = "live-interactions";
  private activeVoice = "Fola";
  private activeThinking: GeminiLiveThinkingLevel = "minimal";
  private activeOutputMode: "text+audio" | "text" = "text+audio";
  private activeLang: "en" | "th" = "en";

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
    // Server-side discrete text/image/audio/video tool turns use gemini-live-1 or gemini-4-live
    // (gemini-live-duplex-1 does not accept discrete mid-session `input` turns on server WS;
    // Duplex 1 is used natively via Browser WebRTC ephemeral tokens!).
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
    this.activeLang = lang;
    this.emitStatus(settings);

    const pendingConnect = (async (): Promise<LiveSessionStatus> => {
      try {
        // Pin v1beta everywhere (SDK >= 3.0.0 defaults to v1 which returns 404 for Live APIs!)
        this.ai = new GoogleGenAI({
          apiKey,
          apiVersion: "v1beta",
          httpOptions: { apiVersion: "v1beta", timeout: 20_000 },
        });
        this.activeApiKey = apiKey;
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
          const msg = err instanceof Error ? err.message : String(err);
          this.lastError = msg;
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
    const tools = this.getToolsFn();
    const liveTools = tools.map((t) => ({
      type: "function" as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));

    const languageCode = lang === "th" ? "th-TH" : "en-US";
    const createPayload: Record<string, unknown> = {
      model: this.activeModel,
      store: false, // Mandatory for all Live Interactions calls
      system_instruction: systemInstruction,
      tools: liveTools,
      generation_config: {
        thinking_level: this.activeThinking, // MUST be lowercase on Live Interactions
        speech_config: [{ voice: this.activeVoice, language: languageCode }], // MUST be an array
      },
      api_version: "v1beta",
    };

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

  private async pumpLiveInteractionsEvents(conn: LiveInteractionsConn, epoch: number): Promise<void> {
    try {
      for await (const raw of conn.receive()) {
        if (this.liveConn !== conn || this.sessionEpoch !== epoch) break;
        const event = raw as Record<string, unknown>;
        const evType = String(event.event_type ?? "");
        this.lastActivityAt = new Date().toISOString();

        if (evType === "interaction.requires_reconnection") {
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
            const msg = `Live reconnect exhausted after ${this.reconnectAttempts}/${LIVE_RECONNECT_MAX_ATTEMPTS} attempt(s).`;
            this.lastError = msg;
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
          return;
        }

        if (evType === "error") {
          const errObj = event.error as { code?: string; message?: string } | undefined;
          const msg = `${errObj?.code ?? "live_error"}: ${errObj?.message ?? JSON.stringify(event)}`;
          this.lastError = msg;
          console.warn(`[GeminiLive] Server error (${this.activeModel}): ${msg}`);
          if (this.pendingTurn) {
            const p = this.pendingTurn;
            this.pendingTurn = null;
            this.clearPendingTurnTimers(p);
            p.reject(new Error(msg));
          }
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

        if (evType === "output.transcript.delta" || evType === "output.transcript.stop") {
          this.touchPendingTurn(p);
          const source = String(event.source ?? "model");
          const tid = String(event.transcript_id ?? "default");
          const text = typeof event.text === "string" ? event.text : "";
          if (source === "model" && text) {
            const prev = p.transcriptMap.get(tid) ?? "";
            p.transcriptMap.set(tid, evType === "output.transcript.delta" ? prev + text : text.length >= prev.length ? text : prev);
          }
        } else if (evType === "step.delta") {
          this.touchPendingTurn(p);
          const delta = event.delta as { type?: string; text?: string; thought?: string } | undefined;
          if (delta?.type === "text" && delta.text) {
            p.textChunks.push(delta.text);
          } else if (delta?.type === "thought" && (delta.thought || delta.text)) {
            p.thoughts.push(delta.thought || delta.text || "");
          }
        } else if (evType === "output.audio.append") {
          this.touchPendingTurn(p);
          const data = typeof event.data === "string" ? event.data : "";
          if (data && this.activeOutputMode === "text+audio") {
            p.audioChunksB64.push(data);
          }
        } else if (evType === "output.audio.stop") {
          this.touchPendingTurn(p);
        } else if (evType === "output.interrupted") {
          const dropped = flushAudioBufferOnBargeIn(p.audioChunksB64);
          console.info(`[GeminiLive] LiveInteractions barge-in interrupted -> flushed ${dropped} buffered audio chunk(s).`);
          this.touchPendingTurn(p);
        } else if (evType === "interaction.status_update") {
          const status = String(event.status ?? "");
          const usage = event.usage as { total_tokens?: number; totalTokens?: number } | undefined;
          const totalTokens = Number(usage?.total_tokens ?? usage?.totalTokens ?? 0);
          if (totalTokens > 0) {
            p.latestUsageTokens = totalTokens;
            this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, totalTokens);
          }
          if (status === "in_progress" || status === "requires_action") {
            this.touchPendingTurn(p);
          } else if (status === "idle" || status === "completed") {
            // Brief 350ms drain so trailing output.transcript.stop / output.audio.append chunks are never clipped!
            this.schedulePendingTurnDrain(p, 350, `status=${status}`);
          } else if (status === "failed" || status === "cancelled") {
            this.pendingTurn = null;
            this.clearPendingTurnTimers(p);
            console.warn(`[GeminiLive] Live interaction ended abnormally: status=${status}`);
            p.reject(new Error(`Live interaction ended with status: ${status}`));
          }
        } else if (evType === "interaction.completed" || evType === "interaction.cancelled") {
          this.schedulePendingTurnDrain(p, 250, evType);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      console.warn(`[GeminiLive] LiveInteractions event pump error: ${msg}`);
      if (this.pendingTurn) {
        const p = this.pendingTurn;
        this.pendingTurn = null;
        this.clearPendingTurnTimers(p);
        p.reject(new Error(msg));
      }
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
    const args = (event.arguments && typeof event.arguments === "object"
      ? event.arguments
      : {}) as Record<string, unknown>;

    const tools = this.pendingTurn?.toolMap ?? new Map(this.getToolsFn().map((t) => [t.name, t]));
    const spec = tools.get(name);
    const t0 = performance.now();
    let ok = true;
    let result: unknown;

    if (!spec) {
      ok = false;
      result = { ok: false, error: "unknown_tool", tool: name, message: `Unknown tool: ${name}` };
    } else {
      const execOut = await executeToolWithTimeout(name, () => spec.execute(args), LIVE_TOOL_CALL_TIMEOUT_MS);
      ok = execOut.ok;
      result = execOut.result;
    }

    const compactLimit = this.pendingTurn?.compactMode ? 900 : 2800;
    const serialized = JSON.stringify(result);
    const trimmedResult =
      serialized.length > compactLimit
        ? { truncated: true, preview: serialized.slice(0, compactLimit) }
        : result;

    if (this.pendingTurn) {
      this.pendingTurn.toolCalls.push({
        id: callId,
        name,
        args,
        resultPreview: previewJson(result),
        durationMs: Number((performance.now() - t0).toFixed(1)),
        ok,
      });
    }

    if (this.liveConn !== conn || this.sessionEpoch !== epoch) return;
    try {
      await conn.send({
        event_type: "function_result",
        call_id: callId,
        name,
        is_error: !ok,
        result: trimmedResult,
      });
    } catch (sendErr) {
      if (this.sessionEpoch === epoch) {
        this.lastError = sendErr instanceof Error ? sendErr.message : String(sendErr);
      }
    }
  }

  private async openBidiGenerateContentWs(systemInstruction: string, epoch: number): Promise<void> {
    if (!this.ai) throw new Error("GoogleGenAI client not initialized");
    const tools = this.getToolsFn();
    const isThinkingActive = this.activeThinking !== "minimal";

    // BidiGenerateContent requires UPPERCASE thinkingLevel ("MINIMAL" | "LOW" | "MEDIUM" | "HIGH")
    const thinkingLevelUpper = this.activeThinking.toUpperCase() as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
    const functionDeclarations = tools.map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.parameters,
      ...(isThinkingActive ? { behavior: "NON_BLOCKING" as const } : {}),
    }));

    const wantAudio = this.activeOutputMode === "text+audio";
    const config: Record<string, unknown> = {
      responseModalities: [wantAudio ? Modality.AUDIO : Modality.TEXT],
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: [{ functionDeclarations }],
      thinkingConfig: { thinkingLevel: thinkingLevelUpper },
      ...(wantAudio
        ? {
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: this.activeVoice },
              },
            },
          }
        : {}),
    };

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
          if (this.pendingTurn) {
            const p = this.pendingTurn;
            this.pendingTurn = null;
            this.clearPendingTurnTimers(p);
            p.reject(new Error(msg));
          }
        },
        onclose: () => {
          if (this.sessionEpoch !== epoch || (openedSession && this.bidiSession !== openedSession)) return;
          this.connected = false;
          this.bidiSession = null;
          if (this.pendingTurn) {
            const p = this.pendingTurn;
            this.pendingTurn = null;
            this.clearPendingTurnTimers(p);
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

    // Handle GoAway proactive refresh warning (~57 min)
    if (msg.goAway) {
      this.reconnections += 1;
      this.connected = false;
    }

    // Track real token usage from usageMetadata
    const usageMeta = msg.usageMetadata as { totalTokenCount?: number } | undefined;
    if (usageMeta?.totalTokenCount && this.pendingTurn) {
      this.pendingTurn.latestUsageTokens = usageMeta.totalTokenCount;
      this.cumulativeSessionTokens = Math.max(this.cumulativeSessionTokens, usageMeta.totalTokenCount);
    }

    // Handle Function Calling on BidiGenerateContent
    const toolCall = msg.toolCall as {
      functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
    } | undefined;
    if (toolCall?.functionCalls && toolCall.functionCalls.length > 0 && this.bidiSession) {
      if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
      const tools = this.pendingTurn?.toolMap ?? new Map(this.getToolsFn().map((t) => [t.name, t]));
      const functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
      const compactLimit = this.pendingTurn?.compactMode ? 900 : 2800;

      for (const call of toolCall.functionCalls) {
        const callId = call.id || randomUUID();
        const name = call.name || "";
        const args = call.args ?? {};
        const spec = tools.get(name);
        const t0 = performance.now();
        let ok = true;
        let result: unknown;
        if (!spec) {
          ok = false;
          result = { ok: false, error: "unknown_tool", tool: name, message: `Unknown tool: ${name}` };
        } else {
          const execOut = await executeToolWithTimeout(name, () => spec.execute(args), LIVE_TOOL_CALL_TIMEOUT_MS);
          ok = execOut.ok;
          result = execOut.result;
        }
        if (this.pendingTurn) {
          this.touchPendingTurn(this.pendingTurn);
          this.pendingTurn.toolCalls.push({
            id: callId,
            name,
            args,
            resultPreview: previewJson(result),
            durationMs: Number((performance.now() - t0).toFixed(1)),
            ok,
          });
        }
        const raw = JSON.stringify(result);
        const safeOutput =
          raw.length > compactLimit ? { truncated: true, preview: raw.slice(0, compactLimit) } : { output: result };
        functionResponses.push({
          id: callId,
          name,
          response: ok ? safeOutput : { error: raw },
        });
      }

      this.bidiSession.sendToolResponse({ functionResponses });
      if (this.pendingTurn) this.touchPendingTurn(this.pendingTurn);
      return;
    }

    const p = this.pendingTurn;
    const sc = msg.serverContent as {
      interrupted?: boolean;
      modelTurn?: { parts?: Array<{ text?: string; thought?: boolean; inlineData?: { data?: string; mimeType?: string } }> };
      outputTranscription?: { text?: string };
      generationComplete?: boolean;
      turnComplete?: boolean;
      interactionStatus?: string;
    } | undefined;
    if (!p || !sc) return;

    if (sc.interrupted) {
      const dropped = flushAudioBufferOnBargeIn(p.audioChunksB64);
      console.info(`[GeminiLive] BidiWS barge-in interrupted -> flushed ${dropped} buffered audio chunk(s).`);
      this.touchPendingTurn(p);
      return;
    }

    if (sc.modelTurn?.parts) {
      this.touchPendingTurn(p);
      for (const part of sc.modelTurn.parts) {
        if (part.thought && part.text) {
          p.thoughts.push(part.text);
        } else if (part.text) {
          p.textChunks.push(part.text);
        }
        if (part.inlineData?.data && this.activeOutputMode === "text+audio") {
          p.audioChunksB64.push(part.inlineData.data);
        }
      }
    }

    if (sc.outputTranscription?.text) {
      this.touchPendingTurn(p);
      const prev = p.transcriptMap.get("bidi") ?? "";
      p.transcriptMap.set("bidi", prev + sc.outputTranscription.text);
    }

    if (sc.generationComplete) {
      this.touchPendingTurn(p);
    }

    // Under LOW/MEDIUM/HIGH thinking, wait for interactionStatus === "IDLE";
    // under MINIMAL/default, turnComplete === true ends the turn (after a brief 250ms trailing-chunk drain).
    const isThinkingActive = this.activeThinking !== "minimal";
    const done = isThinkingActive
      ? sc.interactionStatus === "IDLE"
      : Boolean(sc.turnComplete || sc.interactionStatus === "IDLE");
    if (done) {
      this.schedulePendingTurnDrain(p, 250, sc.turnComplete ? "bidi-turnComplete" : "bidi-IDLE");
    }
  }

  private clearPendingTurnTimers(p: PendingTurn): void {
    if (p.idleTimer) {
      clearTimeout(p.idleTimer);
      p.idleTimer = null;
    }
    if (p.hardTimer) {
      clearTimeout(p.hardTimer);
      p.hardTimer = null;
    }
    if (p.drainTimer) {
      clearTimeout(p.drainTimer);
      p.drainTimer = null;
    }
  }

  /**
   * Reset the inactivity/stall timer on every incoming chunk or tool execution so long SMC
   * spoken analyses never get cut off mid-sentence at a fixed 28s wall-clock boundary!
   */
  private touchPendingTurn(p: PendingTurn): void {
    if (this.pendingTurn !== p) return;
    if (p.drainTimer) {
      clearTimeout(p.drainTimer);
      p.drainTimer = null;
    }
    if (p.idleTimer) {
      clearTimeout(p.idleTimer);
    }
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
    this.clearPendingTurnTimers(p);
    const partialText =
      p.textChunks.join("").trim() || Array.from(p.transcriptMap.values()).join(" ").trim();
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
    if (this.pendingTurn === p) {
      this.pendingTurn = null;
    }
    this.clearPendingTurnTimers(p);
    const transcriptText = Array.from(p.transcriptMap.values()).join(" ").trim();
    const directText = p.textChunks.join("").trim();
    const text = directText || transcriptText;
    const tokensUsed = Math.max(0, p.latestUsageTokens - p.baseUsageTokens);
    const elapsedMs = Math.round(performance.now() - p.startedAtMs);
    console.info(
      `[GeminiLive] Turn OK (${this.activeModel}/${this.activeTransport}) reason=${reason} elapsed=${elapsedMs}ms chars=${text.length} audioChunks=${p.audioChunksB64.length} tools=${p.toolCalls.length} tok=${tokensUsed}`,
    );
    p.resolve({
      text,
      thoughts: p.thoughts,
      toolCalls: p.toolCalls,
      audioChunksB64: p.audioChunksB64,
      tokensUsed,
    });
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

      // 1. Pre-flight 65,000 TPM Governor Check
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

      // Reserve estimated tokens in sliding window before wire call
      this.tpm.record(estimatedTokens, "request");
      let dispatched = false;

      try {
        const lang = multimodal?.lang ?? (/[\u0E00-\u0E7F]/.test(prompt) ? "th" : "en");
        await this.ensureConnected(settings, systemInstruction, lang);

        // Resettable inactivity timeout (28s between incoming frames/tool calls) + 120s hard safety ceiling
        // so deep SMC analysis with tool calls + full spoken Thai output NEVER gets cut off mid-sentence!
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

        // Dispatch multimodal payload over active transport
        if (this.activeTransport === "live-interactions" && this.liveConn) {
          dispatched = true;
          if (multimodal?.videoFrameBase64) {
            await this.liveConn.send({
              event_type: "input.video.append",
              data: stripDataUrlPrefix(multimodal.videoFrameBase64),
            });
          }
          if (multimodal?.audioBase64) {
            const rawPcm = extractRawPcm16kBase64(multimodal.audioBase64);
            // Send in ~0.5s chunks (16,000 bytes raw PCM)
            const rawBuf = Buffer.from(rawPcm, "base64");
            const chunkBytes = 16_000;
            for (let i = 0; i < rawBuf.length; i += chunkBytes) {
              await this.liveConn.send({
                event_type: "input.audio.append",
                data: rawBuf.subarray(i, i + chunkBytes).toString("base64"),
              });
            }
            await this.liveConn.send({ event_type: "input.audio.stop" });
          }

          const contentParts: Array<Record<string, unknown>> = [];
          if (multimodal?.images?.length) {
            for (const img of multimodal.images) {
              contentParts.push({
                type: "image",
                data: stripDataUrlPrefix(img.dataB64),
                mime_type: img.mimeType || "image/jpeg",
              });
            }
          }
          if (prompt.trim()) {
            contentParts.push({ type: "text", text: prompt });
          }
          if (contentParts.length > 0) {
            await this.liveConn.send({
              event_type: "input",
              content: contentParts,
              mode: multimodal?.mode ?? "queue",
            });
          }
        } else if (this.activeTransport === "bidi-ws" && this.bidiSession) {
          dispatched = true;
          if (multimodal?.videoFrameBase64) {
            this.bidiSession.sendRealtimeInput({
              video: {
                data: stripDataUrlPrefix(multimodal.videoFrameBase64),
                mimeType: "image/jpeg",
              },
            });
          }
          if (multimodal?.images?.length) {
            for (const img of multimodal.images) {
              this.bidiSession.sendRealtimeInput({
                video: {
                  data: stripDataUrlPrefix(img.dataB64),
                  mimeType: img.mimeType || "image/jpeg",
                },
              });
            }
          }
          if (multimodal?.audioBase64) {
            const rawPcm = extractRawPcm16kBase64(multimodal.audioBase64);
            this.bidiSession.sendRealtimeInput({
              audio: {
                data: rawPcm,
                mimeType: "audio/pcm;rate=16000",
              },
            });
            this.bidiSession.sendRealtimeInput({ audioStreamEnd: true });
          }
          if (prompt.trim()) {
            this.bidiSession.sendRealtimeInput({ text: prompt });
          }
        } else {
          throw new Error("No active Gemini Live connection available.");
        }

        const completed = await turnPromise;

        // Reconcile conservative estimate against actual usage tokens reported by Gemini Live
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
          // Refund unused pre-flight reservation so failed connects never starve 65K TPM for 60s
          this.tpm.reconcile(estimatedTokens, 0);
        }
        const reason = err instanceof Error ? err.message : String(err);
        this.lastError = reason;
        // If socket broke, reset connection state so next turn reconnects cleanly
        await this.disconnect().catch(() => {});
        const tpmStatus = this.tpm.getStatus(this.pulseMeta.intervalSec);
        return {
          providerUsed: "local-quant",
          modelUsed: "deterministic-fallback",
          text: "",
          thoughts: [`Gemini Live (${this.activeModel}) fell back to Local Quant Engine: ${reason}`],
          toolCalls: [],
          durationMs: Number((performance.now() - started).toFixed(1)),
          fallbackReason: reason,
          tpmStatus,
        };
      }
    };

    // Serialize turns safely on the persistent WebSocket (unless immediate barge-in)
    if (params.multimodal?.mode === "immediate" && this.pendingTurn) {
      const p = this.pendingTurn;
      this.pendingTurn = null;
      this.clearPendingTurnTimers(p);
      this.finishPendingTurn(p, "immediate-barge-in");
    }

    const next = this.turnQueue.then(runTask, runTask);
    this.turnQueue = next.catch(() => undefined);
    return next;
  }

  /**
   * Mint an interaction-scoped ephemeral auth token (`auth_tokens/...`) on the server
   * so the browser can connect via direct native WebRTC (mic + webcam/screen/Vela-chart video +
   * 24 kHz live voice audio + `"events"` DataChannel Function Calling) WITHOUT ever exposing GEMINI_API_KEY!
   */
  async createBrowserWebRtcSession(params: {
    settings: LlmSettings;
    systemInstruction: string;
    lang?: "en" | "th";
    modelOverride?: string;
  }): Promise<{
    interactionId: string;
    authToken: string;
    model: string;
    voice: string;
    language: string;
    thinkingLevel: GeminiLiveThinkingLevel;
    webrtcUrl: string;
    notice: string | null;
  }> {
    const apiKey = params.settings.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required to mint a Browser WebRTC Gemini Live session token.");
    }

    const { model: sanitized, notice } = sanitizeGeminiLiveModel(params.modelOverride || params.settings.liveModel);
    // WebRTC Live Interactions supports gemini-live-1 and gemini-live-duplex-1
    // (if user picked gemini-4-live, use gemini-live-1 for browser WebRTC since gemini-4-live is Bidi WS only)
    let activeWebrtcModel: "gemini-live-1" | "gemini-live-duplex-1" =
      sanitized === "gemini-live-duplex-1" ? "gemini-live-duplex-1" : "gemini-live-1";
    let thinkingLevel = normalizeLiveThinkingLevel(activeWebrtcModel, params.settings.liveThinkingLevel);
    const voice = params.settings.liveVoice || "Fola";
    const language = params.lang === "th" ? "th-TH" : "en-US";

    const serverAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        apiVersion: "v1beta",
        timeout: 12_000,
        retryOptions: { attempts: 1 },
      },
    });

    const liveTools = this.getToolsFn().map((t) => ({
      type: "function" as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));

    const voiceSystemInstruction = [
      params.systemInstruction,
      params.lang === "th"
        ? "Live Voice Mode: พูดสรุปวิเคราะห์ให้จบครบทุกประเด็นอย่างชัดเจนและต่อเนื่อง (โครงสร้างตลาด SMC/OB/FVG, แนวรับ-แนวต้าน, แผนเข้าเทรด SL/TP) ไม่ตัดจบกลางประโยค และไม่ต้องอ่านสัญลักษณ์ Markdown"
        : "Live Voice Mode: Deliver a complete, clear, natural spoken analysis covering structure, key SMC zones, and trade plan without cutting off mid-sentence or reading markdown symbols aloud.",
    ].join("\n");

    const buildCreatePayload = (
      targetModel: "gemini-live-1" | "gemini-live-duplex-1",
      targetThinking: GeminiLiveThinkingLevel,
      withLowVad: boolean,
    ): Record<string, unknown> => ({
      model: targetModel,
      store: false,
      system_instruction: voiceSystemInstruction,
      tools: liveTools,
      generation_config: {
        thinking_level: targetThinking,
        speech_config: [{ voice, language }],
        ...(withLowVad && targetModel === "gemini-live-1"
          ? { audio_config: { start_of_speech_sensitivity: "low" } }
          : {}),
      },
      api_version: "v1beta",
    });

    let interaction: { id?: string } | undefined;
    let fallbackNotice: string | null = null;
    try {
      interaction = (await serverAi.interactions.create(
        buildCreatePayload(activeWebrtcModel, thinkingLevel, true) as Parameters<typeof serverAi.interactions.create>[0],
        { maxRetries: 0 },
      )) as unknown as { id?: string };
    } catch (vadErr) {
      const errMsg = vadErr instanceof Error ? vadErr.message : String(vadErr);
      const isRateLimited = /(429|RESOURCE_EXHAUSTED|Rate limit|quota)/i.test(errMsg);
      const isAuthErr = /(401|403|UNAUTHENTICATED|PERMISSION_DENIED|API key)/i.test(errMsg);

      if (isRateLimited && activeWebrtcModel === "gemini-live-1") {
        // Auto-fallback to separate gemini-live-duplex-1 Free-Tier bucket when gemini-live-1 hits daily RPD cap
        console.warn(`[GeminiLive] gemini-live-1 rate-limited; falling back once to gemini-live-duplex-1`);
        activeWebrtcModel = "gemini-live-duplex-1";
        thinkingLevel = normalizeLiveThinkingLevel("gemini-live-duplex-1", params.settings.liveThinkingLevel);
        fallbackNotice = "gemini-live-1 reached its daily Free-Tier RPD cap — automatically switched WebRTC to gemini-live-duplex-1.";
        interaction = (await serverAi.interactions.create(
          buildCreatePayload(activeWebrtcModel, thinkingLevel, false) as Parameters<typeof serverAi.interactions.create>[0],
          { maxRetries: 0 },
        )) as unknown as { id?: string };
      } else if (!isRateLimited && !isAuthErr && activeWebrtcModel === "gemini-live-1") {
        console.warn(
          `[GeminiLive] WebRTC create with audio_config.start_of_speech_sensitivity=low failed (${errMsg}), retrying with default audio_config`,
        );
        interaction = (await serverAi.interactions.create(
          buildCreatePayload(activeWebrtcModel, thinkingLevel, false) as Parameters<typeof serverAi.interactions.create>[0],
          { maxRetries: 0 },
        )) as unknown as { id?: string };
      } else {
        throw vadErr;
      }
    }

    if (!interaction?.id) {
      throw new Error("Failed to create Live Interaction for browser WebRTC.");
    }

    const tokenRes = (await serverAi.interactions.authTokens.create(
      interaction.id,
      { api_version: "v1beta" },
      { maxRetries: 0 },
    )) as unknown as { auth_token?: string };

    if (!tokenRes?.auth_token) {
      throw new Error("Failed to mint interaction-scoped auth_token.");
    }

    // Track initial session creation in TPM governor
    this.tpm.record(450, "request");

    return {
      interactionId: interaction.id,
      authToken: tokenRes.auth_token,
      model: activeWebrtcModel,
      voice,
      language,
      thinkingLevel,
      webrtcUrl: `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(interaction.id)}:webrtc`,
      notice:
        fallbackNotice ??
        (sanitized === "gemini-4-live"
          ? "Browser WebRTC uses gemini-live-1 (Live Interactions v1beta); server Bidi WS continues using gemini-4-live."
          : notice),
    };
  }

  async disconnect(): Promise<void> {
    this.sessionEpoch += 1;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.connecting = false;
    this.connectPromise = null;
    this.connectPromiseHash = "";
    if (this.pendingTurn) {
      const p = this.pendingTurn;
      this.pendingTurn = null;
      this.clearPendingTurnTimers(p);
      p.reject(new Error("Gemini Live session disconnected."));
    }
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
