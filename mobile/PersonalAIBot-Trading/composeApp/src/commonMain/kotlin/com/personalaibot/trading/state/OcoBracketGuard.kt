package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class OcoBracketValidationResult(
    val valid: Boolean,
    val reason: String?,
    val rewardToRisk: Double?,
    val stopDistanceBps: Double?,
    val takeProfitDistanceBps: Double?,
    val shouldCancelSibling: Boolean,
    val siblingLegToCancel: String?,
    val siblingNextQty: Double,
)

data class StopRepriceResult(
    val allowed: Boolean,
    val changed: Boolean,
    val effectiveStopPrice: Double,
    val improvementUsdPerUnit: Double,
    val reason: String?,
)

/**
 * Deterministic OCO bracket geometry, mark-price min-distance, sibling-cancel atomicity,
 * and strict monotonic non-widening stop-reprice guard.
 * Exact `<= 1e-6` parity with Web `packages/engines/execution/src/bracket-math.ts`.
 */
internal object QuantOcoBracketGuard {
    const val DEFAULT_MIN_DISTANCE_BPS = 5.0

    private fun round8HalfUp(value: Double): Double = floor(value * 1e8 + 0.5) / 1e8

    fun validateOcoBracketInvariant(
        side: String,
        entryPrice: Double,
        markPrice: Double,
        quantity: Double = 1.0,
        takeProfitPrice: Double? = null,
        stopLossPrice: Double? = null,
        minDistanceBps: Double = DEFAULT_MIN_DISTANCE_BPS,
        triggeredLeg: String? = null,
        triggeredFillQty: Double = 0.0,
    ): OcoBracketValidationResult {
        fun invalid(reason: String) = OcoBracketValidationResult(
            valid = false,
            reason = reason,
            rewardToRisk = null,
            stopDistanceBps = null,
            takeProfitDistanceBps = null,
            shouldCancelSibling = false,
            siblingLegToCancel = null,
            siblingNextQty = 0.0,
        )

        if (
            !entryPrice.isFinite() || entryPrice <= 0.0 ||
            !markPrice.isFinite() || markPrice <= 0.0 ||
            !quantity.isFinite() || quantity <= 0.0
        ) {
            return invalid("INVALID_BRACKET_INPUT")
        }
        val hasTp = takeProfitPrice != null
        val hasSl = stopLossPrice != null
        val tp = takeProfitPrice ?: 0.0
        val sl = stopLossPrice ?: 0.0
        if ((hasTp && (!tp.isFinite() || tp <= 0.0)) || (hasSl && (!sl.isFinite() || sl <= 0.0))) {
            return invalid("INVALID_BRACKET_PRICE")
        }
        if (!hasTp && !hasSl) {
            return invalid("MISSING_BRACKET_LEG")
        }

        val s = side.trim().lowercase()
        val isLong = s == "buy" || s == "long"
        val safeMinBps = if (minDistanceBps.isFinite() && minDistanceBps >= 0.0) minDistanceBps else DEFAULT_MIN_DISTANCE_BPS
        val minDistPrice = markPrice * (safeMinBps / 10_000.0)
        val epsilon = markPrice * 1e-9

        if (triggeredLeg == null) {
            if (hasTp) {
                if (if (isLong) tp <= entryPrice + epsilon else tp >= entryPrice - epsilon) {
                    return invalid("TP_WRONG_SIDE_OF_ENTRY")
                }
            }
            if (hasSl) {
                if (if (isLong) sl >= entryPrice - epsilon else sl <= entryPrice + epsilon) {
                    return invalid("SL_WRONG_SIDE_OF_ENTRY")
                }
            }
            if (hasTp && if (isLong) tp < markPrice + minDistPrice - epsilon else tp > markPrice - minDistPrice + epsilon) {
                return invalid("TP_TOO_CLOSE_TO_MARK")
            }
            if (hasSl && if (isLong) sl > markPrice - minDistPrice + epsilon else sl < markPrice + minDistPrice - epsilon) {
                return invalid("SL_TOO_CLOSE_TO_MARK")
            }
        }

        val rewardToRisk: Double? = if (hasTp && hasSl) {
            abs(tp - entryPrice) / abs(entryPrice - sl)
        } else {
            null
        }
        val stopDistanceBps: Double? = if (hasSl) (abs(markPrice - sl) / markPrice) * 10_000.0 else null
        val takeProfitDistanceBps: Double? = if (hasTp) (abs(tp - markPrice) / markPrice) * 10_000.0 else null

        var shouldCancelSibling = false
        var siblingLegToCancel: String? = null
        var siblingNextQty = quantity
        if (triggeredLeg != null) {
            val rawFill = if (triggeredFillQty.isFinite() && triggeredFillQty > 0.0) triggeredFillQty else quantity
            val clampedFill = min(quantity, rawFill)
            val remainingQty = max(0.0, round8HalfUp(quantity - clampedFill))
            siblingLegToCancel = if (triggeredLeg == "tp") "sl" else "tp"
            shouldCancelSibling = remainingQty <= 1e-9
            siblingNextQty = remainingQty
        }

        return OcoBracketValidationResult(
            valid = true,
            reason = null,
            rewardToRisk = rewardToRisk,
            stopDistanceBps = stopDistanceBps,
            takeProfitDistanceBps = takeProfitDistanceBps,
            shouldCancelSibling = shouldCancelSibling,
            siblingLegToCancel = siblingLegToCancel,
            siblingNextQty = siblingNextQty,
        )
    }

