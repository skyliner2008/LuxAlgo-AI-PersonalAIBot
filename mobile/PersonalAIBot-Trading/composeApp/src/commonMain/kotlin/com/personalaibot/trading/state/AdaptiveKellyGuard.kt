package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class AdaptiveKellyInput(
    val winRate: Double,
    val payoffRatio: Double,
    val closedTrades: Int,
    val drawdownPct: Double,
    val kellyFraction: Double = QuantAdaptiveKellyGuard.DEFAULT_KELLY_FRACTION,
    val referenceFullKelly: Double = QuantAdaptiveKellyGuard.DEFAULT_REF_FRACTION,
    val minTrades: Int = QuantAdaptiveKellyGuard.DEFAULT_MIN_TRADES,
    val maxDrawdownPct: Double = QuantAdaptiveKellyGuard.DEFAULT_MAX_DD_PCT,
    val minScale: Double = QuantAdaptiveKellyGuard.DEFAULT_MIN_SCALE,
    val maxScale: Double = QuantAdaptiveKellyGuard.DEFAULT_MAX_SCALE,
    val blockOnNegativeExpectancy: Boolean = true,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class AdaptiveKellyResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val fullKelly: Double,
    val fractionalKelly: Double,
    val baseKellyScale: Double,
    val drawdownDecay: Double,
    val rawScale: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Drawdown-Adaptive Kelly Fractional Decay Guard.
 * Zero dependencies — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/adaptive-kelly-guard.ts`.
 */
internal object QuantAdaptiveKellyGuard {
    const val DEFAULT_KELLY_FRACTION = 0.5
    const val DEFAULT_REF_FRACTION = 0.20
    const val DEFAULT_MIN_TRADES = 10
    const val DEFAULT_MAX_DD_PCT = 10.0
    const val DEFAULT_MIN_SCALE = 0.25
    const val DEFAULT_MAX_SCALE = 1.0

    fun evaluateAdaptiveKellyDecay(input: AdaptiveKellyInput): AdaptiveKellyResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeFraction = if (input.kellyFraction.isFinite() && input.kellyFraction > 0.0 && input.kellyFraction <= 1.0) {
            input.kellyFraction
        } else DEFAULT_KELLY_FRACTION
        val safeRef = if (input.referenceFullKelly.isFinite() && input.referenceFullKelly > 0.0) {
            input.referenceFullKelly
        } else DEFAULT_REF_FRACTION
        val safeMinTrades = max(1, floor(input.minTrades.toDouble()).toInt())
        val safeMaxDd = if (input.maxDrawdownPct.isFinite() && input.maxDrawdownPct > 0.0) {
            input.maxDrawdownPct
        } else DEFAULT_MAX_DD_PCT
        val safeMinScale = if (input.minScale.isFinite() && input.minScale > 0.0 && input.minScale <= 1.0) {
            input.minScale
        } else DEFAULT_MIN_SCALE
        val rawMaxScale = if (input.maxScale.isFinite() && input.maxScale > 0.0) {
            input.maxScale
        } else DEFAULT_MAX_SCALE
        val safeMaxScale = min(1.0, max(safeMinScale, rawMaxScale))
        val isExit = input.isReduceOnly || input.isStopExit

        if (isExit) {
            return AdaptiveKellyResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                fullKelly = 0.0,
                fractionalKelly = 0.0,
                baseKellyScale = 1.0,
                drawdownDecay = 1.0,
                rawScale = 1.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val invalid = !input.winRate.isFinite() ||
            input.winRate < 0.0 ||
            input.winRate > 1.0 ||
            !input.payoffRatio.isFinite() ||
            input.payoffRatio <= 0.0 ||
            input.closedTrades < 0 ||
            !input.drawdownPct.isFinite() ||
            input.drawdownPct < 0.0

        if (invalid) {
            return AdaptiveKellyResult(
                allowed = false,
                band = "INVALID_KELLY_INPUT",
                reason = "INVALID_KELLY_PARAMS",
                fullKelly = 0.0,
                fractionalKelly = 0.0,
                baseKellyScale = 0.0,
                drawdownDecay = 0.0,
                rawScale = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (input.closedTrades < safeMinTrades) {
            return AdaptiveKellyResult(
                allowed = true,
                band = "WARMUP_DEFAULT",
                reason = null,
                fullKelly = 0.0,
                fractionalKelly = 0.0,
                baseKellyScale = 1.0,
                drawdownDecay = 1.0,
                rawScale = 1.0,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                exemptedExit = false,
            )
        }

        val fullKelly = input.winRate - (1.0 - input.winRate) / input.payoffRatio
        if (fullKelly <= 1e-9) {
            return if (input.blockOnNegativeExpectancy) {
                AdaptiveKellyResult(
                    allowed = false,
                    band = "NEGATIVE_EXPECTANCY_BLOCK",
                    reason = "NEGATIVE_KELLY_EXPECTANCY",
                    fullKelly = fullKelly,
                    fractionalKelly = 0.0,
                    baseKellyScale = 0.0,
                    drawdownDecay = 0.0,
                    rawScale = 0.0,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            } else {
                AdaptiveKellyResult(
                    allowed = true,
                    band = "KELLY_FLOOR_CLAMPED",
                    reason = "KELLY_FLOOR_CLAMPED",
                    fullKelly = fullKelly,
                    fractionalKelly = 0.0,
                    baseKellyScale = safeMinScale,
                    drawdownDecay = 0.0,
                    rawScale = 0.0,
                    scaleFactor = safeMinScale,
                    riskMultiplier = safeBase * safeMinScale,
                    exemptedExit = false,
                )
            }
        }

        val fractionalKelly = fullKelly * safeFraction
        val baseKellyScale = min(safeMaxScale, fractionalKelly / safeRef)
        val ddRatio = max(0.0, min(1.0, input.drawdownPct / safeMaxDd))
        val drawdownDecay = max(0.0, 1.0 - ddRatio * ddRatio)
        val rawScale = baseKellyScale * drawdownDecay

        return when {
            rawScale >= safeMaxScale - 1e-9 -> AdaptiveKellyResult(
                allowed = true,
                band = "CLEAR_FULL",
                reason = null,
                fullKelly = fullKelly,
                fractionalKelly = fractionalKelly,
                baseKellyScale = baseKellyScale,
                drawdownDecay = drawdownDecay,
                rawScale = rawScale,
                scaleFactor = safeMaxScale,
                riskMultiplier = safeBase * safeMaxScale,
                exemptedExit = false,
            )
            rawScale <= safeMinScale + 1e-9 -> AdaptiveKellyResult(
                allowed = true,
                band = "KELLY_FLOOR_CLAMPED",
                reason = "KELLY_FLOOR_CLAMPED",
                fullKelly = fullKelly,
                fractionalKelly = fractionalKelly,
                baseKellyScale = baseKellyScale,
                drawdownDecay = drawdownDecay,
                rawScale = rawScale,
                scaleFactor = safeMinScale,
                riskMultiplier = safeBase * safeMinScale,
                exemptedExit = false,
            )
            else -> AdaptiveKellyResult(
                allowed = true,
                band = "KELLY_DECAY_SCALED",
                reason = "KELLY_DRAWDOWN_DECAYED",
                fullKelly = fullKelly,
                fractionalKelly = fractionalKelly,
                baseKellyScale = baseKellyScale,
                drawdownDecay = drawdownDecay,
                rawScale = rawScale,
                scaleFactor = rawScale,
                riskMultiplier = safeBase * rawScale,
                exemptedExit = false,
            )
        }
    }
}
