package com.personalaibot.trading.state

import kotlin.math.max

data class SpreadVelocityGuardInput(
    val liveSpreadBps: Double,
    val baselineSpreadsBps: List<Double>,
    val baseRiskMultiplier: Double = 1.0,
    val taperRatio: Double = QuantSpreadVelocityGuard.DEFAULT_TAPER_RATIO,
    val blockRatio: Double = QuantSpreadVelocityGuard.DEFAULT_BLOCK_RATIO,
    val taperMultiplier: Double = QuantSpreadVelocityGuard.DEFAULT_TAPER_MULTIPLIER,
    val minBaselineSamples: Int = QuantSpreadVelocityGuard.DEFAULT_MIN_BASELINE_SAMPLES,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class SpreadVelocityGuardResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val liveSpreadBps: Double,
    val medianSpreadBps: Double,
    val expansionRatio: Double,
    val baselineSamplesUsed: Int,
    val inSpikeBlock: Boolean,
    val inSpikeTaper: Boolean,
    val taperApplied: Boolean,
    val exemptedExit: Boolean,
    val riskMultiplier: Double,
)

/**
 * Spread-Expansion Velocity Spike Guard.
 * Compares live bid/ask spread (bps) against rolling median baseline spread:
 *  - `> 2.5x` median -> `VELOCITY_SPIKE_TAPER` (`0.5x`)
 *  - `> 4.5x` median -> `VELOCITY_SPIKE_BLOCK` (`0x`, entry blocked)
 *  - `< minBaselineSamples` finite positive samples -> `BASELINE_WARMUP`
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/spread-velocity-guard.ts`.
 */
internal object QuantSpreadVelocityGuard {
    const val DEFAULT_TAPER_RATIO = 2.5
    const val DEFAULT_BLOCK_RATIO = 4.5
    const val DEFAULT_TAPER_MULTIPLIER = 0.5
    const val DEFAULT_MIN_BASELINE_SAMPLES = 3

    private fun computeMedianPositive(values: List<Double>): Pair<Double, Int> {
        val clean = values.filter { it.isFinite() && it > 0.0 }.sorted()
        val n = clean.size
        if (n == 0) return 0.0 to 0
        val mid = n / 2
        val median = if (n % 2 == 1) clean[mid] else clean[mid - 1] / 2.0 + clean[mid] / 2.0
        return median to n
    }

    fun evaluateSpreadVelocityGuard(input: SpreadVelocityGuardInput): SpreadVelocityGuardResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperRatio = if (input.taperRatio.isFinite() && input.taperRatio > 0.0) {
            input.taperRatio
        } else DEFAULT_TAPER_RATIO
        val rawBlockRatio = if (input.blockRatio.isFinite() && input.blockRatio > 0.0) {
            input.blockRatio
        } else DEFAULT_BLOCK_RATIO
        val safeBlockRatio = max(safeTaperRatio, rawBlockRatio)
        val safeTaperMult = if (input.taperMultiplier.isFinite() && input.taperMultiplier > 0.0 && input.taperMultiplier <= 1.0) {
            input.taperMultiplier
        } else DEFAULT_TAPER_MULTIPLIER
        val safeMinSamples = max(1, input.minBaselineSamples)
        val isExit = input.isReduceOnly || input.isStopExit

        val liveValid = input.liveSpreadBps.isFinite() && input.liveSpreadBps >= 0.0
        val safeLive = if (liveValid) input.liveSpreadBps else 0.0
        val (median, count) = computeMedianPositive(input.baselineSpreadsBps)
        val hasBaseline = count >= safeMinSamples && median > 0.0
        val ratio = if (liveValid && hasBaseline) safeLive / median else 0.0
        val ratioInvalid = liveValid && hasBaseline && (!median.isFinite() || !ratio.isFinite())
        val inSpikeBlock = liveValid && hasBaseline && !ratioInvalid && ratio > safeBlockRatio + 1e-9
        val inSpikeTaper = liveValid && hasBaseline && !ratioInvalid && !inSpikeBlock && ratio > safeTaperRatio + 1e-9

        return when {
            isExit -> SpreadVelocityGuardResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                liveSpreadBps = safeLive,
                medianSpreadBps = median,
                expansionRatio = ratio,
                baselineSamplesUsed = count,
                inSpikeBlock = inSpikeBlock,
                inSpikeTaper = inSpikeTaper,
                taperApplied = false,
                exemptedExit = true,
                riskMultiplier = 1.0,
            )
            !liveValid || ratioInvalid -> SpreadVelocityGuardResult(
                allowed = false,
                band = "INVALID_SPREAD_BLOCK",
                reason = "INVALID_LIVE_SPREAD",
                liveSpreadBps = 0.0,
                medianSpreadBps = median,
                expansionRatio = 0.0,
                baselineSamplesUsed = count,
                inSpikeBlock = true,
                inSpikeTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = 0.0,
            )
            !hasBaseline -> SpreadVelocityGuardResult(
                allowed = true,
                band = "BASELINE_WARMUP",
                reason = null,
                liveSpreadBps = safeLive,
                medianSpreadBps = median,
                expansionRatio = 0.0,
                baselineSamplesUsed = count,
                inSpikeBlock = false,
                inSpikeTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = safeBase,
            )
            inSpikeBlock -> SpreadVelocityGuardResult(
                allowed = false,
                band = "VELOCITY_SPIKE_BLOCK",
                reason = "SPREAD_VELOCITY_SPIKE_BLOCK",
                liveSpreadBps = safeLive,
                medianSpreadBps = median,
                expansionRatio = ratio,
                baselineSamplesUsed = count,
                inSpikeBlock = true,
                inSpikeTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = 0.0,
            )
            inSpikeTaper -> SpreadVelocityGuardResult(
                allowed = true,
                band = "VELOCITY_SPIKE_TAPER",
                reason = "SPREAD_VELOCITY_SPIKE_TAPER",
                liveSpreadBps = safeLive,
                medianSpreadBps = median,
                expansionRatio = ratio,
                baselineSamplesUsed = count,
                inSpikeBlock = false,
                inSpikeTaper = true,
                taperApplied = true,
                exemptedExit = false,
                riskMultiplier = safeBase * safeTaperMult,
            )
            else -> SpreadVelocityGuardResult(
                allowed = true,
                band = "CLEAR",
                reason = null,
                liveSpreadBps = safeLive,
                medianSpreadBps = median,
                expansionRatio = ratio,
                baselineSamplesUsed = count,
                inSpikeBlock = false,
                inSpikeTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = safeBase,
            )
        }
    }
}
