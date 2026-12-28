/**
 * Consecutive-Loss Cool-Off & Recovery Ramp Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Rules (default thresholds):
 *  - Walk chronological `closedTradePnls` backwards from newest trade:
 *    - `pnl > breakevenEpsilon` stops the streak (win resets streak to `0`).
 *    - `pnl < -breakevenEpsilon` increments `consecutiveLosses`.
 *    - `|pnl| <= breakevenEpsilon` skips breakeven (neither breaks nor increments).
 *  - `consecutiveLosses < taperAtLosses` (default `3`) -> `CLEAR_FULL` (`1.0x`).
 *  - `taperAtLosses <= consecutiveLosses < cooldownAtLosses` (default `[3, 5)`) ->
 *    `STREAK_TAPER_HALF` (`taperScale`, default `0.5x`, capped strictly `<= 1.0x`).
 *  - `consecutiveLosses >= cooldownAtLosses` (default `>= 5`):
 *    - Missing `lastLossTimestampMs` or `nowMs < lastLossTimestampMs + cooldownMs` ->
 *      `COOLDOWN_BLOCKED` (`0.0x`, fail-safe active cool-off).
 *    - `nowMs >= lastLossTimestampMs + cooldownMs` ->
 *      `RECOVERY_RAMP_HALF` (`recoveryScale`, default `0.5x`, capped strictly `<= 1.0x`)
 *      until the first winning trade resets `consecutiveLosses` to `0` (`CLEAR_FULL`).
 *  - Invalid runtime inputs fail closed (`INVALID_LOSS_STREAK_INPUT`, `0.0x`).
 *  - `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Mobile `LossStreakRecoveryGuard.kt`.
 */

export const LOSS_STREAK_DEFAULT_TAPER_AT = 3;
export const LOSS_STREAK_DEFAULT_COOLDOWN_AT = 5;
export const LOSS_STREAK_DEFAULT_COOLDOWN_MS = 4 * 60 * 60 * 1000;
export const LOSS_STREAK_DEFAULT_TAPER_SCALE = 0.5;
export const LOSS_STREAK_DEFAULT_RECOVERY_SCALE = 0.5;
export const LOSS_STREAK_DEFAULT_BREAKEVEN_EPS = 1e-9;

export type LossStreakBand =
  | "EXIT_EXEMPT"
  | "INVALID_LOSS_STREAK_INPUT"
  | "CLEAR_FULL"
  | "STREAK_TAPER_HALF"
  | "COOLDOWN_BLOCKED"
  | "RECOVERY_RAMP_HALF";

export type LossStreakReason =
  | "INVALID_LOSS_STREAK_PARAMS"
  | "LOSS_STREAK_TAPERED"
  | "LOSS_STREAK_COOLDOWN_ACTIVE"
  | "LOSS_STREAK_RECOVERY_RAMP";

