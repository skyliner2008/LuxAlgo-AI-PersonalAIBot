package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.round

private const val EXT_EPS = 1e-9

enum class StreakKind {
    WIN,
    LOSS,
    FLAT,
    NONE,
}

data class AutoBotExtremesSummary(
    val tradeCount: Int,
    val bestTrade: ClosedTradeRecord?,
    val worstTrade: ClosedTradeRecord?,
    val totalFeesUsd: Double,
    val feeDragPct: Double,
    val activeStreakKind: StreakKind,
    val activeStreakCount: Int,
    val maxWinStreak: Int,
    val maxLossStreak: Int,
)

/**
 * Pure KMP analytics helper extracting best/worst closed trades, bounded fee-drag %,
 * and active/max win-loss streaks from `recentClosedTrades`.
 * Uses 1e-9 breakeven parity matching `QuantPaperEngine.kt` and Web `journalAnalytics.ts`.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AutoBotExtremesHelper {

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotExtremesSummary {
        val validIndexed = trades.withIndex().filter { it.value.netPnlUsd.isFinite() }
        if (validIndexed.isEmpty()) {
            return AutoBotExtremesSummary(
                tradeCount = 0,
                bestTrade = null,
                worstTrade = null,
                totalFeesUsd = 0.0,
                feeDragPct = 0.0,
                activeStreakKind = StreakKind.NONE,
                activeStreakCount = 0,
                maxWinStreak = 0,
                maxLossStreak = 0,
            )
        }

        // Order newest-first using closedAtMs when present, preserving input order as tie-breaker.
        val newestFirst = validIndexed
            .sortedWith(
                compareByDescending<IndexedValue<ClosedTradeRecord>> {
                    if (it.value.closedAtMs > 0L) it.value.closedAtMs else 0L
                }.thenBy { it.index },
            )
            .map { it.value }

        var best = newestFirst[0]
        var worst = newestFirst[0]
        var totalFees = 0.0
        var grossAbs = 0.0

        for (tr in newestFirst) {
            if (tr.netPnlUsd > best.netPnlUsd) best = tr
            if (tr.netPnlUsd < worst.netPnlUsd) worst = tr
            val fee = if (tr.feesUsd.isFinite() && tr.feesUsd > 0.0) tr.feesUsd else 0.0
            totalFees += fee
            grossAbs += abs(tr.netPnlUsd) + fee
        }

        val feeDragPct = if (grossAbs > EXT_EPS) {
            ((totalFees / grossAbs) * 100.0).coerceIn(0.0, 100.0)
        } else {
            0.0
        }

        fun kindOf(pnl: Double): StreakKind = when {
            pnl > EXT_EPS -> StreakKind.WIN
            pnl < -EXT_EPS -> StreakKind.LOSS
            else -> StreakKind.FLAT
        }

        val activeKind = kindOf(newestFirst[0].netPnlUsd)
        var activeCount = 0
        for (tr in newestFirst) {
            if (kindOf(tr.netPnlUsd) == activeKind) activeCount++ else break
        }

        var maxWin = 0
        var maxLoss = 0
        var runKind = StreakKind.NONE
        var runCount = 0
        for (tr in newestFirst.asReversed()) {
            val k = kindOf(tr.netPnlUsd)
            if (k == runKind) {
                runCount++
            } else {
                runKind = k
                runCount = 1
            }
            if (k == StreakKind.WIN && runCount > maxWin) maxWin = runCount
            if (k == StreakKind.LOSS && runCount > maxLoss) maxLoss = runCount
        }

        return AutoBotExtremesSummary(
            tradeCount = newestFirst.size,
            bestTrade = best,
            worstTrade = worst,
            totalFeesUsd = totalFees,
            feeDragPct = feeDragPct,
            activeStreakKind = activeKind,
            activeStreakCount = activeCount,
            maxWinStreak = maxWin,
            maxLossStreak = maxLoss,
        )
    }

    fun formatPctOneDecimal(pct: Double): String {
        if (!pct.isFinite()) return "—"
        return "${round(pct * 10.0) / 10.0}%"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สถิติสุดขั้ว & สตรีค"
        AppLang.EN -> "Extremes & Streak"
        AppLang.ZH -> "极值与连胜连亏"
        AppLang.VI -> "Cực trị & Chuỗi"
        AppLang.ID -> "Ekstrem & Streak"
    }

    fun bestLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ดีสุด"
        AppLang.EN -> "Best"
        AppLang.ZH -> "最佳"
        AppLang.VI -> "Tốt nhất"
        AppLang.ID -> "Terbaik"
    }

    fun worstLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "แย่สุด"
        AppLang.EN -> "Worst"
        AppLang.ZH -> "最差"
        AppLang.VI -> "Tệ nhất"
        AppLang.ID -> "Terburuk"
    }

    fun feesLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ค่าธรรมเนียม"
        AppLang.EN -> "Fee Drag"
        AppLang.ZH -> "手续费占比"
        AppLang.VI -> "Tỷ lệ phí"
        AppLang.ID -> "Rasio Biaya"
    }

    fun streakPillText(summary: AutoBotExtremesSummary, lang: AppLang): String = when (summary.activeStreakKind) {
        StreakKind.WIN -> when (lang) {
            AppLang.TH -> "ชนะติด ${summary.activeStreakCount}"
            AppLang.EN -> "${summary.activeStreakCount}W Streak"
            AppLang.ZH -> "${summary.activeStreakCount}连胜"
            AppLang.VI -> "${summary.activeStreakCount} Thắng"
            AppLang.ID -> "${summary.activeStreakCount} Menang"
        }
        StreakKind.LOSS -> when (lang) {
            AppLang.TH -> "แพ้ติด ${summary.activeStreakCount}"
            AppLang.EN -> "${summary.activeStreakCount}L Streak"
            AppLang.ZH -> "${summary.activeStreakCount}连亏"
            AppLang.VI -> "${summary.activeStreakCount} Thua"
            AppLang.ID -> "${summary.activeStreakCount} Kalah"
        }
        StreakKind.FLAT -> when (lang) {
            AppLang.TH -> "เสมอ ${summary.activeStreakCount}"
            AppLang.EN -> "${summary.activeStreakCount}BE"
            AppLang.ZH -> "${summary.activeStreakCount}平"
            AppLang.VI -> "${summary.activeStreakCount} Hòa"
            AppLang.ID -> "${summary.activeStreakCount} Seri"
        }
        StreakKind.NONE -> "—"
    }
}
