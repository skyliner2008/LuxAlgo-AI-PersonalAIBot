package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney

data class EquityCurveModel(
    val points: List<Double>,
    val minVal: Double,
    val maxVal: Double,
    val startEquity: Double,
    val endEquity: Double,
    val deltaUsd: Double,
    val peakEquity: Double,
    val maxDrawdownUsd: Double,
    val tradeCount: Int,
)

/**
 * Pure KMP helper for reconstructing the cumulative paper-portfolio equity curve
 * and exporting a clean text/CSV ledger summary with zero Android/iOS dependencies.
 */
object JournalEquityHelper {

    fun buildEquityCurve(
        tradesNewestFirst: List<ClosedTradeRecord>,
        initialCapital: Double = 100_000.0,
        currentNetPnl: Double = 0.0,
    ): EquityCurveModel {
        val safeInit = if (initialCapital.isFinite() && initialCapital > 0.0) initialCapital else 100_000.0
        val validNewestFirst = tradesNewestFirst.filter { it.netPnlUsd.isFinite() }

        // Restore chronological order (oldest -> newest). Preserve reverse index order when timestamps are tied or 0.
        val chronological = validNewestFirst
            .asReversed()
            .withIndex()
            .sortedWith(compareBy<IndexedValue<ClosedTradeRecord>>(
                { if (it.value.closedAtMs > 0L) 0 else 1 },
                { it.value.closedAtMs },
                { it.index },
            ))
            .map { it.value }

        val sumRecentPnl = chronological.sumOf { it.netPnlUsd }
        val safeLifetimePnl = if (currentNetPnl.isFinite()) currentNetPnl else sumRecentPnl
        // If >50 trades have ever closed, offset startEquity so the curve ends at exact lifetime equity.
        val windowStartEquity = if (chronological.isEmpty()) {
            safeInit + safeLifetimePnl
        } else {
            safeInit + (safeLifetimePnl - sumRecentPnl)
        }

        val points = ArrayList<Double>(chronological.size + 1)
        var equity = windowStartEquity
        var peak = equity
        var maxDd = 0.0
        var minVal = equity
        var maxVal = equity
        points.add(equity)

        for (trade in chronological) {
            equity += trade.netPnlUsd
            points.add(equity)
            if (equity > peak) peak = equity
            val dd = peak - equity
            if (dd > maxDd) maxDd = dd
            if (equity < minVal) minVal = equity
            if (equity > maxVal) maxVal = equity
        }

        return EquityCurveModel(
            points = points,
            minVal = minVal,
            maxVal = maxVal,
            startEquity = windowStartEquity,
            endEquity = equity,
            deltaUsd = equity - windowStartEquity,
            peakEquity = peak,
            maxDrawdownUsd = maxDd,
            tradeCount = chronological.size,
        )
    }

    fun formatLedgerCsv(trades: List<ClosedTradeRecord>): String {
        val sb = StringBuilder()
        sb.appendLine("Symbol,Side,Qty,Entry,Exit,Fees,NetPnL,ReturnPct,Reason,ClosedAtMs")
        for (tr in trades) {
            val pxDec = if (tr.exitPrice >= 50.0) 2 else if (tr.exitPrice >= 5.0) 3 else 5
            sb.append(escapeCsv(tr.symbol)).append(',')
            sb.append(escapeCsv(tr.side.uppercase())).append(',')
            sb.append(formatPrice(tr.quantity, 4)).append(',')
            sb.append(formatPrice(tr.entryPrice, pxDec)).append(',')
            sb.append(formatPrice(tr.exitPrice, pxDec)).append(',')
            sb.append(formatPrice(tr.feesUsd, 2)).append(',')
            sb.append(formatPrice(tr.netPnlUsd, 2)).append(',')
            sb.append(formatPrice(tr.returnPct, 2)).append(',')
            sb.append(escapeCsv(tr.closeReason)).append(',')
            sb.append(tr.closedAtMs)
            sb.appendLine()
        }
        return sb.toString().trimEnd()
    }

    fun formatLedgerExport(
        journal: JournalSnapshot,
        riskRuleName: String,
        initialCapital: Double = 100_000.0,
    ): String {
        val curve = buildEquityCurve(journal.recentClosedTrades, initialCapital, journal.netPnl)
        val winRate = journal.winRate?.let { "${formatPrice(it * 100.0, 1)}%" } ?: "-"
        val pf = journal.profitFactor?.let { formatPrice(it, 2) } ?: "-"
        val edge = journal.edgeScore?.let { formatPrice(it, 1) } ?: "-"
        return buildString {
            appendLine("PersonalAIBot-Trading — Paper Trade Ledger")
            appendLine("Rule: $riskRuleName")
            appendLine(
                "Closed: ${journal.closedTrades}/${journal.totalTrades} | " +
                    "Net PnL: ${formatSignedMoney(journal.netPnl)} | " +
                    "Equity: $${formatPrice(curve.endEquity, 2)}",
            )
            appendLine(
                "Win Rate: $winRate | PF: $pf | Edge: $edge | " +
                    "Max DD: -$${formatPrice(journal.maxDrawdownUsd, 0)} (${formatPrice(journal.maxDrawdownPct, 2)}%)",
            )
            if (journal.recentClosedTrades.isNotEmpty()) {
                appendLine()
                append(formatLedgerCsv(journal.recentClosedTrades))
            }
        }.trimEnd()
    }

    private fun escapeCsv(raw: String): String {
        val needsGuard = raw.startsWith('=') || raw.startsWith('+') || raw.startsWith('-') || raw.startsWith('@')
        val safe = if (needsGuard) "'$raw" else raw
        return if (safe.contains(',') || safe.contains('"') || safe.contains('\n') || safe.contains('\r')) {
            "\"${safe.replace("\"", "\"\"")}\""
        } else {
            safe
        }
    }
}
