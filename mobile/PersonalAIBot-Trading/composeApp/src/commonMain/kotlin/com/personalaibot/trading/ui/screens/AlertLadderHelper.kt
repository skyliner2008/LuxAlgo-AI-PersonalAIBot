package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.roundToLong

data class AlertLadderLevel(
    val condition: String,
    val targetPrice: Double,
    val offsetPct: Double,
    val label: String,
)

data class AlertLadderPlan(
    val levelsToAdd: List<AlertLadderLevel>,
    val skippedCount: Int,
)

/**
 * Pure KMP helper for generating balanced Support/Resistance price-alert ladders
 * (-2%, -1%, +1%, +2%) with 5dp FX precision and active-alert duplicate skipping.
 */
object AlertLadderHelper {

    val DEFAULT_OFFSETS: List<Double> = listOf(-0.02, -0.01, 0.01, 0.02)
    const val DEFAULT_DEDUPE_RATIO: Double = 0.0015 // 0.15%

    fun roundToDecimals(value: Double, decimals: Int): Double {
        if (!value.isFinite()) return value
        val safeDec = decimals.coerceIn(0, 8)
        val factor = 10.0.pow(safeDec.toDouble())
        return (value * factor).roundToLong() / factor
    }

    private fun formatOffsetLabel(offsetFraction: Double): String {
        val pct = offsetFraction * 100.0
        val sign = if (pct >= 0.0) "+" else "-"
        val mag = abs(pct)
        val roundedInt = mag.roundToLong()
        return if (abs(mag - roundedInt.toDouble()) < 1e-6) {
            "$sign$roundedInt%"
        } else {
            val tenths = (mag * 10.0).roundToLong() / 10.0
            "$sign$tenths%"
        }
    }

    fun buildLadderPlan(
        symbol: String,
        currentPrice: Double,
        existingAlerts: List<PriceAlertItem>,
        decimals: Int = if (currentPrice < 10.0) 5 else 2,
        offsets: List<Double> = DEFAULT_OFFSETS,
        dedupeRatio: Double = DEFAULT_DEDUPE_RATIO,
    ): AlertLadderPlan {
        if (!currentPrice.isFinite() || currentPrice <= 0.0) {
            return AlertLadderPlan(emptyList(), 0)
        }
        val safeDedupe = if (dedupeRatio.isFinite() && dedupeRatio >= 0.0) dedupeRatio else DEFAULT_DEDUPE_RATIO
        val activeForSymbol = existingAlerts.filter { al ->
            al.active && !al.triggered &&
                al.targetPrice.isFinite() && al.targetPrice > 0.0 &&
                ChartCleanupHelper.symbolsMatch(al.symbol, symbol)
        }

        val accepted = mutableListOf<AlertLadderLevel>()
        var skipped = 0

        for (offset in offsets) {
            if (!offset.isFinite() || abs(offset) < 1e-9) continue
            val target = roundToDecimals(currentPrice * (1.0 + offset), decimals)
            if (!target.isFinite() || target <= 0.0) continue
            val condition = if (offset >= 0.0) "ABOVE" else "BELOW"

            val dupExisting = activeForSymbol.any { al ->
                al.condition.equals(condition, ignoreCase = true) &&
                    abs(al.targetPrice - target) / target <= safeDedupe
            }
            val dupAccepted = accepted.any { lv ->
                lv.condition == condition &&
                    abs(lv.targetPrice - target) / target <= safeDedupe
            }

            if (dupExisting || dupAccepted) {
                skipped += 1
            } else {
                accepted.add(
                    AlertLadderLevel(
                        condition = condition,
                        targetPrice = target,
                        offsetPct = offset * 100.0,
                        label = formatOffsetLabel(offset),
                    ),
                )
            }
        }

        return AlertLadderPlan(
            levelsToAdd = accepted.sortedBy { it.targetPrice },
            skippedCount = skipped,
        )
    }

    fun buildLadderNote(displaySymbol: String, level: AlertLadderLevel, formattedPrice: String): String {
        val op = if (level.condition == "ABOVE") ">=" else "<="
        return "S/R ${level.label} · $displaySymbol $op $formattedPrice"
    }
}
