package com.personalaibot.trading.state

import kotlin.math.floor

data class WalkForwardSampleStats(
    val count: Int,
    val winRate: Double,
    val expectancyR: Double,
    val grossWinR: Double,
    val grossLossR: Double,
    val profitFactor: Double?,
    val pfIsInfinite: Boolean,
)

data class WalkForwardDecayResult(
    val inSample: WalkForwardSampleStats,
    val outOfSample: WalkForwardSampleStats,
    val sampleSufficient: Boolean,
    val expectancyDecayRatio: Double?,
    val pfDecayRatio: Double?,
    val expectancyDecayed: Boolean,
    val pfDecayed: Boolean,
    val overfitDetected: Boolean,
    val taperApplied: Boolean,
    val allowNewEntries: Boolean,
    val riskMultiplier: Double,
    val reason: String?,
)

/**
 * Walk-Forward In-Sample vs Out-of-Sample (IS/OOS) Overfit-Decay Calibration Guard.
 * Detects regime decay when OOS expectancy or profit-factor degrades below
 * `minDecayRatio` (`0.60`, i.e. `OOS / IS >= 0.60`) once minimum sample counts
 * are met, applies an automatic `0.5x` risk taper on decay, and blocks new
 * entries when IS or OOS expectancy turns non-positive.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/walkforward-guard.ts`.
 */
internal object QuantWalkForwardGuard {
    const val DEFAULT_MIN_IS_SAMPLES = 20
    const val DEFAULT_MIN_OOS_SAMPLES = 10
    const val DEFAULT_MIN_DECAY_RATIO = 0.6
    const val DEFAULT_TAPER_MULTIPLIER = 0.5

    private fun summarizeRMultiples(values: List<Double>): WalkForwardSampleStats {
        var count = 0
        var wins = 0
        var sumR = 0.0
        var grossWinR = 0.0
        var grossLossR = 0.0
        for (raw in values) {
            if (!raw.isFinite()) continue
            count += 1
            sumR += raw
            if (raw > 0.0) {
                wins += 1
                grossWinR += raw
            } else if (raw < 0.0) {
                grossLossR += -raw
            }
        }
        val winRate = if (count > 0) wins.toDouble() / count.toDouble() else 0.0
        val expectancyR = if (count > 0) sumR / count.toDouble() else 0.0
        val pfIsInfinite = grossLossR <= 0.0 && grossWinR > 0.0
        val profitFactor: Double? = when {
            grossLossR > 0.0 -> grossWinR / grossLossR
            pfIsInfinite -> null
            else -> 0.0
        }
        return WalkForwardSampleStats(
            count = count,
            winRate = winRate,
            expectancyR = expectancyR,
            grossWinR = grossWinR,
            grossLossR = grossLossR,
            profitFactor = profitFactor,
            pfIsInfinite = pfIsInfinite,
        )
    }

    fun evaluateWalkForwardOverfitDecay(
        inSampleRMultiples: List<Double>,
        outOfSampleRMultiples: List<Double>,
        baseRiskMultiplier: Double = 1.0,
        minIsSamples: Int = DEFAULT_MIN_IS_SAMPLES,
        minOosSamples: Int = DEFAULT_MIN_OOS_SAMPLES,
        minDecayRatio: Double = DEFAULT_MIN_DECAY_RATIO,
        taperMultiplier: Double = DEFAULT_TAPER_MULTIPLIER,
        blockOnNegativeOos: Boolean = true,
    ): WalkForwardDecayResult {
        val safeBase = if (baseRiskMultiplier.isFinite() && baseRiskMultiplier >= 0.0) baseRiskMultiplier else 1.0
        val safeMinIs = if (minIsSamples > 0) floor(minIsSamples.toDouble()).toInt() else DEFAULT_MIN_IS_SAMPLES
        val safeMinOos = if (minOosSamples > 0) floor(minOosSamples.toDouble()).toInt() else DEFAULT_MIN_OOS_SAMPLES
        val safeMinDecay = if (minDecayRatio.isFinite() && minDecayRatio > 0.0) minDecayRatio else DEFAULT_MIN_DECAY_RATIO
        val safeTaper = if (taperMultiplier.isFinite() && taperMultiplier > 0.0 && taperMultiplier <= 1.0) {
            taperMultiplier
        } else {
            DEFAULT_TAPER_MULTIPLIER
        }
        val epsilon = 1e-9

        val inSample = summarizeRMultiples(inSampleRMultiples)
        val outOfSample = summarizeRMultiples(outOfSampleRMultiples)
        val sampleSufficient = inSample.count >= safeMinIs && outOfSample.count >= safeMinOos

        val expectancyDecayRatio: Double? = if (inSample.expectancyR > 0.0) {
            outOfSample.expectancyR / inSample.expectancyR
        } else {
            null
        }
        val pfDecayRatio: Double? = if (inSample.profitFactor != null && inSample.profitFactor > 0.0 && outOfSample.profitFactor != null) {
            outOfSample.profitFactor / inSample.profitFactor
        } else {
            null
        }

        val expectancyDecayed = sampleSufficient && expectancyDecayRatio != null && expectancyDecayRatio + epsilon < safeMinDecay
        val pfDecayed = sampleSufficient && !outOfSample.pfIsInfinite && pfDecayRatio != null && pfDecayRatio + epsilon < safeMinDecay

        var reason: String? = null
        var overfitDetected = false
        var taperApplied = false
        var allowNewEntries = true
        var riskMultiplier = safeBase

        when {
            !sampleSufficient -> {
                reason = "INSUFFICIENT_SAMPLE"
            }
            inSample.expectancyR <= epsilon -> {
                reason = "IS_NON_POSITIVE_EDGE"
                overfitDetected = true
                allowNewEntries = false
                riskMultiplier = 0.0
            }
            blockOnNegativeOos && outOfSample.expectancyR <= epsilon -> {
                reason = "OOS_NEGATIVE_EDGE"
                overfitDetected = true
                allowNewEntries = false
                riskMultiplier = 0.0
            }
            expectancyDecayed || pfDecayed -> {
                reason = "OVERFIT_DECAY_TAPER"
                overfitDetected = true
                taperApplied = true
                riskMultiplier = safeBase * safeTaper
            }
        }

        return WalkForwardDecayResult(
            inSample = inSample,
            outOfSample = outOfSample,
            sampleSufficient = sampleSufficient,
            expectancyDecayRatio = expectancyDecayRatio,
            pfDecayRatio = pfDecayRatio,
            expectancyDecayed = expectancyDecayed,
            pfDecayed = pfDecayed,
            overfitDetected = overfitDetected,
            taperApplied = taperApplied,
            allowNewEntries = allowNewEntries,
            riskMultiplier = riskMultiplier,
            reason = reason,
        )
    }
}