export interface LossStreakInput {
  closedTradePnls: number[];
  nowMs: number;
  lastLossTimestampMs?: number | null;
  taperAtLosses?: number;
  cooldownAtLosses?: number;
  cooldownMs?: number;
  taperScale?: number;
  recoveryScale?: number;
  breakevenEpsilon?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface LossStreakResult {
  allowed: boolean;
  band: LossStreakBand;
  reason: LossStreakReason | null;
  consecutiveLosses: number;
  breakevensSkipped: number;
  scaleFactor: number;
  riskMultiplier: number;
  cooldownActive: boolean;
  inRecoveryRamp: boolean;
  cooldownEndsAtMs: number | null;
  cooldownRemainingMs: number;
  exemptedExit: boolean;
}

function clampScale(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.min(1.0, value);
}

export function evaluateLossStreakRecovery(input: LossStreakInput): LossStreakResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperAt =
    input.taperAtLosses !== undefined && Number.isFinite(input.taperAtLosses)
      ? Math.max(1, Math.floor(input.taperAtLosses))
      : LOSS_STREAK_DEFAULT_TAPER_AT;
  const rawCooldownAt =
    input.cooldownAtLosses !== undefined && Number.isFinite(input.cooldownAtLosses)
      ? Math.max(1, Math.floor(input.cooldownAtLosses))
      : LOSS_STREAK_DEFAULT_COOLDOWN_AT;
  const safeCooldownAt = Math.max(safeTaperAt, rawCooldownAt);
  const safeCooldownMs =
    input.cooldownMs !== undefined && Number.isFinite(input.cooldownMs) && input.cooldownMs > 0
      ? Math.floor(input.cooldownMs)
      : LOSS_STREAK_DEFAULT_COOLDOWN_MS;
  const safeTaperScale = clampScale(input.taperScale, LOSS_STREAK_DEFAULT_TAPER_SCALE);
  const safeRecoveryScale = clampScale(input.recoveryScale, LOSS_STREAK_DEFAULT_RECOVERY_SCALE);
  const safeEps =
    input.breakevenEpsilon !== undefined &&
    Number.isFinite(input.breakevenEpsilon) &&
    input.breakevenEpsilon >= 0
      ? input.breakevenEpsilon
      : LOSS_STREAK_DEFAULT_BREAKEVEN_EPS;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      consecutiveLosses: 0,
      breakevensSkipped: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      cooldownActive: false,
      inRecoveryRamp: false,
      cooldownEndsAtMs: null,
      cooldownRemainingMs: 0,
      exemptedExit: true,
    };
  }

  const invalidNow = !Number.isFinite(input.nowMs) || input.nowMs < 0;
  const invalidPnls =
    !Array.isArray(input.closedTradePnls) ||
    input.closedTradePnls.some((pnl) => !Number.isFinite(pnl));
  const hasLastLoss = input.lastLossTimestampMs !== undefined && input.lastLossTimestampMs !== null;
  const invalidLastLoss =
    hasLastLoss &&
    (!Number.isFinite(input.lastLossTimestampMs) ||
      (input.lastLossTimestampMs as number) < 0 ||
      (input.lastLossTimestampMs as number) > input.nowMs);

  if (invalidNow || invalidPnls || invalidLastLoss) {
    return {
      allowed: false,
      band: "INVALID_LOSS_STREAK_INPUT",
      reason: "INVALID_LOSS_STREAK_PARAMS",
      consecutiveLosses: 0,
      breakevensSkipped: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      cooldownActive: false,
      inRecoveryRamp: false,
      cooldownEndsAtMs: null,
      cooldownRemainingMs: 0,
      exemptedExit: false,
    };
  }

  let consecutiveLosses = 0;
  let breakevensSkipped = 0;
  for (let i = input.closedTradePnls.length - 1; i >= 0; i--) {
    const pnl = input.closedTradePnls[i];
    if (pnl === undefined) {
      continue;
    }
    if (pnl > safeEps) {
      break;
    }
    if (pnl < -safeEps) {
      consecutiveLosses += 1;
    } else {
      breakevensSkipped += 1;
    }
  }

  if (consecutiveLosses < safeTaperAt) {
    return {
      allowed: true,
      band: "CLEAR_FULL",
      reason: null,
      consecutiveLosses,
      breakevensSkipped,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      cooldownActive: false,
      inRecoveryRamp: false,
      cooldownEndsAtMs: null,
      cooldownRemainingMs: 0,
      exemptedExit: false,
    };
  }

  if (consecutiveLosses < safeCooldownAt) {
    return {
      allowed: true,
      band: "STREAK_TAPER_HALF",
      reason: "LOSS_STREAK_TAPERED",
      consecutiveLosses,
      breakevensSkipped,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      cooldownActive: false,
      inRecoveryRamp: false,
      cooldownEndsAtMs: null,
      cooldownRemainingMs: 0,
      exemptedExit: false,
    };
  }

  if (!hasLastLoss) {
    return {
      allowed: false,
      band: "COOLDOWN_BLOCKED",
      reason: "LOSS_STREAK_COOLDOWN_ACTIVE",
      consecutiveLosses,
      breakevensSkipped,
      scaleFactor: 0,
      riskMultiplier: 0,
      cooldownActive: true,
      inRecoveryRamp: false,
      cooldownEndsAtMs: null,
      cooldownRemainingMs: safeCooldownMs,
      exemptedExit: false,
    };
  }

  const cooldownEndsAtMs = Math.floor(input.lastLossTimestampMs as number) + safeCooldownMs;
  const remaining = cooldownEndsAtMs - Math.floor(input.nowMs);
  if (remaining > 0) {
    return {
      allowed: false,
      band: "COOLDOWN_BLOCKED",
      reason: "LOSS_STREAK_COOLDOWN_ACTIVE",
      consecutiveLosses,
      breakevensSkipped,
      scaleFactor: 0,
      riskMultiplier: 0,
      cooldownActive: true,
      inRecoveryRamp: false,
      cooldownEndsAtMs,
      cooldownRemainingMs: remaining,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "RECOVERY_RAMP_HALF",
    reason: "LOSS_STREAK_RECOVERY_RAMP",
    consecutiveLosses,
    breakevensSkipped,
    scaleFactor: safeRecoveryScale,
    riskMultiplier: safeBase * safeRecoveryScale,
    cooldownActive: false,
    inRecoveryRamp: true,
    cooldownEndsAtMs,
    cooldownRemainingMs: 0,
    exemptedExit: false,
  };
}
