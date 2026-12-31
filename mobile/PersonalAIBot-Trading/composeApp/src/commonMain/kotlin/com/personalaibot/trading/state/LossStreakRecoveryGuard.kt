package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class LossStreakInput(
    val closedTradePnls: List<Double>,
    val nowMs: Long,
    val lastLossTimestampMs: Long? = null,
    val taperAtLosses: Int = QuantLossStreakRecoveryGuard.DEFAULT_TAPER_AT,
    val cooldownAtLosses: Int = QuantLossStreakRecoveryGuard.DEFAULT_COOLDOWN_AT,
    val cooldownMs: Long = QuantLossStreakRecoveryGuard.DEFAULT_COOLDOWN_MS,
    val taperScale: Double = QuantLossStreakRecoveryGuard.DEFAULT_TAPER_SCALE,
    val recoveryScale: Double = QuantLossStreakRecoveryGuard.DEFAULT_RECOVERY_SCALE,
    val breakevenEpsilon: Double = QuantLossStreakRecoveryGuard.DEFAULT_BREAKEVEN_EPS,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class LossStreakResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val consecutiveLosses: Int,
    val breakevensSkipped: Int,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val cooldownActive: Boolean,
    val inRecoveryRamp: Boolean,
    val cooldownEndsAtMs: Long?,
    val cooldownRemainingMs: Long,
    val exemptedExit: Boolean,
)

/**
 * Consecutive-Loss Cool-Off & Recovery Ramp Guard.
 * Zero dependencies — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/loss-streak-guard.ts`.
 */
internal object QuantLossStreakRecoveryGuard {
    const val DEFAULT_TAPER_AT = 3
    const val DEFAULT_COOLDOWN_AT = 5
    const val DEFAULT_COOLDOWN_MS = 4L * 60L * 60L * 1000L
    const val DEFAULT_TAPER_SCALE = 0.5
    const val DEFAULT_RECOVERY_SCALE = 0.5
    const val DEFAULT_BREAKEVEN_EPS = 1e-9

    private fun clampScale(value: Double, fallback: Double): Double {
        if (!value.isFinite() || value <= 0.0) return fallback
        return min(1.0, value)
    }

    fun evaluateLossStreakRecovery(input: LossStreakInput): LossStreakResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperAt = max(1, floor(input.taperAtLosses.toDouble()).toInt())
        val rawCooldownAt = max(1, floor(input.cooldownAtLosses.toDouble()).toInt())
        val safeCooldownAt = max(safeTaperAt, rawCooldownAt)
        val safeCooldownMs = if (input.cooldownMs > 0L) input.cooldownMs else DEFAULT_COOLDOWN_MS
        val safeTaperScale = clampScale(input.taperScale, DEFAULT_TAPER_SCALE)
        val safeRecoveryScale = clampScale(input.recoveryScale, DEFAULT_RECOVERY_SCALE)
        val safeEps = if (input.breakevenEpsilon.isFinite() && input.breakevenEpsilon >= 0.0) {
            input.breakevenEpsilon
        } else DEFAULT_BREAKEVEN_EPS

        if (input.isReduceOnly || input.isStopExit) {
            return LossStreakResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                consecutiveLosses = 0,
                breakevensSkipped = 0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                cooldownActive = false,
                inRecoveryRamp = false,
                cooldownEndsAtMs = null,
                cooldownRemainingMs = 0L,
                exemptedExit = true,
            )
        }

        val invalidNow = input.nowMs < 0L
        val invalidPnls = input.closedTradePnls.any { !it.isFinite() }
        val lastLoss = input.lastLossTimestampMs
        val invalidLastLoss = lastLoss != null && (lastLoss < 0L || lastLoss > input.nowMs)

        if (invalidNow || invalidPnls || invalidLastLoss) {
            return LossStreakResult(
                allowed = false,
                band = "INVALID_LOSS_STREAK_INPUT",
                reason = "INVALID_LOSS_STREAK_PARAMS",
                consecutiveLosses = 0,
                breakevensSkipped = 0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                cooldownActive = false,
                inRecoveryRamp = false,
                cooldownEndsAtMs = null,
                cooldownRemainingMs = 0L,
                exemptedExit = false,
            )
        }

        var consecutiveLosses = 0
        var breakevensSkipped = 0
        for (i in input.closedTradePnls.indices.reversed()) {
            val pnl = input.closedTradePnls[i]
            if (pnl > safeEps) {
                break
            }
            if (pnl < -safeEps) {
                consecutiveLosses += 1
            } else {
                breakevensSkipped += 1
            }
        }

        if (consecutiveLosses < safeTaperAt) {
            return LossStreakResult(
                allowed = true,
                band = "CLEAR_FULL",
                reason = null,
                consecutiveLosses = consecutiveLosses,
                breakevensSkipped = breakevensSkipped,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                cooldownActive = false,
                inRecoveryRamp = false,
                cooldownEndsAtMs = null,
                cooldownRemainingMs = 0L,
                exemptedExit = false,
            )
        }

        if (consecutiveLosses < safeCooldownAt) {
            return LossStreakResult(
                allowed = true,
                band = "STREAK_TAPER_HALF",
                reason = "LOSS_STREAK_TAPERED",
                consecutiveLosses = consecutiveLosses,
                breakevensSkipped = breakevensSkipped,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                cooldownActive = false,
                inRecoveryRamp = false,
                cooldownEndsAtMs = null,
                cooldownRemainingMs = 0L,
                exemptedExit = false,
            )
        }

        if (lastLoss == null) {
            return LossStreakResult(
                allowed = false,
                band = "COOLDOWN_BLOCKED",
                reason = "LOSS_STREAK_COOLDOWN_ACTIVE",
                consecutiveLosses = consecutiveLosses,
                breakevensSkipped = breakevensSkipped,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                cooldownActive = true,
                inRecoveryRamp = false,
                cooldownEndsAtMs = null,
                cooldownRemainingMs = safeCooldownMs,
                exemptedExit = false,
            )
        }

        val cooldownEndsAtMs =
            if (Long.MAX_VALUE - lastLoss < safeCooldownMs) Long.MAX_VALUE else lastLoss + safeCooldownMs
        val remaining = cooldownEndsAtMs - input.nowMs
        if (remaining > 0L) {
            return LossStreakResult(
                allowed = false,
                band = "COOLDOWN_BLOCKED",
                reason = "LOSS_STREAK_COOLDOWN_ACTIVE",
                consecutiveLosses = consecutiveLosses,
                breakevensSkipped = breakevensSkipped,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                cooldownActive = true,
                inRecoveryRamp = false,
                cooldownEndsAtMs = cooldownEndsAtMs,
                cooldownRemainingMs = remaining,
                exemptedExit = false,
            )
        }

        return LossStreakResult(
            allowed = true,
            band = "RECOVERY_RAMP_HALF",
            reason = "LOSS_STREAK_RECOVERY_RAMP",
            consecutiveLosses = consecutiveLosses,
            breakevensSkipped = breakevensSkipped,
            scaleFactor = safeRecoveryScale,
            riskMultiplier = safeBase * safeRecoveryScale,
            cooldownActive = false,
            inRecoveryRamp = true,
            cooldownEndsAtMs = cooldownEndsAtMs,
            cooldownRemainingMs = 0L,
            exemptedExit = false,
        )
    }
}
