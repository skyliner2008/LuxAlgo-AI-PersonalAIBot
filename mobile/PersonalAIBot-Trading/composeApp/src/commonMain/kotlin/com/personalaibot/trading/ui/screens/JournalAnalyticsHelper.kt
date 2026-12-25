package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

data class SymbolPerformanceRow(
    val symbol: String,
    val trades: Int,
    val wins: Int,
    val losses: Int,
    val breakevens: Int,
    val netPnl: Double,
    val feesUsd: Double,
    val winRatePct: Double,
    val profitFactor: Double?,
    val profitFactorInfinite: Boolean,
)

data class JournalDetailSummary(
    val avgWinUsd: Double,
    val avgLossUsd: Double,
    val expectancyUsd: Double,
    val totalFeesUsd: Double,
    val tpHits: Int,
    val slHits: Int,
    val manualExits: Int,
)

/**
 * Pure KMP per-symbol breakdown, expectancy, and close-reason analytics helper
 * for MenuScreen's JournalRiskDialog (strict > 1e-9 win / < -1e-9 loss parity with Web).
 */
object JournalAnalyticsHelper {
    private const val EPS = 1e-9

    fun computeSymbolBreakdown(trades: List<ClosedTradeRecord>): List<SymbolPerformanceRow> {
        data class Acc(
            var trades: Int = 0,
            var wins: Int = 0,
            var losses: Int = 0,
            var breakevens: Int = 0,
            var netPnl: Double = 0.0,
            var grossWin: Double = 0.0,
            var grossLoss: Double = 0.0,
            var fees: Double = 0.0,
        )

        val bySym = LinkedHashMap<String, Acc>()
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val sym = tr.symbol.trim().uppercase().ifBlank { continue }
            val acc = bySym.getOrPut(sym) { Acc() }
            acc.trades += 1
            acc.netPnl += tr.netPnlUsd
            if (tr.feesUsd.isFinite() && tr.feesUsd > 0.0) acc.fees += tr.feesUsd
            when {
                tr.netPnlUsd > EPS -> {
                    acc.wins += 1
                    acc.grossWin += tr.netPnlUsd
                }
                tr.netPnlUsd < -EPS -> {
                    acc.losses += 1
                    acc.grossLoss += abs(tr.netPnlUsd)
                }
                else -> acc.breakevens += 1
            }
        }

        return bySym.entries.map { (sym, acc) ->
            val wrPct = if (acc.trades > 0) (acc.wins.toDouble() / acc.trades.toDouble()) * 100.0 else 0.0
            val pfInf = acc.grossLoss <= EPS && acc.grossWin > EPS
            val pf = when {
                acc.grossLoss > EPS -> acc.grossWin / acc.grossLoss
                else -> null
            }
            SymbolPerformanceRow(
                symbol = sym,
                trades = acc.trades,
                wins = acc.wins,
                losses = acc.losses,
                breakevens = acc.breakevens,
                netPnl = acc.netPnl,
                feesUsd = acc.fees,
                winRatePct = wrPct,
                profitFactor = pf,
                profitFactorInfinite = pfInf,
            )
        }.sortedWith(compareByDescending<SymbolPerformanceRow> { abs(it.netPnl) }.thenBy { it.symbol })
    }

    fun filterTradesBySymbol(
        trades: List<ClosedTradeRecord>,
        symbol: String?,
    ): List<ClosedTradeRecord> {
        val target = symbol?.trim()?.uppercase()?.takeIf { it.isNotEmpty() } ?: return trades
        return trades.filter { it.symbol.trim().uppercase() == target }
    }

    fun computeDetailSummary(trades: List<ClosedTradeRecord>): JournalDetailSummary {
        var validCount = 0
        var wins = 0
        var losses = 0
        var grossWin = 0.0
        var grossLoss = 0.0
        var fees = 0.0
        var tpHits = 0
        var slHits = 0
        var manualExits = 0

        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            validCount += 1
            if (tr.feesUsd.isFinite() && tr.feesUsd > 0.0) fees += tr.feesUsd
            when {
                tr.netPnlUsd > EPS -> {
                    wins += 1
                    grossWin += tr.netPnlUsd
                }
                tr.netPnlUsd < -EPS -> {
                    losses += 1
                    grossLoss += abs(tr.netPnlUsd)
                }
            }
            when {
                tr.closeReason.contains("TP", ignoreCase = true) -> tpHits += 1
                tr.closeReason.contains("SL", ignoreCase = true) -> slHits += 1
                else -> manualExits += 1
            }
        }

        val avgWin = if (wins > 0) grossWin / wins.toDouble() else 0.0
        val avgLoss = if (losses > 0) grossLoss / losses.toDouble() else 0.0
        val expectancy = if (validCount > 0) {
            ((wins.toDouble() / validCount.toDouble()) * avgWin) -
                ((losses.toDouble() / validCount.toDouble()) * avgLoss)
        } else {
            0.0
        }
        return JournalDetailSummary(
            avgWinUsd = avgWin,
            avgLossUsd = avgLoss,
            expectancyUsd = expectancy,
            totalFeesUsd = fees,
            tpHits = tpHits,
            slHits = slHits,
            manualExits = manualExits,
        )
    }
}