    fun evaluateNonWideningStopReprice(
        side: String,
        currentStopPrice: Double,
        proposedStopPrice: Double,
        markPrice: Double,
        minDistanceBps: Double = DEFAULT_MIN_DISTANCE_BPS,
    ): StopRepriceResult {
        val safeCurrent = if (currentStopPrice.isFinite()) currentStopPrice else 0.0
        if (
            !currentStopPrice.isFinite() || currentStopPrice <= 0.0 ||
            !proposedStopPrice.isFinite() || proposedStopPrice <= 0.0 ||
            !markPrice.isFinite() || markPrice <= 0.0
        ) {
            return StopRepriceResult(false, false, safeCurrent, 0.0, "INVALID_STOP_PRICE")
        }

        val s = side.trim().lowercase()
        val isLong = s == "buy" || s == "long"
        val safeMinBps = if (minDistanceBps.isFinite() && minDistanceBps >= 0.0) minDistanceBps else DEFAULT_MIN_DISTANCE_BPS
        val minDistPrice = markPrice * (safeMinBps / 10_000.0)
        val epsilon = markPrice * 1e-9

        if (abs(proposedStopPrice - currentStopPrice) <= epsilon) {
            return StopRepriceResult(true, false, currentStopPrice, 0.0, null)
        }
        if (if (isLong) proposedStopPrice < currentStopPrice - epsilon else proposedStopPrice > currentStopPrice + epsilon) {
            return StopRepriceResult(false, false, currentStopPrice, 0.0, "STOP_WIDENING_FORBIDDEN")
        }
        if (if (isLong) proposedStopPrice >= markPrice - epsilon else proposedStopPrice <= markPrice + epsilon) {
            return StopRepriceResult(false, false, currentStopPrice, 0.0, "STOP_WRONG_SIDE_OF_MARK")
        }
        if (if (isLong) proposedStopPrice > markPrice - minDistPrice + epsilon else proposedStopPrice < markPrice + minDistPrice - epsilon) {
            return StopRepriceResult(false, false, currentStopPrice, 0.0, "STOP_TOO_CLOSE_TO_MARK")
        }
        return StopRepriceResult(true, true, proposedStopPrice, abs(proposedStopPrice - currentStopPrice), null)
    }
}
