package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Pure KMP helper for multi-token alert search (symbol/note/condition) and
 * quick +/-% price offset presets (-5% / -2% / -1% / +1% / +2% / +5%) with 5dp FX precision.
 */
object AlertSearchHelper {

    val OFFSET_PRESETS_PCT: List<Double> = listOf(-5.0, -2.0, -1.0, 1.0, 2.0, 5.0)

    fun filterByQuery(alerts: List<PriceAlertItem>, query: String): List<PriceAlertItem> {
        val tokens = query.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return alerts
        return alerts.filter { al ->
            val haystack = "${al.symbol} ${al.condition} ${al.note} ${al.targetPrice}".lowercase()
            tokens.all { tok -> haystack.contains(tok) }
        }
    }

    fun computeOffsetPrice(
        basePrice: Double,
        offsetPct: Double,
        decimals: Int = if (basePrice < 10.0) 5 else 2,
    ): Double {
        if (!basePrice.isFinite() || basePrice <= 0.0) return 0.0
        if (!offsetPct.isFinite() || offsetPct <= -100.0) return 0.0
        val raw = basePrice * (1.0 + offsetPct / 100.0)
        if (!raw.isFinite() || raw <= 0.0) return 0.0
        return AlertLadderHelper.roundToDecimals(raw, decimals)
    }

    fun formatOffsetLabel(offsetPct: Double): String {
        val sign = if (offsetPct >= 0.0) "+" else "-"
        val mag = abs(offsetPct)
        val rounded = mag.roundToLong()
        return if (abs(mag - rounded.toDouble()) < 1e-6) "$sign$rounded%" else "$sign$mag%"
    }

    fun suggestedConditionForOffset(offsetPct: Double): String =
        if (offsetPct >= 0.0) "ABOVE" else "BELOW"

    fun resolveReferencePrice(symbol: String, state: TradingUiState): Double {
        val match = state.watchlist.firstOrNull { ChartCleanupHelper.symbolsMatch(it.symbol, symbol) }
        if (match != null && match.price.isFinite() && match.price > 0.0) return match.price
        if (ChartCleanupHelper.symbolsMatch(state.activeSymbol, symbol) && state.activePrice.isFinite() && state.activePrice > 0.0) {
            return state.activePrice
        }
        return if (state.activePrice.isFinite() && state.activePrice > 0.0) state.activePrice else 0.0
    }
}
