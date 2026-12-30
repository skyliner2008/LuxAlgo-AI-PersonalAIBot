/**
 * Gemini Free-Tier model cascades, cooldown tracking, error classification,
 * and timeout/preview utilities extracted from `packages/llm-router/src/router.ts`
 * (Wave 105, Cycle 591) — strict acyclic DAG, zero API/behavior drift.
 */

const DEPRECATED_GEMINI_PREFIXES = ["gemini-1.5", "gemini-2.0", "gemini-2.5", "gemini-4-argon"];
const PAID_ONLY_GEMINI_MODELS = new Set(["gemini-4-neon", "gemini-4-carbon"]);

export const DAILY_RPD_COOLDOWN_MS = 15 * 60_000;
export const RATE_LIMIT_COOLDOWN_MS = 60_000;
export const TIMEOUT_COOLDOWN_MS = 45_000;
export const TRANSIENT_SERVER_COOLDOWN_MS = 30_000;

/** Complexity-based Free-Tier cascades (mirrors Mobile `GeminiAutoRouterHelper` — 500 RPD Flash-Lite first!). */
const FREE_TIER_SIMPLE_CASCADE = [
  "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
  "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
] as const;

const FREE_TIER_DEEP_CASCADE = [
  "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD (High-quota primary, avoids burning 20 RPD buckets)
  "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
  "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
  "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
  "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
  "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
] as const;

const modelCooldownUntil = new Map<string, number>();

export function isFatalGeminiAuthError(message: string | null | undefined): boolean {
  const m = (message ?? "").toLowerCase();
  return (
    m.includes("api_key_invalid") ||
    m.includes("api key not valid") ||
    m.includes("invalid api key") ||
    m.includes("http 401") ||
    m.includes("http 403") ||
    m.includes("permission_denied") ||
    m.includes("unauthenticated")
  );
}

/** Exact parity with Mobile `GeminiAutoRouterHelper.classifyErrorCooldownMs`. */
export function classifyGeminiErrorCooldownMs(errorMsg: string | null | undefined): number {
  if (isFatalGeminiAuthError(errorMsg)) return 0;
  const m = (errorMsg ?? "").toLowerCase();
  if (
    m.includes("per day") ||
    m.includes("perday") ||
    m.includes("requests per day") ||
    m.includes("daily limit") ||
    m.includes(" rpd")
  ) {
    return DAILY_RPD_COOLDOWN_MS;
  }
  if (
    m.includes("429") ||
    m.includes("quota") ||
    m.includes("rate_limit") ||
    m.includes("resource_exhausted") ||
    m.includes("too_many_requests")
  ) {
    return RATE_LIMIT_COOLDOWN_MS;
  }
  if (m.includes("timed out") || m.includes("timeout")) {
    return TIMEOUT_COOLDOWN_MS;
  }
  if (
    m.includes("503") ||
    m.includes("service_unavailable") ||
    m.includes("high demand") ||
    m.includes("overloaded") ||
    m.includes("http 500") ||
    m.includes("http 502") ||
    m.includes("http 504") ||
    m.includes("bad gateway") ||
    m.includes("internal error")
  ) {
    return TRANSIENT_SERVER_COOLDOWN_MS;
  }
  return 0;
}

export function earliestGeminiRetrySec(
  cascade: readonly string[],
  cooldownMap: ReadonlyMap<string, number> = modelCooldownUntil,
  nowMs = Date.now(),
): number | null {
  let minRem: number | null = null;
  for (const model of cascade) {
    const until = cooldownMap.get(model);
    if (until === undefined) continue;
    const rem = until - nowMs;
    if (rem > 0 && (minRem === null || rem < minRem)) minRem = rem;
  }
  return minRem !== null ? Math.max(1, Math.ceil(minRem / 1000)) : null;
}

export function noteGeminiModelCooldown(model: string, errorMsg: string | null | undefined, nowMs = Date.now()): number {
  const ms = classifyGeminiErrorCooldownMs(errorMsg);
  if (ms > 0) modelCooldownUntil.set(model, nowMs + ms);
  return ms;
}

export function isGeminiModelOnCooldown(model: string, nowMs = Date.now()): number | null {
  const until = modelCooldownUntil.get(model);
  if (until === undefined) return null;
  const rem = until - nowMs;
  if (rem <= 0) {
    modelCooldownUntil.delete(model);
    return null;
  }
  return rem;
}

export function resetGeminiModelCooldowns(): void {
  modelCooldownUntil.clear();
}

export function classifyWebTaskCascade(prompt: string): readonly string[] {
  const lower = prompt.toLowerCase();
  const isDeep =
    prompt.length >= 160 ||
    ["360", "smc", "order block", "fvg", "liquidity", "strategy", "4-agent", "แผนเทรด", "กลยุทธ์"].some((k) =>
      lower.includes(k),
    );
  return isDeep ? FREE_TIER_DEEP_CASCADE : FREE_TIER_SIMPLE_CASCADE;
}

export function sanitizeGeminiModel(model: string): { model: string; substituted: boolean } {
  const trimmed = (model || "").trim();
  if (!trimmed || DEPRECATED_GEMINI_PREFIXES.some((p) => trimmed.startsWith(p)) || PAID_ONLY_GEMINI_MODELS.has(trimmed)) {
    return { model: "gemini-3.5-flash-lite", substituted: Boolean(trimmed) };
  }
  return { model: trimmed, substituted: false };
}

export function previewJson(value: unknown, maxLen = 420): string {
  try {
    const s = typeof value === "string" ? value : JSON.stringify(value);
    return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
  } catch {
    return String(value);
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
