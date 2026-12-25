package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.math.roundToInt

enum class RelativeStrengthTier {
    LEADER,
    NEUTRAL,
    LAGGARD,
}

data class WatchlistRangeMetrics(
    val symbol: String,
    val percentile: Int,
    val rangePosition: Float,
    val tier: RelativeStrengthTier,
)

/**
 * Pure KMP helper computing cross-sectional relative strength percentiles (RS 0..100)
 * and clamped intraday range-position markers across visible watchlist peers (zero network calls).
 */
object WatchlistRangeHelper {

    private fun safeChange(item: WatchlistItem): Double =
        if (item.changePct.isFinite()) item.changePct else 0.0

    fun computePeerMetrics(items: List<WatchlistItem>): Map<String, WatchlistRangeMetrics> {
        if (items.isEmpty()) return emptyMap()
        val values = items.map(::safeChange)
        val minVal = values.minOrNull() ?: 0.0
        val maxVal = values.maxOrNull() ?: 0.0
        val span = maxVal - minVal
        val n = items.size

        val out = LinkedHashMap<String, WatchlistRangeMetrics>(n)
        for (i in items.indices) {
            val item = items[i]
            val v = values[i]
            if (n == 1 || span < 1e-9) {
                out[item.symbol] = WatchlistRangeMetrics(
                    symbol = item.symbol,
                    percentile = 50,
                    rangePosition = 0.5f,
                    tier = RelativeStrengthTier.NEUTRAL,
                )
                continue
            }
            var below = 0
            var equal = 0
            for (other in values) {
                if (other < v - 1e-9) below += 1
                else if (abs(other - v) <= 1e-9) equal += 1
            }
            val pct = (((below + (equal - 1) * 0.5) / (n - 1).toDouble()) * 100.0)
                .roundToInt()
                .coerceIn(0, 100)
            val pos = ((v - minVal) / span).coerceIn(0.0, 1.0).toFloat()
            val tier = when {
                pct >= 70 -> RelativeStrengthTier.LEADER
                pct <= 30 -> RelativeStrengthTier.LAGGARD
                else -> RelativeStrengthTier.NEUTRAL
            }
            out[item.symbol] = WatchlistRangeMetrics(
                symbol = item.symbol,
                percentile = pct,
                rangePosition = pos,
                tier = tier,
            )
        }
        return out
    }
}
