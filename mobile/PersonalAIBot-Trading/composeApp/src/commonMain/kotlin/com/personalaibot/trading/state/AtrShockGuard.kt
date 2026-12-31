package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.min

data class AtrShockInput(
    val currentAtr: Double,
    val baselineAtrs: List<Double>,
    val minBaselineSamples: Double = QuantAtrShockGuard.DEFAULT_MIN_BASELINE_SAMPLES,
    val taperRatio: Double = QuantAtrShockGuard.DEFAULT_TAPER_RATIO,
    val blockRatio: Double = QuantAtrShockGuard.DEFAULT_BLOCK_RATIO,
    val taperScale: Double = QuantAtrShockGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class AtrShockResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val baselineMedian: Double,
    val expansionRatio: Double,
    val sampleCount: Int,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Intraday-Volatility Spike & ATR-Expansion Shock Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/atr-shock-guard.ts`.
 */
internal object QuantAtrShockGuard {
    const val DEFAULT_MIN_BASELINE_SAMPLES = 3.0
    const val DEFAULT_TAPER_RATIO = 2.0
    const val DEFAULT_BLOCK_RATIO = 3.5
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateAtrShockGuard(input: AtrShockInput): AtrShockResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return AtrShockResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                baselineMedian = 0.0,
                expansionRatio = 0.0,
                sampleCount = 0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.currentAtr.isFinite() ||
            input.currentAtr <= 0.0 ||
            !input.minBaselineSamples.isFinite() ||
            input.minBaselineSamples < 1.0 ||
            !input.taperRatio.isFinite() ||
            !input.blockRatio.isFinite() ||
            input.taperRatio <= 0.0 ||
            input.blockRatio <= 0.0 ||
            input.taperRatio > input.blockRatio
        ) {
            return AtrShockResult(
                allowed = false,
                band = "INVALID_ATR_INPUT",
                reason = "INVALID_ATR_PARAMS",
                baselineMedian = 0.0,
                expansionRatio = 0.0,
                sampleCount = 0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        for (v in input.baselineAtrs) {
            if (!v.isFinite() || v <= 0.0) {
                return AtrShockResult(
                    allowed = false,
                    band = "INVALID_ATR_INPUT",
                    reason = "INVALID_ATR_PARAMS",
                    baselineMedian = 0.0,
                    expansionRatio = 0.0,
                    sampleCount = 0,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
        }

        val sampleCount = input.baselineAtrs.size
        if (sampleCount < floor(input.minBaselineSamples).toInt()) {
            return AtrShockResult(
                allowed = true,
                band = "BASELINE_WARMUP",
                reason = null,
                baselineMedian = 0.0,
                expansionRatio = 0.0,
                sampleCount = sampleCount,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                exemptedExit = false,
            )
        }

        val sorted = input.baselineAtrs.sorted()
        val mid = sorted.size / 2
        val baselineMedian = if (sorted.size % 2 == 1) {
            sorted[mid]
        } else {
            sorted[mid - 1] / 2.0 + sorted[mid] / 2.0
        }
        val expansionRatio = input.currentAtr / baselineMedian
        if (!baselineMedian.isFinite() || baselineMedian <= 0.0 || !expansionRatio.isFinite()) {
            return AtrShockResult(
                allowed = false,
                band = "INVALID_ATR_INPUT",
                reason = "INVALID_ATR_PARAMS",
                baselineMedian = 0.0,
                expansionRatio = 0.0,
                sampleCount = sampleCount,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (expansionRatio > input.blockRatio) {
            return AtrShockResult(
                allowed = false,
                band = "ATR_SHOCK_BLOCKED",
                reason = "ATR_SHOCK_BLOCKED",
                baselineMedian = baselineMedian,
                expansionRatio = expansionRatio,
                sampleCount = sampleCount,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (expansionRatio > input.taperRatio) {
            return AtrShockResult(
                allowed = true,
                band = "ATR_EXPANSION_TAPER_HALF",
                reason = "ATR_EXPANSION_TAPER",
                baselineMedian = baselineMedian,
                expansionRatio = expansionRatio,
                sampleCount = sampleCount,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return AtrShockResult(
            allowed = true,
            band = "CLEAR_NORMAL_ATR",
            reason = null,
            baselineMedian = baselineMedian,
            expansionRatio = expansionRatio,
            sampleCount = sampleCount,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
