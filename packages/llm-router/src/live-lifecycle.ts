/**
 * Pure Gemini Live lifecycle helpers: model/transport sanitization, bounded jittered
 * reconnect backoff (`1s -> 30s`), tool-call timeout guard, barge-in audio flush,
 * and pending-turn timer cleanup. Extracted from `live-engine.ts` (Cycle 349).
 */

import type { GeminiLiveThinkingLevel, GeminiLiveTransport, ToolCallTrace, ToolSpec } from "./types.js";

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

export interface LiveToolTimeoutResult {
  ok: boolean;
  timedOut: boolean;
  result: unknown;
}

export interface PendingTurn {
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

/**
 * Deterministic bounded exponential backoff with symmetric jitter (`1s -> 30s`)
 * for Gemini Live WebSocket reconnection loops.
 */
export function computeLiveReconnectDelayMs(
  attempt: number,
  options?: { baseMs?: number; maxMs?: number; jitterFraction?: number; randomValue?: number },
): number {
  const baseMs = Number.isFinite(options?.baseMs) && (options?.baseMs ?? 0) > 0 ? options!.baseMs! : LIVE_RECONNECT_BASE_MS;
  const maxMs = Math.max(
    baseMs,
    Number.isFinite(options?.maxMs) && (options?.maxMs ?? 0) > 0 ? options!.maxMs! : LIVE_RECONNECT_MAX_MS,
  );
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
      const safeTool =
        (typeof toolName === "string" ? toolName : "")
          .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
          .trim() || "unknown_tool";
      return {
        ok: false,
        timedOut: true,
        result: {
          ok: false,
          error: "tool_timeout",
          tool: safeTool,
          timeoutMs: safeTimeoutMs,
          message: `Tool "${safeTool}" exceeded ${(safeTimeoutMs / 1000).toFixed(1)}s timeout; continuing live voice turn.`,
        },
      };
    }
    return { ok: true, timedOut: false, result: outcome };
  } catch (err) {
    const norm = normalizeLiveToolErrorPayload(toolName, err);
    return {
      ok: false,
      timedOut: norm.timedOut,
      result: {
        ok: false,
        error: norm.timedOut ? "tool_timeout" : "tool_error",
        tool: norm.tool,
        message: norm.error,
      },
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Flushes buffered 24kHz PCM chunks in-place on user barge-in and returns dropped count. */
export function flushAudioBufferOnBargeIn(audioChunksB64: string[]): number {
  if (!Array.isArray(audioChunksB64)) return 0;
  const dropped = audioChunksB64.length;
  audioChunksB64.length = 0;
  return dropped;
}

/**
 * Full turn-continuity barge-in flush: drops queued PCM chunks, clears stale partial
 * text/transcript buffers, and cancels any pending drain/idle/hard timers.
 */
export function flushPendingTurnOnBargeIn(p: PendingTurn | null | undefined): {
  droppedAudioChunks: number;
  droppedTextChunks: number;
  droppedTranscriptEntries: number;
} {
  if (!p) {
    return { droppedAudioChunks: 0, droppedTextChunks: 0, droppedTranscriptEntries: 0 };
  }
  const droppedAudioChunks = flushAudioBufferOnBargeIn(p.audioChunksB64);
  const droppedTextChunks = p.textChunks.length;
  const droppedTranscriptEntries = p.transcriptMap.size;
  p.textChunks.length = 0;
  p.transcriptMap.clear();
  clearPendingTurnTimers(p);
  return { droppedAudioChunks, droppedTextChunks, droppedTranscriptEntries };
}

/**
 * Bounded reconnect decision helper preventing infinite retry loops and blocking
 * non-transient auth/quota errors (400/401/403/404/429).
 */
export function computeLiveReconnectPlan(
  attempt: number,
  errorMessage: string | null | undefined,
  options?: { maxAttempts?: number; baseMs?: number; maxMs?: number; jitterFraction?: number; randomValue?: number },
): { shouldReconnect: boolean; delayMs: number; attemptsRemaining: number } {
  const maxAttempts =
    Number.isFinite(options?.maxAttempts) && (options?.maxAttempts ?? 0) >= 0
      ? Math.floor(options!.maxAttempts!)
      : LIVE_RECONNECT_MAX_ATTEMPTS;
  const safeAttempt = Math.max(0, Math.floor(Number.isFinite(attempt) ? attempt : 0));
  if (safeAttempt >= maxAttempts || !isTransientLiveNetworkDrop(errorMessage)) {
    return { shouldReconnect: false, delayMs: 0, attemptsRemaining: Math.max(0, maxAttempts - safeAttempt) };
  }
  return {
    shouldReconnect: true,
    delayMs: computeLiveReconnectDelayMs(safeAttempt, options),
    attemptsRemaining: Math.max(0, maxAttempts - safeAttempt - 1),
  };
}

export function sanitizeGeminiLiveModel(requested: string): {
  model: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1";
  substituted: boolean;
  notice: string | null;
} {
  const trimmed = (typeof requested === "string" ? requested : "")
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .trim();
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

export function previewJson(value: unknown, maxLen = 420): string {
  const cap = Number.isFinite(maxLen) && maxLen >= 1 ? Math.floor(maxLen) : 420;
  let s: string;
  try {
    s = typeof value === "string" ? value : (JSON.stringify(value) ?? String(value));
  } catch {
    s = String(value);
  }
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "");
  if (s.length <= cap) return s;
  let end = cap;
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end)}…`;
}

export function stripDataUrlPrefix(b64: string): string {
  return b64.includes(",") ? b64.slice(b64.indexOf(",") + 1) : b64;
}

export function clearPendingTurnTimers(p: PendingTurn): void {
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

export function resolveTurnText(p: PendingTurn): string {
  const hiddenRe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
  const transcriptText = Array.from(p.transcriptMap.values())
    .map((s) => (typeof s === "string" ? s.replace(hiddenRe, "").trim() : ""))
    .filter(Boolean)
    .join(" ");
  const directText = p.textChunks
    .map((s) => (typeof s === "string" ? s.replace(hiddenRe, "") : ""))
    .join("")
    .trim();
  return directText || transcriptText;
}

/**
 * Detects transient mid-session network/socket drops eligible for bounded auto-reconnect,
 * while returning `false` for deterministic auth/quota/config failures (400/401/403/404/429).
 * Exact parity with Mobile `GeminiVoiceSessionHelper.isTransientNetworkDrop`.
 */
export function isTransientLiveNetworkDrop(message: string | null | undefined): boolean {
  const m = (typeof message === "string" ? message : "")
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .toLowerCase()
    .trim();
  if (!m) return false;
  if (
    m.includes("400") ||
    m.includes("401") ||
    m.includes("403") ||
    m.includes("404") ||
    m.includes("429") ||
    m.includes("quota") ||
    m.includes("api key") ||
    m.includes("audiorecord") ||
    m.includes("audiotrack")
  ) {
    return false;
  }
  return (
    m.includes("connection reset") ||
    m.includes("econnreset") ||
    m.includes("etimedout") ||
    m.includes("broken pipe") ||
    m.includes("eofexception") ||
    m.includes("socket") ||
    m.includes("network is unreachable") ||
    m.includes("software caused connection abort") ||
    m.includes("closed unexpectedly") ||
    m.includes("timed out") ||
    m.includes("408") ||
    m.includes("502") ||
    m.includes("503") ||
    m.includes("504") ||
    m.includes("service unavailable") ||
    m.includes("bad gateway") ||
    m.includes("gateway timeout")
  );
}

/**
 * Appends a compact, bounded continuity recap of the previous turn so a reconnected
 * Gemini Live Voice session resumes seamlessly without losing conversational context.
 * Exact parity with Mobile `GeminiVoiceSessionHelper.buildReconnectSystemInstruction`.
 */
export function buildReconnectSystemInstruction(
  baseInstruction: string,
  lastUserTurn: string,
  lastAiTurn: string,
  maxCharsPerTurn = 300,
): string {
  const cap = Number.isFinite(maxCharsPerTurn) && maxCharsPerTurn >= 1 ? Math.floor(maxCharsPerTurn) : 300;
  const safeBase = typeof baseInstruction === "string"
    ? baseInstruction.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    : "";
  const marker = "[Session Reconnect Context";
  const markerIdx = safeBase.indexOf(marker);
  const cleanBase = (markerIdx >= 0 ? safeBase.slice(0, markerIdx) : safeBase).trimEnd();
  const sanitize = (s: string) => {
    if (typeof s !== "string") return "";
    const cleaned = s
      .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ")
      .replace(/\[Session Reconnect Context[^\]]*\]?/gi, " ")
      .replace(/-\s*Previous\s+(?:user|assistant)\s+turn\s*:/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length <= cap) return cleaned;
    let cut = cleaned.slice(0, cap);
    const lastCode = cut.charCodeAt(cut.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut = cut.slice(0, -1);
    }
    return cut.trimEnd();
  };
  const u = sanitize(lastUserTurn);
  const a = sanitize(lastAiTurn);
  if (!u && !a) return cleanBase;
  const lines = [
    cleanBase,
    "",
    "[Session Reconnect Context — resume naturally without repeating the greeting]",
  ];
  if (u) lines.push(`- Previous user turn: ${u}`);
  if (a) lines.push(`- Previous assistant turn: ${a}`);
  return lines.join("\n");
}

/**
 * Safely releases all pending timers, partial audio/text buffers, and in-flight tool map entries
 * when a Gemini Live tool call times out, returns malformed JSON, or throws unexpectedly.
 */
export function releasePendingTurnOnToolError(p: PendingTurn | null | undefined): {
  released: boolean;
  clearedToolEntries: number;
  droppedAudioChunks: number;
  droppedTextChunks: number;
} {
  if (!p) {
    return { released: false, clearedToolEntries: 0, droppedAudioChunks: 0, droppedTextChunks: 0 };
  }
  clearPendingTurnTimers(p);
  const droppedAudioChunks = p.audioChunksB64.length;
  const droppedTextChunks = p.textChunks.length;
  const clearedToolEntries = p.toolMap.size;
  p.audioChunksB64.length = 0;
  p.textChunks.length = 0;
  p.transcriptMap.clear();
  p.toolMap.clear();
  return { released: true, clearedToolEntries, droppedAudioChunks, droppedTextChunks };
}

/**
 * Normalizes any thrown tool error or non-JSON failure into a safe, bounded structured payload
 * so the Live Voice model receives clean error context without crashing or leaking control chars.
 */
export function normalizeLiveToolErrorPayload(
  toolName: string,
  err: unknown,
  maxLen = 240,
): { ok: false; tool: string; error: string; timedOut: boolean } {
  const safeTool =
    (typeof toolName === "string" ? toolName : "")
      .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
      .trim() || "unknown_tool";
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : String(err ?? "");
  const cleaned = raw.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ").replace(/\s+/g, " ").trim();
  const cap = Number.isFinite(maxLen) && maxLen >= 1 ? Math.floor(maxLen) : 240;
  const src = cleaned || "Tool execution failed";
  let end = Math.min(src.length, cap);
  if (end < src.length && end > 0) {
    const last = src.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  }
  const bounded = src.slice(0, end);
  const lower = bounded.toLowerCase();
  const timedOut = lower.includes("timed out") || lower.includes("timeout") || lower.includes("etimedout");
  return { ok: false, tool: safeTool, error: bounded, timedOut };
}
