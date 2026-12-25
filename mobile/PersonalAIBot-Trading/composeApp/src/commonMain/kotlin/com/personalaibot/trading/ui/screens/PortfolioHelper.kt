package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs

enum class PortfolioSortMode {
    PNL,
    SIZE,
    SYMBOL,
}

data class PortfolioMetrics(
    val positionCount: Int,
    val winningCount: Int,
    val losingCount: Int,
    val totalNotionalUsd: Double,
    val totalUnrealizedPnl: Double,
    val maxConcentrationPct: Double,
    val topSymbol: String?,
)

/**
 * Pure KMP metrics, concentration, and safe sorting helper for MenuScreen's PortfolioSnapshotDialog.
 */
object PortfolioHelper {
    private const val EPS = 1e-9

    fun positionNotional(pos: PositionItem): Double {
        if (pos.marketValue.isFinite() && abs(pos.marketValue) > EPS) {
            return abs(pos.marketValue)
        }
        val px = when {
            pos.currentPrice.isFinite() && pos.currentPrice > 0.0 -> pos.currentPrice
            pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0 -> pos.averageEntryPrice
            else -> 0.0
        }
        val qty = pos.quantity.takeIf { it.isFinite() }?.let { abs(it) } ?: 0.0
        return (qty * px).takeIf { it.isFinite() } ?: 0.0
    }

    fun computeMetrics(
        positions: List<PositionItem>,
        equityUsd: Double,
    ): PortfolioMetrics {
        if (positions.isEmpty()) {
            return PortfolioMetrics(0, 0, 0, 0.0, 0.0, 0.0, null)
        }
        var wins = 0
        var losses = 0
        var totalNotional = 0.0
        var totalPnl = 0.0
        val symbolNotional = LinkedHashMap<String, Double>()

        for (p in positions) {
            val notional = positionNotional(p)
            totalNotional += notional
            val pnl = if (p.unrealizedPnl.isFinite()) p.unrealizedPnl else 0.0
            totalPnl += pnl
            when {
                pnl > EPS -> wins += 1
                pnl < -EPS -> losses += 1
            }
            val sym = p.symbol.trim().uppercase().ifBlank { "UNKNOWN" }
            symbolNotional[sym] = (symbolNotional[sym] ?: 0.0) + notional
        }

        val topEntry = symbolNotional.entries.maxByOrNull { it.value }
        val denom = when {
            equityUsd.isFinite() && equityUsd > 0.0 -> equityUsd
            totalNotional > 0.0 -> totalNotional
            else -> 0.0
        }
        val concentrationPct = if (topEntry != null && denom > 0.0) {
            ((topEntry.value / denom) * 100.0).coerceIn(0.0, 999.0)
        } else {
            0.0
        }

        return PortfolioMetrics(
            positionCount = positions.size,
            winningCount = wins,
            losingCount = losses,
            totalNotionalUsd = totalNotional,
            totalUnrealizedPnl = totalPnl,
            maxConcentrationPct = concentrationPct,
            topSymbol = topEntry?.key,
        )
    }

    fun sortPositions(
        positions: List<PositionItem>,
        mode: PortfolioSortMode,
    ): List<PositionItem> = when (mode) {
        PortfolioSortMode.PNL -> positions.sortedWith(
            compareByDescending<PositionItem> { if (it.unrealizedPnl.isFinite()) it.unrealizedPnl else Double.NEGATIVE_INFINITY }
                .thenBy { it.symbol.uppercase() },
        )
        PortfolioSortMode.SIZE -> positions.sortedWith(
            compareByDescending<PositionItem> { positionNotional(it) }
                .thenBy { it.symbol.uppercase() },
        )
        PortfolioSortMode.SYMBOL -> positions.sortedWith(
            compareBy<PositionItem> { it.symbol.trim().uppercase() }
                .thenByDescending { if (it.unrealizedPnl.isFinite()) it.unrealizedPnl else Double.NEGATIVE_INFINITY },
        )
    }
}
