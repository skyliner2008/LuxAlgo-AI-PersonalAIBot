/**
 * Signal-Freshness & Stale-TTL Decay Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/SignalFreshnessGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or negative timestamps / invalid TTL bounds (`signalTimestampMs < 0`, `nowMs < 0`,
 *    `taperAfterMs < 0`, `maxTtlMs <= 0`, `taperAfterMs > maxTtlMs`, `maxFutureSkewMs < 0`)
 *    fail closed (`INVALID_SIGNAL_INPUT`, `INVALID_SIGNAL_PARAMS`, `0x`).
 *  - Future-skewed signals (`signalTimestampMs > nowMs + maxFutureSkewMs`) fail closed
 *    (`SIGNAL_FRESHNESS_BLOCKED`, `FUTURE_SIGNAL_TIMESTAMP`, `0x`).
 *  - Mild clock skew within `[0, maxFutureSkewMs]` clamps `ageMs` to `0`.
 *  - `ageMs > maxTtlMs` -> `SIGNAL_EXPIRED_BLOCKED` (`SIGNAL_TTL_EXCEEDED`, `0x`).
 *  - `ageMs > taperAfterMs` -> `SIGNAL_AGING_TAPER_HALF` (`SIGNAL_STALE_TAPER`, capped `<= 1.0x`).
 *  - Otherwise -> `CLEAR_FRESH` (`1.0x`).
 */

export const SIGNAL_DEFAULT_TAPER_AFTER_MS = 120_000; // 2m
export const SIGNAL_DEFAULT_MAX_TTL_MS = 300_000; // 5m
export const SIGNAL_DEFAULT_TAPER_SCALE = 0.5;
export const SIGNAL_DEFAULT_MAX_FUTURE_SKEW_MS = 5_000; // 5s

export type SignalFreshnessBand =
  | "EXIT_EXEMPT"
  | "INVALID_SIGNAL_INPUT"
  | "SIGNAL_FRESHNESS_BLOCKED"
  | "SIGNAL_EXPIRED_BLOCKED"
  | "SIGNAL_AGING_TAPER_HALF"
  | "CLEAR_FRESH";

export type SignalFreshnessReason =
  | "INVALID_SIGNAL_PARAMS"
  | "FUTURE_SIGNAL_TIMESTAMP"
  | "SIGNAL_TTL_EXCEEDED"
  | "SIGNAL_STALE_TAPER";

export interface SignalFreshnessInput {
  signalTimestampMs: number;
  nowMs: number;
  taperAfterMs?: number;
  maxTtlMs?: number;
  maxFutureSkewMs?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface SignalFreshnessResult {
  allowed: boolean;
  band: SignalFreshnessBand;
  reason: SignalFreshnessReason | null;
  ageMs: number;
  remainingTtlMs: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateSignalFreshnessGuard(input: SignalFreshnessInput): SignalFreshnessResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : SIGNAL_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      ageMs: 0,
      remainingTtlMs: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperAfterMs = input.taperAfterMs ?? SIGNAL_DEFAULT_TAPER_AFTER_MS;
  const maxTtlMs = input.maxTtlMs ?? SIGNAL_DEFAULT_MAX_TTL_MS;
  const maxFutureSkewMs = input.maxFutureSkewMs ?? SIGNAL_DEFAULT_MAX_FUTURE_SKEW_MS;

  if (
    !Number.isFinite(input.signalTimestampMs) ||
    !Number.isFinite(input.nowMs) ||
    !Number.isFinite(taperAfterMs) ||
    !Number.isFinite(maxTtlMs) ||
    !Number.isFinite(maxFutureSkewMs) ||
    input.signalTimestampMs < 0 ||
    input.nowMs < 0 ||
    taperAfterMs < 0 ||
    maxTtlMs <= 0 ||
    taperAfterMs > maxTtlMs ||
    maxFutureSkewMs < 0
  ) {
    return {
      allowed: false,
      band: "INVALID_SIGNAL_INPUT",
      reason: "INVALID_SIGNAL_PARAMS",
      ageMs: 0,
      remainingTtlMs: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const rawAgeMs = input.nowMs - input.signalTimestampMs;
  if (rawAgeMs < -maxFutureSkewMs) {
    return {
      allowed: false,
      band: "SIGNAL_FRESHNESS_BLOCKED",
      reason: "FUTURE_SIGNAL_TIMESTAMP",
      ageMs: rawAgeMs,
      remainingTtlMs: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const ageMs = rawAgeMs < 0 ? 0 : rawAgeMs;
  const remainingTtlMs = Math.max(0, maxTtlMs - ageMs);

  if (ageMs > maxTtlMs) {
    return {
      allowed: false,
      band: "SIGNAL_EXPIRED_BLOCKED",
      reason: "SIGNAL_TTL_EXCEEDED",
      ageMs,
      remainingTtlMs: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (ageMs > taperAfterMs) {
    return {
      allowed: true,
      band: "SIGNAL_AGING_TAPER_HALF",
      reason: "SIGNAL_STALE_TAPER",
      ageMs,
      remainingTtlMs,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FRESH",
    reason: null,
    ageMs,
    remainingTtlMs,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
