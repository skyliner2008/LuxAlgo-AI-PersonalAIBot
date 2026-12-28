package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class VolTargetScalerInput(
    val realizedDailyReturns: List<Double>? = null,
    val realizedAnnualVolPct: Double? = null,
    val targetAnnualVolPct: Double = QuantVolTargetScaler.DEFAULT_TARGET_ANNUAL_VOL_PCT,
    val annualizationPeriods: Double = QuantVolTargetScaler.DEFAULT_ANNUALIZATION_PERIODS,
    val minSamples: Int = QuantVolTargetScaler.DEFAULT_MIN_SAMPLES,
    val minScale: Double = QuantVolTargetScaler.DEFAULT_MIN_SCALE,
    val maxScale: Double = QuantVolTargetScaler.DEFAULT_MAX_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class VolTargetScalerResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val realizedAnnualVolPct: Double,
    val targetAnnualVolPct: Double,
    val rawScale: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val samplesUsed: Int,
    val scaledDown: Boolean,
    val floorClamped: Boolean,
    val exemptedExit: Boolean,
)

/**
 * Dynamic Volatility-Target Leverage Scaler.
 * Scales position risk strictly inside `[minScale, maxScale]` (default `[0.25x, 1.0x]`):
 *  - Realized vol below target -> capped at `1.0x` (never upscales `> 1.0x`)
 *  - Realized vol above target -> `targetAnnualVolPct / realizedAnnualVolPct` (`VOL_SCALED_DOWN`)
 *  - Extreme vol below `minScale` -> clamped to `0.25x` (`VOL_FLOOR_CLAMPED`)
 *  - `< minSamples` finite observations -> `WARMUP_DEFAULT` (`1.0x`)
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/vol-target-scaler.ts`.
 */
internal object QuantVolTargetScaler {
    const val DEFAULT_TARGET_ANNUAL_VOL_PCT = 15.0
    const val DEFAULT_MIN_SCALE = 0.25
    const val DEFAULT_MAX_SCALE = 1.0
    const val DEFAULT_ANNUALIZATION_PERIODS = 252.0
    const val DEFAULT_MIN_SAMPLES = 5

    private fun computeAnnualizedVolFromReturns(
        values: List<Double>,
        annualizationPeriods: Double,
    ): Pair<Double, Int> {
        val clean = values.filter { it.isFinite() }
        val n = clean.size
        if (n < 2) return 0.0 to n
        val mean = clean.sum() / n.toDouble()
        var sumSq = 0.0
        for (v in clean) {
            val d = v - mean
            sumSq += d * d
        }
        val variance = sumSq / (n - 1).toDouble()
        val stdDev = sqrt(max(0.0, variance))
        return (stdDev * sqrt(annualizationPeriods) * 100.0) to n
    }

    fun evaluateVolTargetScaler(input: VolTargetScalerInput): VolTargetScalerResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTarget = if (input.targetAnnualVolPct.isFinite() && input.targetAnnualVolPct > 0.0) {
            input.targetAnnualVolPct
        } else DEFAULT_TARGET_ANNUAL_VOL_PCT
        val safePeriods = if (input.annualizationPeriods.isFinite() && input.annualizationPeriods > 0.0) {
            input.annualizationPeriods
        } else DEFAULT_ANNUALIZATION_PERIODS
        val safeMinSamples = max(2, floor(input.minSamples.toDouble()).toInt())
        val safeMinScale = if (input.minScale.isFinite() && input.minScale > 0.0 && input.minScale <= 1.0) {
            input.minScale
        } else DEFAULT_MIN_SCALE
        val rawMaxScale = if (input.maxScale.isFinite() && input.maxScale > 0.0) {
            input.maxScale
        } else DEFAULT_MAX_SCALE
        val safeMaxScale = min(1.0, max(safeMinScale, rawMaxScale))
        val isExit = input.isReduceOnly || input.isStopExit

        var invalidVol = false
        var hasVol = false
        var annualVolPct = 0.0
        var samplesUsed = 0

