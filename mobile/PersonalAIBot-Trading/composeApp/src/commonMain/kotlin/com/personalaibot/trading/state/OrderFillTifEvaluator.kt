package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class OrderFillEvaluationResult(
    val status: String,
    val timeInForce: String,
    val triggered: Boolean,
    val requestedQty: Double,
    val filledQty: Double,
    val restingQty: Double,
    val canceledQty: Double,
    val fillRatio: Double,
    val fillPrice: Double?,
    val reason: String?,
)

/**
 * Deterministic limit/stop/market partial-fill & Time-In-Force (`GTC / IOC / FOK`) evaluator:
 * - `GTC` rests unfilled residual cleanly
 * - `IOC` cancels unfilled residual immediately after partial/zero fill
 * - `FOK` rejects the entire order whenever bar liquidity `< 100%` or order is untriggered
 * Exact `<= 1e-6` parity with Web `packages/engines/execution/src/bracket-math.ts`.
 */
internal object QuantOrderFillTifEvaluator {
    private fun round8HalfUp(value: Double): Double = floor(value * 1e8 + 0.5) / 1e8

    fun evaluateOrderFillAndTif(
        side: String,
        orderType: String = "limit",
        timeInForce: String = "GTC",
        requestedQty: Double,
        limitPrice: Double,
        barOpen: Double,
        barHigh: Double,
        barLow: Double,
        availableLiquidityQty: Double? = null,
    ): OrderFillEvaluationResult {
        val tifRaw = timeInForce.trim().uppercase()
        val tif = if (tifRaw == "IOC" || tifRaw == "FOK") tifRaw else "GTC"
        val cleanType = orderType.trim().lowercase()
        val isBuy = side.equals("buy", ignoreCase = true) || side.equals("long", ignoreCase = true)

        if (
            !requestedQty.isFinite() || requestedQty <= 0.0 ||
            !barHigh.isFinite() || !barLow.isFinite() || barHigh <= 0.0 || barLow <= 0.0 || barHigh + 1e-9 < barLow ||
            (cleanType != "market" && (!limitPrice.isFinite() || limitPrice <= 0.0))
        ) {
            return OrderFillEvaluationResult(
                status = "INVALID_ORDER",
                timeInForce = tif,
                triggered = false,
                requestedQty = if (requestedQty.isFinite()) requestedQty else 0.0,
                filledQty = 0.0,
                restingQty = 0.0,
                canceledQty = 0.0,
                fillRatio = 0.0,
                fillPrice = null,
                reason = "INVALID_ORDER_PARAMS",
            )
        }

        val req = round8HalfUp(requestedQty)
        val hasOpen = barOpen.isFinite() && barOpen > 0.0
        var triggered = false
        var fillPrice: Double? = null

        when (cleanType) {
            "market" -> {
                triggered = true
                fillPrice = if (hasOpen) barOpen else if (limitPrice.isFinite() && limitPrice > 0.0) limitPrice else barHigh
            }
            "limit" -> {
                if (isBuy && barLow <= limitPrice + 1e-9) {
                    triggered = true
                    fillPrice = if (hasOpen) min(limitPrice, barOpen) else limitPrice
                } else if (!isBuy && barHigh >= limitPrice - 1e-9) {
                    triggered = true
                    fillPrice = if (hasOpen) max(limitPrice, barOpen) else limitPrice
                }
            }
            else -> {
                if (isBuy && barHigh >= limitPrice - 1e-9) {
                    triggered = true
                    fillPrice = if (hasOpen) max(limitPrice, barOpen) else limitPrice
                } else if (!isBuy && barLow <= limitPrice + 1e-9) {
                    triggered = true
                    fillPrice = if (hasOpen) min(limitPrice, barOpen) else limitPrice
                }
            }
        }

        if (!triggered) {
            return when (tif) {
                "FOK" -> OrderFillEvaluationResult("REJECTED_FOK", tif, false, req, 0.0, 0.0, req, 0.0, null, "FOK_NOT_TRIGGERED")
                "IOC" -> OrderFillEvaluationResult("UNFILLED_CANCELED", tif, false, req, 0.0, 0.0, req, 0.0, null, "IOC_NOT_TRIGGERED")
                else -> OrderFillEvaluationResult("UNFILLED_RESTING", tif, false, req, 0.0, req, 0.0, 0.0, null, null)
            }
        }

        val avail = if (availableLiquidityQty != null && availableLiquidityQty.isFinite() && availableLiquidityQty >= 0.0) {
            round8HalfUp(availableLiquidityQty)
        } else {
            req
        }
        val fillable = round8HalfUp(min(req, avail))

        if (fillable + 1e-9 >= req) {
            return OrderFillEvaluationResult("FILLED", tif, true, req, req, 0.0, 0.0, 1.0, fillPrice, null)
        }
        val residual = round8HalfUp(max(0.0, req - fillable))
        return when (tif) {
            "FOK" -> OrderFillEvaluationResult("REJECTED_FOK", tif, true, req, 0.0, 0.0, req, 0.0, null, "FOK_INSUFFICIENT_LIQUIDITY")
            "IOC" -> if (fillable > 0.0) {
                OrderFillEvaluationResult("PARTIAL_CANCELED", tif, true, req, fillable, 0.0, residual, fillable / req, fillPrice, "IOC_RESIDUAL_CANCELED")
            } else {
                OrderFillEvaluationResult("UNFILLED_CANCELED", tif, true, req, 0.0, 0.0, req, 0.0, null, "IOC_NO_LIQUIDITY")
            }
            else -> if (fillable > 0.0) {
                OrderFillEvaluationResult("PARTIAL_RESTING", tif, true, req, fillable, residual, 0.0, fillable / req, fillPrice, null)
            } else {
                OrderFillEvaluationResult("UNFILLED_RESTING", tif, true, req, 0.0, req, 0.0, 0.0, null, null)
            }
        }
    }
}
