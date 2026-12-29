package com.personalaibot.trading.state

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

data class TailCvarInput(
    val returnsPct: List<Double>,
    val confidence: Double = QuantTailCvarGuard.DEFAULT_CONFIDENCE,
    val minSamples: Int = QuantTailCvarGuard.DEFAULT_MIN_SAMPLES,
    val taperCvarPct: Double = QuantTailCvarGuard.DEFAULT_TAPER_PCT,
    val blockCvarPct: Double = QuantTailCvarGuard.DEFAULT_BLOCK_PCT,
    val taperScale: Double = QuantTailCvarGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class TailCvarResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val tailCount: Int,
    val cvarLossPct: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Tail-Risk CVaR / Expected-Shortfall Sizing Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/tail-cvar-guard.ts`.
 */
internal object QuantTailCvarGuard {
    const val DEFAULT_CONFIDENCE = 0.95
    const val DEFAULT_MIN_SAMPLES = 5
    const val DEFAULT_TAPER_PCT = 3.0
    const val DEFAULT_BLOCK_PCT = 5.0
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateTailCvarGuard(input: TailCvarInput): TailCvarResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return TailCvarResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                tailCount = 0,
                cvarLossPct = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        fun invalid() = TailCvarResult(
            allowed = false,
            band = "INVALID_CVAR_INPUT",
            reason = "INVALID_CVAR_PARAMS",
            tailCount = 0,
            cvarLossPct = 0.0,
            scaleFactor = 0.0,
            riskMultiplier = 0.0,
            exemptedExit = false,
        )

        if (
            !input.confidence.isFinite() ||
            input.confidence <= 0.0 ||
            input.confidence >= 1.0 ||
            input.minSamples < 1 ||
            !input.taperCvarPct.isFinite() ||
            !input.blockCvarPct.isFinite() ||
            input.taperCvarPct < 0.0 ||
            input.blockCvarPct <= 0.0 ||
            input.taperCvarPct > input.blockCvarPct
        ) {
            return invalid()
        }

        for (r in input.returnsPct) {
            if (!r.isFinite()) return invalid()
        }

        if (input.returnsPct.size < input.minSamples) {
            return TailCvarResult(
                allowed = true,
                band = "CVAR_WARMUP",
                reason = null,
                tailCount = 0,
                cvarLossPct = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                exemptedExit = false,
            )
        }

        val sorted = input.returnsPct.sorted()
        val tailCount = max(1, ceil(sorted.size * (1.0 - input.confidence) - 1e-9).toInt())
        var tailSum = 0.0
        for (i in 0 until tailCount) {
            tailSum += sorted[i]
        }
        val cvarLossPct = max(0.0, -(tailSum / tailCount.toDouble()))

        if (cvarLossPct > input.blockCvarPct) {
            return TailCvarResult(
                allowed = false,
                band = "CVAR_EXTREME_BLOCKED",
                reason = "CVAR_EXTREME_BLOCKED",
                tailCount = tailCount,
                cvarLossPct = cvarLossPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (cvarLossPct > input.taperCvarPct) {
            return TailCvarResult(
                allowed = true,
                band = "CVAR_ELEVATED_TAPER_HALF",
                reason = "CVAR_ELEVATED_TAPER",
                tailCount = tailCount,
                cvarLossPct = cvarLossPct,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return TailCvarResult(
            allowed = true,
            band = "CLEAR_TAIL_CVAR",
            reason = null,
            tailCount = tailCount,
            cvarLossPct = cvarLossPct,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
