/**
 * Pure Gemini Live reconnection helpers: bounded jittered exponential backoff
 * (`1s -> 30s`), transient network-drop detection, and idempotent session-recap
 * system instruction builder. Extracted from `live-lifecycle.ts` (Cycle 806).
 */

export const LIVE_RECONNECT_BASE_MS = 1_000;
export const LIVE_RECONNECT_MAX_MS = 30_000;
export const LIVE_RECONNECT_MAX_ATTEMPTS = 5;

const LIVE_HIDDEN_CTRL_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const LIVE_PRESERVE_NL_HIDDEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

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

/**
 * Detects transient mid-session network/socket drops eligible for bounded auto-reconnect,
 * while returning `false` for deterministic auth/quota/config failures (400/401/403/404/429).
 * Exact parity with Mobile `GeminiVoiceSessionHelper.isTransientNetworkDrop`.
 */
export function isTransientLiveNetworkDrop(message: string | null | undefined): boolean {
  const m = (typeof message === "string" ? message : "")
    .replace(LIVE_HIDDEN_CTRL_RE, "")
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
    ? baseInstruction.replace(LIVE_PRESERVE_NL_HIDDEN_RE, "")
    : "";
  const marker = "[Session Reconnect Context";
  const markerIdx = safeBase.indexOf(marker);
  const cleanBase = (markerIdx >= 0 ? safeBase.slice(0, markerIdx) : safeBase).trimEnd();
  const sanitize = (s: string) => {
    if (typeof s !== "string") return "";
    const cleaned = s
      .replace(LIVE_HIDDEN_CTRL_RE, " ")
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
