/**
 * Deterministic post-loss streak cooldown & recovery sizing ramp guard.
 *  - >= 3 consecutive losing trades (same UTC day) triggers a 30m entry cooldown
 *    and arms a 0.5x recovery sizing ramp.
 *  - After cooldown expires, entries remain scaled to 0.5x until 1 winning trade
 *    (configurable) or UTC day rollover resets the streak cleanly.
 *  - Breakeven trades (|netPnlUsd| <= 1e-9) neither extend nor reset the streak.
 *  - Reduce-only exits are always exempted during cooldown.
 *
 * Exact <= 1e-6 parity with Mobile `QuantRiskGuards.evaluatePostLossRecoveryGuard`.
 */

import { resolveUtcSessionDay } from "./risk-guards.js";

export const DEFAULT_POST_LOSS_STREAK_THRESHOLD = 3;
export const DEFAULT_POST_LOSS_COOLDOWN_MS = 30 * 60_000;
export const DEFAULT_RECOVERY_RISK_MULTIPLIER = 0.5;
export const DEFAULT_RECOVERY_WINS_REQUIRED = 1;
const BREAKEVEN_PNL_EPS = 1e-9;

export interface ClosedTradeOutcome {
  closedAtMs: number;
  netPnlUsd: number;
}

export type PostLossRecoveryMode =
  | "NORMAL"
  | "COOLDOWN"
  | "RECOVERY_RAMP"
  | "REDUCE_ONLY_EXEMPT";

export interface PostLossRecoveryGuardResult {
  allowed: boolean;
  reason: "POST_LOSS_STREAK_COOLDOWN" | null;
  mode: PostLossRecoveryMode;
  consecutiveLosses: number;
  inCooldown: boolean;
  inRecoveryRamp: boolean;
  cooldownRemainingMs: number;
  riskMultiplier: number;
  winsSinceStreak: number;
  lastLossAtMs: number;
  utcDayIndex: number;
  exemptedReduceOnly: boolean;
}

/**
 * Evaluates post-loss streak cooldown and recovery sizing ramp for the current UTC day.
 * Sorts trades chronologically so unsorted ledgers produce identical deterministic results.
 */
export function evaluatePostLossRecoveryGuard(params: {
  trades: readonly ClosedTradeOutcome[];
  nowMs: number;
  lossStreakThreshold?: number;
  cooldownMs?: number;
  recoveryRiskMultiplier?: number;
  winsToExitRecovery?: number;
  isReduceOnly?: boolean;
}): PostLossRecoveryGuardResult {
  const safeNow = Number.isFinite(params.nowMs) && params.nowMs > 0 ? params.nowMs : 0;
  const threshold =
    typeof params.lossStreakThreshold === "number" &&
    Number.isFinite(params.lossStreakThreshold) &&
    params.lossStreakThreshold >= 1
      ? Math.floor(params.lossStreakThreshold)
      : DEFAULT_POST_LOSS_STREAK_THRESHOLD;
  const safeCooldownMs =
    typeof params.cooldownMs === "number" && Number.isFinite(params.cooldownMs) && params.cooldownMs >= 0
      ? params.cooldownMs
      : DEFAULT_POST_LOSS_COOLDOWN_MS;
  const safeMultiplier =
    typeof params.recoveryRiskMultiplier === "number" &&
    Number.isFinite(params.recoveryRiskMultiplier) &&
    params.recoveryRiskMultiplier > 0 &&
    params.recoveryRiskMultiplier <= 1
      ? params.recoveryRiskMultiplier
      : DEFAULT_RECOVERY_RISK_MULTIPLIER;
  const winsRequired =
    typeof params.winsToExitRecovery === "number" &&
    Number.isFinite(params.winsToExitRecovery) &&
    params.winsToExitRecovery >= 1
      ? Math.floor(params.winsToExitRecovery)
      : DEFAULT_RECOVERY_WINS_REQUIRED;
  const reduceOnly = params.isReduceOnly === true;
  const utcDayIndex = resolveUtcSessionDay(safeNow);

  const todayTrades = params.trades
    .filter(
      (t) =>
        Number.isFinite(t.closedAtMs) &&
        t.closedAtMs > 0 &&
        t.closedAtMs <= safeNow &&
        Number.isFinite(t.netPnlUsd) &&
        resolveUtcSessionDay(t.closedAtMs) === utcDayIndex,
    )
    .slice()
    .sort((a, b) => a.closedAtMs - b.closedAtMs);

  let runningLossStreak = 0;
  let recoveryActive = false;
  let winsSinceStreak = 0;
  let lastLossAtMs = 0;
  let streakTriggeredAtMs = 0;

  for (const t of todayTrades) {
    if (t.netPnlUsd < -BREAKEVEN_PNL_EPS) {
      runningLossStreak += 1;
      lastLossAtMs = t.closedAtMs;
      if (runningLossStreak >= threshold) {
        recoveryActive = true;
        streakTriggeredAtMs = t.closedAtMs;
        winsSinceStreak = 0;
      }
    } else if (t.netPnlUsd > BREAKEVEN_PNL_EPS) {
      runningLossStreak = 0;
      if (recoveryActive) {
        winsSinceStreak += 1;
        if (winsSinceStreak >= winsRequired) {
          recoveryActive = false;
          streakTriggeredAtMs = 0;
          winsSinceStreak = 0;
        }
      }
    }
    // Breakeven trades (|netPnlUsd| <= 1e-9) leave streak & recovery state unchanged.
  }

  if (!recoveryActive) {
    return {
      allowed: true,
      reason: null,
      mode: "NORMAL",
      consecutiveLosses: runningLossStreak,
      inCooldown: false,
      inRecoveryRamp: false,
      cooldownRemainingMs: 0,
      riskMultiplier: 1.0,
      winsSinceStreak: 0,
      lastLossAtMs,
      utcDayIndex,
      exemptedReduceOnly: false,
    };
  }

  const elapsed = streakTriggeredAtMs > 0 ? Math.max(0, safeNow - streakTriggeredAtMs) : safeCooldownMs;
  const inCooldown = runningLossStreak >= threshold && safeCooldownMs > 0 && elapsed < safeCooldownMs;
  const remainingMs = inCooldown ? safeCooldownMs - elapsed : 0;

  if (inCooldown) {
    if (reduceOnly) {
      return {
        allowed: true,
        reason: null,
        mode: "REDUCE_ONLY_EXEMPT",
        consecutiveLosses: runningLossStreak,
        inCooldown: true,
        inRecoveryRamp: true,
        cooldownRemainingMs: 0,
        riskMultiplier: 1.0,
        winsSinceStreak,
        lastLossAtMs,
        utcDayIndex,
        exemptedReduceOnly: true,
      };
    }
    return {
      allowed: false,
      reason: "POST_LOSS_STREAK_COOLDOWN",
      mode: "COOLDOWN",
      consecutiveLosses: runningLossStreak,
      inCooldown: true,
      inRecoveryRamp: true,
      cooldownRemainingMs: remainingMs,
      riskMultiplier: 0.0,
      winsSinceStreak,
      lastLossAtMs,
      utcDayIndex,
      exemptedReduceOnly: false,
    };
  }

  return {
    allowed: true,
    reason: null,
    mode: "RECOVERY_RAMP",
    consecutiveLosses: runningLossStreak,
    inCooldown: false,
    inRecoveryRamp: true,
    cooldownRemainingMs: 0,
    riskMultiplier: safeMultiplier,
    winsSinceStreak,
    lastLossAtMs,
    utcDayIndex,
    exemptedReduceOnly: false,
  };
}
