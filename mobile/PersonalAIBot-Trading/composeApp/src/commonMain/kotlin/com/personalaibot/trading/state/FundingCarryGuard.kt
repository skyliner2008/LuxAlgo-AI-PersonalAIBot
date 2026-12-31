package com.personalaibot.trading.state

/**
 * Funding-Rate Carry & Borrow-Cost Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/funding-carry-guard.ts`.
 */
object FundingCarryGuard {
    const val DEFAULT_TAPER_BPS = 10.0
    const val DEFAULT_BLOCK_BPS = 30.0
    const val DEFAULT_TAPER_SCALE = 0.5
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    data class Input(
        val side: String,
        val signedRateBpsPer8h: Double,
        val taperBps: Double = DEFAULT_TAPER_BPS,
        val blockBps: Double = DEFAULT_BLOCK_BPS,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val adverseCarryBps: Double,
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
                adverseCarryBps = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val normalizedSide = input.side
            .replace(HIDDEN_CHARS_RE, "")
            .trim()
            .lowercase()
        if (
            (normalizedSide != "long" && normalizedSide != "short") ||
            !input.signedRateBpsPer8h.isFinite() ||
            !input.taperBps.isFinite() ||
            !input.blockBps.isFinite() ||
            input.taperBps <= 0.0 ||
            input.blockBps <= input.taperBps
        ) {
            return Result(
                allowed = false,
                band = "INVALID_FUNDING_CARRY_INPUT",
                reason = "INVALID_FUNDING_CARRY_PARAMS",
                adverseCarryBps = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val rawAdverseCarryBps = if (normalizedSide == "long") {
            input.signedRateBpsPer8h
        } else {
            -input.signedRateBpsPer8h
        }
        val adverseCarryBps = if (rawAdverseCarryBps == 0.0) 0.0 else rawAdverseCarryBps

        if (adverseCarryBps > input.blockBps) {
            return Result(
                allowed = false,
                band = "EXTREME_CARRY_BLOCKED",
                reason = "EXTREME_CARRY_BLOCKED",
                adverseCarryBps = adverseCarryBps,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (adverseCarryBps > input.taperBps) {
            return Result(
                allowed = true,
                band = "ADVERSE_CARRY_TAPER_HALF",
                reason = "ADVERSE_CARRY_TAPER",
                adverseCarryBps = adverseCarryBps,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "CARRY_CLEAR",
            reason = null,
            adverseCarryBps = adverseCarryBps,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
