package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

private const val SYMBOL_EDGE_EPS = 1e-9

data class SymbolEdgeRow(
    val symbol: String,
    val trades: Int,
    val wins: Int,
    val losses: Int,
    val winRatePct: Double,
    val netPnlUsd: Double,
    val profitFactor: Double?,
    val profitFactorInfinite: Boolean,
)

data class AutoBotSymbolEdgeSummary(
    val validTrades: Int,
    val totalSymbols: Int,
    val rows: List<SymbolEdgeRow>,
    val bestSymbol: String?,
    val weakSymbol: String?,
)

/**
 * Pure KMP per-symbol win-rate, net PnL, and profit-factor leaderboard for
 * `QuantAiScreen` Auto-Bot view. Reuses [AutoBotSessionHelper.formatSignedUsd]
 * and [OrderSpreadCostHelper.formatFixed]; zero new fields added to `Strings`.
 */
object AutoBotSymbolEdgeHelper {

    fun summarize(
        trades: List<ClosedTradeRecord>,
        maxRows: Int = 4,
    ): AutoBotSymbolEdgeSummary {
        val grouped = LinkedHashMap<String, MutableList<ClosedTradeRecord>>()
        var validTrades = 0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val sym = tr.symbol.trim().uppercase().ifBlank { continue }
            grouped.getOrPut(sym) { mutableListOf() }.add(tr)
            validTrades++
        }

        if (grouped.isEmpty()) {
            return AutoBotSymbolEdgeSummary(
                validTrades = 0,
                totalSymbols = 0,
                rows = emptyList(),
                bestSymbol = null,
                weakSymbol = null,
            )
        }

        val allRows = grouped.entries.map { (sym, list) ->
            var wins = 0
            var losses = 0
            var grossWin = 0.0
            var grossLoss = 0.0
            var net = 0.0
            for (tr in list) {
                net += tr.netPnlUsd
                when {
                    tr.netPnlUsd > SYMBOL_EDGE_EPS -> {
                        wins++
                        grossWin += tr.netPnlUsd
                    }
                    tr.netPnlUsd < -SYMBOL_EDGE_EPS -> {
                        losses++
                        grossLoss += abs(tr.netPnlUsd)
                    }
                }
            }
            val pfInf = grossWin > SYMBOL_EDGE_EPS && grossLoss <= SYMBOL_EDGE_EPS
            val pf = if (grossLoss > SYMBOL_EDGE_EPS) grossWin / grossLoss else null
            SymbolEdgeRow(
                symbol = sym,
                trades = list.size,
                wins = wins,
                losses = losses,
                winRatePct = (wins.toDouble() / list.size.toDouble()) * 100.0,
                netPnlUsd = net,
                profitFactor = pf,
                profitFactorInfinite = pfInf,
            )
        }.sortedWith(
            compareByDescending<SymbolEdgeRow> { it.netPnlUsd }
                .thenBy { it.symbol },
        )

        val best = allRows.firstOrNull { it.netPnlUsd > SYMBOL_EDGE_EPS }?.symbol
        val weak = allRows
            .filter { it.netPnlUsd < -SYMBOL_EDGE_EPS && it.symbol != best }
            .minByOrNull { it.netPnlUsd }
            ?.symbol

        val limit = maxRows.coerceAtLeast(1)
        return AutoBotSymbolEdgeSummary(
            validTrades = validTrades,
            totalSymbols = allRows.size,
            rows = allRows.take(limit),
            bestSymbol = best,
            weakSymbol = weak,
        )
    }

    fun formatPf(row: SymbolEdgeRow): String = when {
        row.profitFactorInfinite -> "∞"
        row.profitFactor != null && row.profitFactor.isFinite() ->
            OrderSpreadCostHelper.formatFixed(row.profitFactor, 2)
        else -> "—"
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ผลงานแยกตามสินทรัพย์"
        AppLang.EN -> "Symbol Edge Breakdown"
        AppLang.ZH -> "各品种表现明细"
        AppLang.VI -> "Hiệu suất theo mã"
        AppLang.ID -> "Rincian Edge Simbol"
    }

    fun bestTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เด่น"
        AppLang.EN -> "BEST"
        AppLang.ZH -> "最佳"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "UNGGUL"
    }

    fun weakTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "อ่อน"
        AppLang.EN -> "WEAK"
        AppLang.ZH -> "偏弱"
        AppLang.VI -> "YẾU"
        AppLang.ID -> "LEMAH"
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้เพื่อดู Win Rate และ Profit Factor แยกตามเหรียญ/หุ้น"
        AppLang.EN -> "Close trades to rank per-symbol win rate and profit factor."
        AppLang.ZH -> "平仓后将按品种对比胜率与盈亏比。"
        AppLang.VI -> "Đóng lệnh để xếp hạng tỷ lệ thắng & PF theo từng mã."
        AppLang.ID -> "Tutup transaksi untuk memeringkat win rate & PF per simbol."
    }
}
