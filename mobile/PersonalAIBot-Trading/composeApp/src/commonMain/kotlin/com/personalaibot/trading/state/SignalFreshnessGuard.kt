package com.personalaibot.trading.state

import kotlin.math.max
import kotlin.math.min

data class SignalFreshnessInput(
    val signalTimestampMs: Double,
    val nowMs: Double,
    val taperAfterMs: Double = QuantSignalFreshnessGuard.DEFAULT_TAPER_AFTER_MS,
    val maxTtlMs: Double = QuantSignalFreshnessGuard.DEFAULT_MAX_TTL_MS,
    val maxFutureSkewMs: Double = QuantSignalFreshnessGuard.DEFAULT_MAX_FUTURE_SKEW_MS,
    val taperScale: Double = QuantSignalFreshnessGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class SignalFreshnessResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val ageMs: Double,
    val remainingTtlMs: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Signal-Freshness & Stale-TTL Decay Guard.
 * Pure UTC epoch arithmetic (zero platform date/TZ APIs) — exact `<= 1e-6` parity
 * with Web `packages/llm-router/src/signal-freshness-guard.ts`.
 */
internal object QuantSignalFreshnessGuard {
    const val DEFAULT_TAPER_AFTER_MS = 120_000.0
    const val DEFAULT_MAX_TTL_MS = 300_000.0
    const val DEFAULT_TAPER_SCALE = 0.5
    const val DEFAULT_MAX_FUTURE_SKEW_MS = 5_000.0

    fun evaluateSignalFreshnessGuard(input: SignalFreshnessInput): SignalFreshnessResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return SignalFreshnessResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                ageMs = 0.0,
                remainingTtlMs = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.signalTimestampMs.isFinite() ||
            !input.nowMs.isFinite() ||
            !input.taperAfterMs.isFinite() ||
            !input.maxTtlMs.isFinite() ||
            !input.maxFutureSkewMs.isFinite() ||
            input.signalTimestampMs < 0.0 ||
            input.nowMs < 0.0 ||
            input.taperAfterMs < 0.0 ||
            input.maxTtlMs <= 0.0 ||
            input.taperAfterMs > input.maxTtlMs ||
            input.maxFutureSkewMs < 0.0
        ) {
            return SignalFreshnessResult(
                allowed = false,
                band = "INVALID_SIGNAL_INPUT",
                reason = "INVALID_SIGNAL_PARAMS",
                ageMs = 0.0,
                remainingTtlMs = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val rawAgeMs = input.nowMs - input.signalTimestampMs
        if (rawAgeMs < -input.maxFutureSkewMs) {
            return SignalFreshnessResult(
                allowed = false,
                band = "SIGNAL_FRESHNESS_BLOCKED",
                reason = "FUTURE_SIGNAL_TIMESTAMP",
                ageMs = rawAgeMs,
                remainingTtlMs = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val ageMs = if (rawAgeMs < 0.0) 0.0 else rawAgeMs
        val remainingTtlMs = max(0.0, input.maxTtlMs - ageMs)

        if (ageMs > input.maxTtlMs) {
            return SignalFreshnessResult(
                allowed = false,
                band = "SIGNAL_EXPIRED_BLOCKED",
                reason = "SIGNAL_TTL_EXCEEDED",
                ageMs = ageMs,
                remainingTtlMs = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (ageMs > input.taperAfterMs) {
            return SignalFreshnessResult(
                allowed = true,
                band = "SIGNAL_AGING_TAPER_HALF",
                reason = "SIGNAL_STALE_TAPER",
                ageMs = ageMs,
                remainingTtlMs = remainingTtlMs,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return SignalFreshnessResult(
            allowed = true,
            band = "CLEAR_FRESH",
            reason = null,
            ageMs = ageMs,
            remainingTtlMs = remainingTtlMs,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
