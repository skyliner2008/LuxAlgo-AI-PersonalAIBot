export interface WsBackoffOptions {
  baseMs?: number;
  maxMs?: number;
  jitterRatio?: number;
  random?: number;
}

/**
 * Exponential backoff delay with bounded jitter for WebSocket reconnections.
 * Attempt 0 -> 1s, 1 -> 2s, 2 -> 4s, 3 -> 8s, 4 -> 16s, 5+ -> 30s cap (before jitter).
 */
export function computeWsBackoffMs(attempt: number, options?: WsBackoffOptions): number {
  const baseMs = options?.baseMs ?? 1_000;
  const maxMs = options?.maxMs ?? 30_000;
  const jitterRatio = Math.max(0, Math.min(0.5, options?.jitterRatio ?? 0.2));
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = Math.min(maxMs, baseMs * 2 ** Math.min(safeAttempt, 10));
  const rand = options?.random ?? Math.random();
  const clampedRand = Math.max(0, Math.min(1, rand));
  const factor = 1 + (clampedRand * 2 - 1) * jitterRatio;
  return Math.max(250, Math.round(Math.min(maxMs, raw * factor)));
}

/** Returns true when no WS frame/pong arrived within `staleThresholdMs`. */
export function isWsFeedStale(lastMessageAtMs: number, nowMs: number, staleThresholdMs = 60_000): boolean {
  if (!Number.isFinite(lastMessageAtMs) || lastMessageAtMs <= 0) return false;
  return nowMs - lastMessageAtMs > staleThresholdMs;
}
