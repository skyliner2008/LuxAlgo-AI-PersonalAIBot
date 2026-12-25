package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs

data class BreakEvenAnalysis(
    val breakEvenPrice: Double,
    val feeOffsetPct: Double,
    val estRoundTripFeeUsd: Double,
    val stopRiskUsd: Double?,
    val isAboveBreakEven: Boolean,
    val distanceToBePct: Double,
    val decimals: Int,
)

/**
 * Pure KMP helper computing exact taker-fee-adjusted break-even prices
 * (Long: E*(1+f)/(1-f), Short: E*(1-f)/(1+f)) and per-position SL risk summaries.
 */
object BreakEvenHelper {

    const val TAKER_FEE_RATE: Double = 0.0004 // 4bp per side (8bp round-trip)

    fun computeBreakEvenPrice(
        side: String,
        entryPrice: Double,
        feeRate: Double = TAKER_FEE_RATE,
        decimals: Int = if (entryPrice < 10.0) 5 else 2,
    ): Double {
        if (!entryPrice.isFinite() || entryPrice <= 0.0) return 0.0
        val f = if (feeRate.isFinite() && feeRate in 0.0..0.05) feeRate else TAKER_FEE_RATE
        val isShort = side.trim().equals("short", ignoreCase = true) ||
            side.trim().equals("sell", ignoreCase = true)
        val raw = if (isShort) {
            entryPrice * (1.0 - f) / (1.0 + f)
        } else {
            entryPrice * (1.0 + f) / (1.0 - f)
        }
        return AlertLadderHelper.roundToDecimals(raw, decimals)
    }

    /** Minimum bracket SL% buffer that clears round-trip taker fees cleanly. */
    fun minBreakEvenBufferPct(feeRate: Double = TAKER_FEE_RATE): Double {
        val f = if (feeRate.isFinite() && feeRate in 0.0..0.05) feeRate else TAKER_FEE_RATE
        val exactPct = (((1.0 + f) / (1.0 - f)) - 1.0) * 100.0
        return maxOf(0.10, AlertLadderHelper.roundToDecimals(exactPct + 0.02, 2))
    }

    fun analyzePosition(
        pos: PositionItem,
        feeRate: Double = TAKER_FEE_RATE,
    ): BreakEvenAnalysis? {
        val entry = pos.averageEntryPrice
        val qty = abs(pos.quantity)
        if (!entry.isFinite() || entry <= 0.0 || !qty.isFinite() || qty <= 1e-6) return null
        val cur = if (pos.currentPrice.isFinite() && pos.currentPrice > 0.0) pos.currentPrice else entry
        val dec = if (entry < 10.0) 5 else 2
        val f = if (feeRate.isFinite() && feeRate in 0.0..0.05) feeRate else TAKER_FEE_RATE
        val isShort = pos.side.trim().equals("short", ignoreCase = true) ||
            pos.side.trim().equals("sell", ignoreCase = true)

        val bePrice = computeBreakEvenPrice(pos.side, entry, f, dec)
        val feeOffsetPct = (abs(bePrice - entry) / entry) * 100.0
        val rtFeeUsd = (qty * entry * f) + (qty * cur * f)
        val sl = pos.stopLoss
        val stopRiskUsd = if (sl != null && sl.isFinite() && sl > 0.0) abs(entry - sl) * qty else null
        val isAboveBe = if (isShort) cur <= bePrice else cur >= bePrice
        val distToBePct = if (isShort) ((bePrice - cur) / entry) * 100.0 else ((cur - bePrice) / entry) * 100.0

        return BreakEvenAnalysis(
            breakEvenPrice = bePrice,
            feeOffsetPct = feeOffsetPct,
            estRoundTripFeeUsd = rtFeeUsd,
            stopRiskUsd = stopRiskUsd,
            isAboveBreakEven = isAboveBe,
            distanceToBePct = distToBePct,
            decimals = dec,
        )
    }
}
