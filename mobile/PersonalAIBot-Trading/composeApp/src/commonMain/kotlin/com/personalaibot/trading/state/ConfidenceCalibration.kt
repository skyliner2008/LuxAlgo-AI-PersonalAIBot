package com.personalaibot.trading.state

import kotlin.math.max

data class AgentVoteInput(
    val agent: String,
    val stance: String,
    val weight: Double = 1.0,
)

data class ConfidenceCalibrationResult(
    val rawConfidence: Double,
    val calibratedConfidence: Double,
    val agreeRatio: Double,
    val opposeRatio: Double,
    val neutralRatio: Double,
    val disagreementPenalty: Double,
    val regimePenalty: Double,
    val mtfPenalty: Double,
    val totalPenalty: Double,
    val band: String,
    val taperApplied: Boolean,
    val allowAutoEntry: Boolean,
    val riskMultiplier: Double,
    val reason: String?,
)

/**
 * Signal Confidence Calibration & Multi-Agent Disagreement Dampener.
 * Penalizes conflicting 4-agent stances plus opposed regime / MTF alignment,
 * blocks auto-entries below `0.55`, tapers risk to `0.6x` inside `[0.55, 0.65)`,
 * and exempts `reduceOnly` closes. Exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/confidence-calibration.ts`.
 */
internal object QuantConfidenceCalibration {
    const val DEFAULT_MIN_ENTRY_CONFIDENCE = 0.55
    const val DEFAULT_TAPER_UPPER_CONFIDENCE = 0.65
    const val DEFAULT_TAPER_MULTIPLIER = 0.6
    const val DEFAULT_CONFLICT_PENALTY_PER_WEIGHT = 0.35
    const val DEFAULT_NEUTRAL_PENALTY_PER_WEIGHT = 0.1
    const val DEFAULT_OPPOSED_ALIGNMENT_PENALTY = 0.12
    const val DEFAULT_NEUTRAL_ALIGNMENT_PENALTY = 0.04

    private fun clamp01(value: Double): Double = when {
        !value.isFinite() -> 0.0
        value <= 0.0 -> 0.0
        value >= 1.0 -> 1.0
        else -> value
    }

    private fun stanceToSign(stance: String): Int = when (stance.trim().lowercase()) {
        "buy", "long" -> 1
        "sell", "short" -> -1
        else -> 0
    }

    private fun alignmentPenalty(state: String?): Double = when (state?.trim()?.lowercase()) {
        "opposed" -> DEFAULT_OPPOSED_ALIGNMENT_PENALTY
        "neutral" -> DEFAULT_NEUTRAL_ALIGNMENT_PENALTY
        else -> 0.0
    }

    fun evaluateSignalConfidenceCalibration(
        proposedSide: String,
        rawConfidence: Double,
        votes: List<AgentVoteInput>,
        regimeAlignment: String? = null,
        mtfAlignment: String? = null,
        minEntryConfidence: Double = DEFAULT_MIN_ENTRY_CONFIDENCE,
        taperUpperConfidence: Double = DEFAULT_TAPER_UPPER_CONFIDENCE,
        taperMultiplier: Double = DEFAULT_TAPER_MULTIPLIER,
        conflictPenaltyPerWeight: Double = DEFAULT_CONFLICT_PENALTY_PER_WEIGHT,
        neutralPenaltyPerWeight: Double = DEFAULT_NEUTRAL_PENALTY_PER_WEIGHT,
        isReduceOnly: Boolean = false,
    ): ConfidenceCalibrationResult {
        val rawSign = stanceToSign(proposedSide)
        val targetSign = if (rawSign != 0) rawSign else 1
        val cleanRaw = clamp01(rawConfidence)
        val safeMinEntry = clamp01(minEntryConfidence)
        val safeTaperUpper = max(safeMinEntry, clamp01(taperUpperConfidence))
        val safeTaperMult = if (taperMultiplier.isFinite() && taperMultiplier > 0.0 && taperMultiplier <= 1.0) {
            taperMultiplier
        } else {
            DEFAULT_TAPER_MULTIPLIER
        }
        val safeConflictPen = if (conflictPenaltyPerWeight.isFinite() && conflictPenaltyPerWeight >= 0.0) {
            conflictPenaltyPerWeight
        } else {
            DEFAULT_CONFLICT_PENALTY_PER_WEIGHT
        }
        val safeNeutralPen = if (neutralPenaltyPerWeight.isFinite() && neutralPenaltyPerWeight >= 0.0) {
            neutralPenaltyPerWeight
        } else {
            DEFAULT_NEUTRAL_PENALTY_PER_WEIGHT
        }
        val epsilon = 1e-9

        var agreeWeight = 0.0
        var opposeWeight = 0.0
        var neutralWeight = 0.0
        for (vote in votes) {
            val w = if (vote.weight.isFinite() && vote.weight > 0.0) vote.weight else 1.0
            val sign = stanceToSign(vote.stance)
            when (sign) {
                targetSign -> agreeWeight += w
                -targetSign -> opposeWeight += w
                else -> neutralWeight += w
            }
        }
        val totalWeight = agreeWeight + opposeWeight + neutralWeight
        val agreeRatio = if (totalWeight > 0.0) agreeWeight / totalWeight else 0.0
        val opposeRatio = if (totalWeight > 0.0) opposeWeight / totalWeight else 0.0
        val neutralRatio = if (totalWeight > 0.0) neutralWeight / totalWeight else 0.0

        val disagreementPenalty = opposeRatio * safeConflictPen + neutralRatio * safeNeutralPen
        val regimePenalty = alignmentPenalty(regimeAlignment)
        val mtfPenalty = alignmentPenalty(mtfAlignment)
        val totalPenalty = disagreementPenalty + regimePenalty + mtfPenalty
        val calibratedConfidence = clamp01(cleanRaw - totalPenalty)

        val band: String
        var taperApplied = false
        var allowAutoEntry = true
        var riskMultiplier = 1.0
        var reason: String? = null

        when {
            isReduceOnly -> {
                band = "REDUCE_ONLY_EXEMPT"
            }
            calibratedConfidence + epsilon < safeMinEntry -> {
                band = "BELOW_MIN_BLOCK"
                allowAutoEntry = false
                riskMultiplier = 0.0
                reason = "LOW_CALIBRATED_CONFIDENCE"
            }
            calibratedConfidence + epsilon < safeTaperUpper -> {
                band = "TAPERED_BAND"
                taperApplied = true
                riskMultiplier = safeTaperMult
                reason = "CONFIDENCE_TAPER_APPLIED"
            }
            else -> {
                band = "FULL_CONVICTION"
            }
        }

        return ConfidenceCalibrationResult(
            rawConfidence = cleanRaw,
            calibratedConfidence = calibratedConfidence,
            agreeRatio = agreeRatio,
            opposeRatio = opposeRatio,
            neutralRatio = neutralRatio,
            disagreementPenalty = disagreementPenalty,
            regimePenalty = regimePenalty,
            mtfPenalty = mtfPenalty,
            totalPenalty = totalPenalty,
            band = band,
            taperApplied = taperApplied,
            allowAutoEntry = allowAutoEntry,
            riskMultiplier = riskMultiplier,
            reason = reason,
        )
    }
}
