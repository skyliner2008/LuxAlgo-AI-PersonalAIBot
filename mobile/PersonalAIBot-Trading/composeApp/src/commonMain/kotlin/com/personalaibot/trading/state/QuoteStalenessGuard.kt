package com.personalaibot.trading.state

import kotlin.math.abs

/**
 * Cross-Venue Quote-Staleness & Drift Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/quote-staleness-guard.ts`.
 */
object QuoteStalenessGuard {
    const val DEFAULT_TAPER_MS = 2_000.0
    const val DEFAULT_BLOCK_MS = 10_000.0
    const val DEFAULT_TAPER_DRIFT_BPS = 20.0
    const val DEFAULT_BLOCK_DRIFT_BPS = 50.0
    const val DEFAULT_TAPER_SCALE = 0.5

    data class Input(
        val nowMs: Double,
        val quoteMs: Double,
        val venuePriceA: Double? = null,
        val venuePriceB: Double? = null,
        val taperMs: Double = DEFAULT_TAPER_MS,
        val blockMs: Double = DEFAULT_BLOCK_MS,
        val taperDriftBps: Double = DEFAULT_TAPER_DRIFT_BPS,
        val blockDriftBps: Double = DEFAULT_BLOCK_DRIFT_BPS,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val ageMs: Double,
        val driftBps: Double,
        val scaleFactor: Double,
        val riskMultiplier: Double,
        val exemptedExit: Boolean,
    )

    fun evaluate(input: Input): Result {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            minOf(1.0, input.taperScale)
        } else {
            DEFAULT_TAPER_SCALE
        }

        if (input.isReduceOnly || input.isStopExit) {
            return Result(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                ageMs = 0.0,
                driftBps = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val ageMs = input.nowMs - input.quoteMs
        if (
            !input.nowMs.isFinite() ||
            !input.quoteMs.isFinite() ||
            !ageMs.isFinite() ||
            ageMs < 0.0 ||
            !input.taperMs.isFinite() ||
            !input.blockMs.isFinite() ||
            input.taperMs <= 0.0 ||
            input.blockMs <= input.taperMs ||
            !input.taperDriftBps.isFinite() ||
            !input.blockDriftBps.isFinite() ||
            input.taperDriftBps <= 0.0 ||
            input.blockDriftBps <= input.taperDriftBps
        ) {
            return Result(
                allowed = false,
                band = "INVALID_QUOTE_STALENESS_INPUT",
                reason = "INVALID_QUOTE_STALENESS_PARAMS",
                ageMs = Double.NaN,
                driftBps = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        var driftBps = 0.0
        if (input.venuePriceA != null || input.venuePriceB != null) {
            val a = input.venuePriceA ?: Double.NaN
            val b = input.venuePriceB ?: Double.NaN
            if (!a.isFinite() || !b.isFinite() || a <= 0.0 || b <= 0.0) {
                return Result(
                    allowed = false,
                    band = "INVALID_QUOTE_STALENESS_INPUT",
                    reason = "INVALID_QUOTE_STALENESS_PARAMS",
                    ageMs = ageMs,
                    driftBps = Double.NaN,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
            val mid = a / 2.0 + b / 2.0
            driftBps = (abs(a - b) / mid) * 10_000.0
            if (!driftBps.isFinite()) {
                return Result(
                    allowed = false,
                    band = "INVALID_QUOTE_STALENESS_INPUT",
                    reason = "INVALID_QUOTE_STALENESS_PARAMS",
                    ageMs = ageMs,
                    driftBps = Double.NaN,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
        }

        if (ageMs > input.blockMs || driftBps > input.blockDriftBps) {
            return Result(
                allowed = false,
                band = "STALE_QUOTE_BLOCKED",
                reason = "STALE_QUOTE_BLOCKED",
                ageMs = ageMs,
                driftBps = driftBps,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (ageMs > input.taperMs || driftBps > input.taperDriftBps) {
            return Result(
                allowed = true,
                band = "STALE_QUOTE_TAPER_HALF",
                reason = "STALE_QUOTE_TAPER",
                ageMs = ageMs,
                driftBps = driftBps,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "QUOTE_FRESH_CLEAR",
            reason = null,
            ageMs = ageMs,
            driftBps = driftBps,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
