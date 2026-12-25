package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs

/**
 * Pure KMP helper for managing chart-scoped open paper positions and price alerts
 * (re-arm triggered / delete stale) directly inside ChartScreen dialogs.
 */
object ChartCleanupHelper {

    private fun normalizeBare(raw: String): String =
        raw.trim().uppercase().substringAfter(':')

    fun symbolsMatch(a: String, b: String): Boolean {
        val ua = a.trim().uppercase()
        val ub = b.trim().uppercase()
        if (ua.isEmpty() || ub.isEmpty()) return false
        return ua == ub || normalizeBare(ua) == normalizeBare(ub)
    }

    /** Returns ALL alerts matching the active chart symbol (active first, then triggered, then paused). */
    fun alertsForSymbol(
        alerts: List<PriceAlertItem>,
        activeSymbol: String,
        displaySymbol: String = "",
    ): List<PriceAlertItem> {
        val matched = alerts.filter { al ->
            symbolsMatch(al.symbol, activeSymbol) ||
                (displaySymbol.isNotBlank() && symbolsMatch(al.symbol, displaySymbol))
        }
        return AlertsHelper.filterAlerts(matched, AlertStatusFilter.ALL)
    }

    fun canClosePosition(pos: PositionItem): Boolean =
        pos.id.isNotBlank() &&
            pos.quantity.isFinite() && abs(pos.quantity) > 1e-6 &&
            pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0

    fun positionsTotalPnl(positions: List<PositionItem>): Double {
        var total = 0.0
        for (p in positions) {
            if (p.unrealizedPnl.isFinite()) total += p.unrealizedPnl
        }
        return total
    }
}
