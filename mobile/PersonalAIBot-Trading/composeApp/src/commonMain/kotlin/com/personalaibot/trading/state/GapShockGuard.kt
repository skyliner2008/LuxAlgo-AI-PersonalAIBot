package com.personalaibot.trading.state

import kotlin.math.abs

/**
 * Liquidity-Gap & Price-Jump Shock Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/gap-shock-guard.ts`.
 */
object GapShockGuard {
    const val DEFAULT_TAPER_MULTIPLE = 1.5
    const val DEFAULT_BLOCK_MULTIPLE = 2.5
    const val DEFAULT_TAPER_SCALE = 0.5

    data class Input(
        val openPrice: Double,
        val prevClose: Double,
        val atr: Double,
        val taperMultiple: Double = DEFAULT_TAPER_MULTIPLE,
        val blockMultiple: Double = DEFAULT_BLOCK_MULTIPLE,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val gapAtrMultiple: Double,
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
                gapAtrMultiple = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.openPrice.isFinite() ||
            !input.prevClose.isFinite() ||
            !input.atr.isFinite() ||
            input.openPrice <= 0.0 ||
            input.prevClose <= 0.0 ||
            input.atr <= 0.0 ||
            !input.taperMultiple.isFinite() ||
            !input.blockMultiple.isFinite() ||
            input.taperMultiple <= 0.0 ||
            input.blockMultiple <= input.taperMultiple
        ) {
            return Result(
                allowed = false,
                band = "INVALID_GAP_SHOCK_INPUT",
                reason = "INVALID_GAP_SHOCK_PARAMS",
                gapAtrMultiple = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val gapAtrMultiple = abs(input.openPrice - input.prevClose) / input.atr
        if (!gapAtrMultiple.isFinite()) {
            return Result(
                allowed = false,
                band = "INVALID_GAP_SHOCK_INPUT",
                reason = "INVALID_GAP_SHOCK_PARAMS",
                gapAtrMultiple = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (gapAtrMultiple > input.blockMultiple) {
            return Result(
                allowed = false,
                band = "GAP_SHOCK_BLOCKED",
                reason = "GAP_SHOCK_BLOCKED",
                gapAtrMultiple = gapAtrMultiple,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (gapAtrMultiple > input.taperMultiple) {
            return Result(
                allowed = true,
                band = "GAP_SHOCK_TAPER_HALF",
                reason = "GAP_SHOCK_TAPER",
                gapAtrMultiple = gapAtrMultiple,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "GAP_CLEAR",
            reason = null,
            gapAtrMultiple = gapAtrMultiple,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
