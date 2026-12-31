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

export {
  LIVE_RECONNECT_BASE_MS,
  LIVE_RECONNECT_MAX_MS,
  LIVE_RECONNECT_MAX_ATTEMPTS,
  computeLiveReconnectDelayMs,
  computeLiveReconnectPlan,
  isTransientLiveNetworkDrop,
  buildReconnectSystemInstruction,
} from "./live-reconnect.js";

export const LIVE_TOOL_CALL_TIMEOUT_MS = 10_000;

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
