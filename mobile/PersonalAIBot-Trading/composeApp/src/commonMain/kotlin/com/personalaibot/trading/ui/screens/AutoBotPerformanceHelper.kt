package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.round

private const val BREAKEVEN_EPS = 1e-9

data class DirectionPerfStats(
    val trades: Int,
    val wins: Int,
    val losses: Int,
    val breakevens: Int,
    val netPnlUsd: Double,
    val avgReturnPct: Double,
    val winRatePct: Double?,
    val profitFactor: Double?,
    val profitFactorInfinite: Boolean,
)

data class ExitMixBreakdown(
    val tpHits: Int,
    val slHits: Int,
    val manualCloses: Int,
    val total: Int,
) {
    val tpSharePct: Float get() = if (total > 0) (tpHits.toFloat() / total.toFloat()) * 100f else 0f
    val slSharePct: Float get() = if (total > 0) (slHits.toFloat() / total.toFloat()) * 100f else 0f
    val manualSharePct: Float get() = if (total > 0) (manualCloses.toFloat() / total.toFloat()) * 100f else 0f
}

data class AutoBotPerformanceSummary(
    val totalClosed: Int,
    val longStats: DirectionPerfStats,
    val shortStats: DirectionPerfStats,
    val exitMix: ExitMixBreakdown,
    val totalFeesUsd: Double,
    val bestDirection: String?, // "long" | "short" | null
)

/**
 * Pure KMP analytics helper computing Long vs Short hit-rate, profit factor, average return %,
 * and TP / SL / Manual exit breakdown from closed paper trades.
 */
object AutoBotPerformanceHelper {

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotPerformanceSummary {
        val valid = trades.filter { it.netPnlUsd.isFinite() && it.returnPct.isFinite() }
        val longs = valid.filter {
            val s = it.side.trim().lowercase()
            s == "long" || s == "buy"
        }
        val shorts = valid.filter {
            val s = it.side.trim().lowercase()
            s == "short" || s == "sell"
        }

        val longStats = computeDirection(longs)
        val shortStats = computeDirection(shorts)

        var tp = 0
        var sl = 0
        var manual = 0
        var fees = 0.0
        for (t in valid) {
            val r = t.closeReason.trim().uppercase()
            when {
                r.contains("TP") -> tp++
                r.contains("SL") -> sl++
                else -> manual++
            }
            if (t.feesUsd.isFinite() && t.feesUsd > 0.0) {
                fees += t.feesUsd
            }
        }

        val bestDirection = when {
            longStats.trades == 0 && shortStats.trades == 0 -> null
            longStats.trades > 0 && shortStats.trades == 0 -> if (longStats.netPnlUsd > BREAKEVEN_EPS) "long" else null
            shortStats.trades > 0 && longStats.trades == 0 -> if (shortStats.netPnlUsd > BREAKEVEN_EPS) "short" else null
            longStats.netPnlUsd > shortStats.netPnlUsd + BREAKEVEN_EPS -> "long"
            shortStats.netPnlUsd > longStats.netPnlUsd + BREAKEVEN_EPS -> "short"
            else -> null
        }

        return AutoBotPerformanceSummary(
            totalClosed = valid.size,
            longStats = longStats,
            shortStats = shortStats,
            exitMix = ExitMixBreakdown(tpHits = tp, slHits = sl, manualCloses = manual, total = valid.size),
            totalFeesUsd = fees,
            bestDirection = bestDirection,
        )
    }

    private fun computeDirection(list: List<ClosedTradeRecord>): DirectionPerfStats {
        if (list.isEmpty()) {
            return DirectionPerfStats(
                trades = 0,
                wins = 0,
                losses = 0,
                breakevens = 0,
                netPnlUsd = 0.0,
                avgReturnPct = 0.0,
                winRatePct = null,
                profitFactor = null,
                profitFactorInfinite = false,
            )
        }
        var wins = 0
        var losses = 0
        var breakevens = 0
        var grossWin = 0.0
        var grossLoss = 0.0
        var netPnl = 0.0
        var sumRet = 0.0

        for (t in list) {
            netPnl += t.netPnlUsd
            sumRet += t.returnPct
            when {
                t.netPnlUsd > BREAKEVEN_EPS -> {
                    wins++
                    grossWin += t.netPnlUsd
                }
                t.netPnlUsd < -BREAKEVEN_EPS -> {
                    losses++
                    grossLoss += abs(t.netPnlUsd)
                }
                else -> breakevens++
            }
        }
        val winRatePct = (wins.toDouble() / list.size.toDouble()) * 100.0
        val pfInf = grossLoss <= BREAKEVEN_EPS && grossWin > BREAKEVEN_EPS
        val pf: Double? = if (grossLoss > BREAKEVEN_EPS) grossWin / grossLoss else null
        return DirectionPerfStats(
            trades = list.size,
            wins = wins,
            losses = losses,
            breakevens = breakevens,
            netPnlUsd = netPnl,
            avgReturnPct = sumRet / list.size.toDouble(),
            winRatePct = winRatePct,
            profitFactor = pf,
            profitFactorInfinite = pfInf,
        )
    }

    fun formatPf(stats: DirectionPerfStats): String = when {
        stats.profitFactorInfinite -> "∞"
        stats.profitFactor != null -> (round(stats.profitFactor * 100.0) / 100.0).toString()
        else -> "—"
    }

    fun formatSignedPct(value: Double): String {
        if (!value.isFinite()) return "—"
        val rounded = round(value * 100.0) / 100.0
        val sign = if (rounded > 0.0) "+" else ""
        return "$sign$rounded%"
    }
}
