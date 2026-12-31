package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.min

data class MarginBufferInput(
    val postOrderMarginUsedUsd: Double,
    val equityUsd: Double,
    val entryPrice: Double,
    val liquidationPrice: Double,
    val stopLossPrice: Double,
    val side: String = "long",
    val taperScale: Double = QuantMarginBufferGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class MarginBufferResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val utilizationPct: Double,
    val stopDistance: Double,
    val liquidationDistance: Double,
    val liqBufferMultiple: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Margin-Utilization & Liquidation-Buffer Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/margin-buffer-guard.ts`.
 */
internal object QuantMarginBufferGuard {
    const val TAPER_UTIL_PCT = 60.0
    const val BLOCK_UTIL_PCT = 80.0
    const val TAPER_LIQ_MULTIPLE = 2.0
    const val BLOCK_LIQ_MULTIPLE = 1.25
    const val DEFAULT_TAPER_SCALE = 0.5
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    fun evaluateMarginBufferGuard(input: MarginBufferInput): MarginBufferResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return MarginBufferResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                utilizationPct = 0.0,
                stopDistance = 0.0,
                liquidationDistance = 0.0,
                liqBufferMultiple = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.postOrderMarginUsedUsd.isFinite() ||
            !input.equityUsd.isFinite() ||
            !input.entryPrice.isFinite() ||
            !input.liquidationPrice.isFinite() ||
            !input.stopLossPrice.isFinite() ||
            input.postOrderMarginUsedUsd < 0.0 ||
            input.equityUsd <= 0.0 ||
            input.entryPrice <= 0.0 ||
            input.liquidationPrice <= 0.0 ||
            input.stopLossPrice <= 0.0
        ) {
            return MarginBufferResult(
                allowed = false,
                band = "INVALID_MARGIN_INPUT",
                reason = "INVALID_MARGIN_PARAMS",
                utilizationPct = 0.0,
                stopDistance = 0.0,
                liquidationDistance = 0.0,
                liqBufferMultiple = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val stopDistance = abs(input.entryPrice - input.stopLossPrice)
        if (stopDistance <= 0.0) {
            return MarginBufferResult(
                allowed = false,
                band = "INVALID_MARGIN_INPUT",
                reason = "INVALID_MARGIN_PARAMS",
                utilizationPct = 0.0,
                stopDistance = 0.0,
                liquidationDistance = 0.0,
                liqBufferMultiple = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val utilizationPct = (input.postOrderMarginUsedUsd / input.equityUsd) * 100.0
        val cleanSide = input.side
            .replace(HIDDEN_CHARS_RE, "")
            .trim()
            .lowercase()
        val liquidationDistance = if (cleanSide == "short") {
            input.liquidationPrice - input.entryPrice
        } else {
            input.entryPrice - input.liquidationPrice
        }
        val liqBufferMultiple = if (liquidationDistance <= 0.0) 0.0 else liquidationDistance / stopDistance
        if (!utilizationPct.isFinite() || !liqBufferMultiple.isFinite()) {
            return MarginBufferResult(
                allowed = false,
                band = "INVALID_MARGIN_INPUT",
                reason = "INVALID_MARGIN_PARAMS",
                utilizationPct = 0.0,
                stopDistance = 0.0,
                liquidationDistance = 0.0,
                liqBufferMultiple = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (utilizationPct > BLOCK_UTIL_PCT) {
            return MarginBufferResult(
                allowed = false,
                band = "MARGIN_BUFFER_BLOCKED",
                reason = "MARGIN_UTILIZATION_EXCEEDED",
                utilizationPct = utilizationPct,
                stopDistance = stopDistance,
                liquidationDistance = liquidationDistance,
                liqBufferMultiple = liqBufferMultiple,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (liqBufferMultiple < BLOCK_LIQ_MULTIPLE) {
            return MarginBufferResult(
                allowed = false,
                band = "MARGIN_BUFFER_BLOCKED",
                reason = "LIQUIDATION_BUFFER_TOO_TIGHT",
                utilizationPct = utilizationPct,
                stopDistance = stopDistance,
                liquidationDistance = liquidationDistance,
                liqBufferMultiple = liqBufferMultiple,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (utilizationPct > TAPER_UTIL_PCT) {
            return MarginBufferResult(
                allowed = true,
                band = "MARGIN_BUFFER_TAPER_HALF",
                reason = "MARGIN_UTILIZATION_TAPER",
                utilizationPct = utilizationPct,
                stopDistance = stopDistance,
                liquidationDistance = liquidationDistance,
                liqBufferMultiple = liqBufferMultiple,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        if (liqBufferMultiple < TAPER_LIQ_MULTIPLE) {
            return MarginBufferResult(
                allowed = true,
                band = "MARGIN_BUFFER_TAPER_HALF",
                reason = "LIQUIDATION_BUFFER_TAPER",
                utilizationPct = utilizationPct,
                stopDistance = stopDistance,
                liquidationDistance = liquidationDistance,
                liqBufferMultiple = liqBufferMultiple,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return MarginBufferResult(
            allowed = true,
            band = "CLEAR_FULL",
            reason = null,
            utilizationPct = utilizationPct,
            stopDistance = stopDistance,
            liquidationDistance = liquidationDistance,
            liqBufferMultiple = liqBufferMultiple,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