        if (input.realizedAnnualVolPct != null) {
            if (!input.realizedAnnualVolPct.isFinite() || input.realizedAnnualVolPct < 0.0) {
                invalidVol = true
            } else {
                annualVolPct = input.realizedAnnualVolPct
                samplesUsed = 1
                hasVol = true
            }
        } else if (input.realizedDailyReturns != null) {
            val (vol, count) = computeAnnualizedVolFromReturns(input.realizedDailyReturns, safePeriods)
            samplesUsed = count
            if (count >= safeMinSamples) {
                annualVolPct = vol
                hasVol = true
            }
        }

        return when {
            isExit -> VolTargetScalerResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                realizedAnnualVolPct = annualVolPct,
                targetAnnualVolPct = safeTarget,
                rawScale = 1.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                samplesUsed = samplesUsed,
                scaledDown = false,
                floorClamped = false,
                exemptedExit = true,
            )
            invalidVol -> VolTargetScalerResult(
                allowed = false,
                band = "INVALID_VOL_INPUT",
                reason = "INVALID_VOLATILITY_INPUT",
                realizedAnnualVolPct = 0.0,
                targetAnnualVolPct = safeTarget,
                rawScale = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                samplesUsed = samplesUsed,
                scaledDown = false,
                floorClamped = false,
                exemptedExit = false,
            )
            !hasVol -> VolTargetScalerResult(
                allowed = true,
                band = "WARMUP_DEFAULT",
                reason = null,
                realizedAnnualVolPct = 0.0,
                targetAnnualVolPct = safeTarget,
                rawScale = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                samplesUsed = samplesUsed,
                scaledDown = false,
                floorClamped = false,
                exemptedExit = false,
            )
            annualVolPct <= 1e-9 -> VolTargetScalerResult(
                allowed = true,
                band = "CLEAR_FULL",
                reason = null,
                realizedAnnualVolPct = 0.0,
                targetAnnualVolPct = safeTarget,
                rawScale = safeMaxScale,
                scaleFactor = safeMaxScale,
                riskMultiplier = safeBase * safeMaxScale,
                samplesUsed = samplesUsed,
                scaledDown = false,
                floorClamped = false,
                exemptedExit = false,
            )
            else -> {
                val rawScale = safeTarget / annualVolPct
                when {
                    rawScale >= safeMaxScale - 1e-9 -> VolTargetScalerResult(
                        allowed = true,
                        band = "CLEAR_FULL",
                        reason = null,
                        realizedAnnualVolPct = annualVolPct,
                        targetAnnualVolPct = safeTarget,
                        rawScale = rawScale,
                        scaleFactor = safeMaxScale,
                        riskMultiplier = safeBase * safeMaxScale,
                        samplesUsed = samplesUsed,
                        scaledDown = false,
                        floorClamped = false,
                        exemptedExit = false,
                    )
                    rawScale <= safeMinScale + 1e-9 -> VolTargetScalerResult(
                        allowed = true,
                        band = "VOL_FLOOR_CLAMPED",
                        reason = "VOL_TARGET_FLOOR_CLAMPED",
                        realizedAnnualVolPct = annualVolPct,
                        targetAnnualVolPct = safeTarget,
                        rawScale = rawScale,
                        scaleFactor = safeMinScale,
                        riskMultiplier = safeBase * safeMinScale,
                        samplesUsed = samplesUsed,
                        scaledDown = true,
                        floorClamped = true,
                        exemptedExit = false,
                    )
                    else -> VolTargetScalerResult(
                        allowed = true,
                        band = "VOL_SCALED_DOWN",
                        reason = "VOL_TARGET_SCALED_DOWN",
                        realizedAnnualVolPct = annualVolPct,
                        targetAnnualVolPct = safeTarget,
                        rawScale = rawScale,
                        scaleFactor = rawScale,
                        riskMultiplier = safeBase * rawScale,
                        samplesUsed = samplesUsed,
                        scaledDown = true,
                        floorClamped = false,
                        exemptedExit = false,
                    )
                }
            }
        }
    }
}
