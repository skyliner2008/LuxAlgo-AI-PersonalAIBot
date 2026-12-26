package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.JournalSnapshot
import kotlin.math.round

data class MenuJournalStatus(
    val closedTrades: Int,
    val winRatePct: Double?,
    val tpHitSharePct: Double?,
    val bestDirection: String?, // "long" | "short" | null
    val consistency: AutoBotConsistencySummary,
    val hasTrades: Boolean,
)

/**
 * Pure KMP summary helper powering the compact Quick Journal & Consistency Status Strip
 * on the Menu hub, reusing [AutoBotConsistencyHelper] and [AutoBotPerformanceHelper].
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object MenuJournalSummaryHelper {

    fun summarize(journal: JournalSnapshot): MenuJournalStatus {
        val perf = AutoBotPerformanceHelper.summarize(journal.recentClosedTrades)
        val consistency = AutoBotConsistencyHelper.evaluate(journal.recentClosedTrades)

        val lifetimeClosed = journal.closedTrades.coerceAtLeast(0)
        val closedTrades = maxOf(lifetimeClosed, perf.totalClosed)

        val rawWr = journal.winRate
        val winRatePct: Double? = when {
            lifetimeClosed > 0 && rawWr != null && rawWr.isFinite() && rawWr in 0.0..1.0 ->
                rawWr * 100.0
            perf.totalClosed > 0 -> {
                val totalWins = perf.longStats.wins + perf.shortStats.wins
                (totalWins.toDouble() / perf.totalClosed.toDouble()) * 100.0
            }
            else -> null
        }

        val tpSharePct: Double? = if (perf.exitMix.total > 0) {
            perf.exitMix.tpSharePct.toDouble()
        } else {
            null
        }

        return MenuJournalStatus(
            closedTrades = closedTrades,
            winRatePct = winRatePct,
            tpHitSharePct = tpSharePct,
            bestDirection = perf.bestDirection,
            consistency = consistency,
            hasTrades = closedTrades > 0,
        )
    }

    fun tradesLabel(count: Int, lang: AppLang): String {
        val safe = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "$safe ไม้"
            AppLang.EN -> if (safe == 1) "1 trade" else "$safe trades"
            AppLang.ZH -> "$safe 笔"
            AppLang.VI -> "$safe lệnh"
            AppLang.ID -> "$safe transaksi"
        }
    }

    fun winRateLabel(winRatePct: Double?): String {
        if (winRatePct == null || !winRatePct.isFinite()) return "WR —"
        val rounded = round(winRatePct.coerceIn(0.0, 100.0) * 10.0) / 10.0
        return "WR $rounded%"
    }

    fun consistencyPillText(consistency: AutoBotConsistencySummary, lang: AppLang): String {
        val statusText = AutoBotConsistencyHelper.statusLabel(consistency.status, lang)
        val shareText = AutoBotConsistencyHelper.formatSharePct(consistency.bestDaySharePct)
        return if (consistency.bestDaySharePct != null) {
            "$statusText $shareText"
        } else {
            statusText
        }
    }

    fun bestDirectionLabel(bestDirection: String?, lang: AppLang): String? = when (bestDirection) {
        "long" -> when (lang) {
            AppLang.TH -> "Long เด่น"
            AppLang.EN -> "Long edge"
            AppLang.ZH -> "多头占优"
            AppLang.VI -> "Long trội"
            AppLang.ID -> "Long unggul"
        }
        "short" -> when (lang) {
            AppLang.TH -> "Short เด่น"
            AppLang.EN -> "Short edge"
            AppLang.ZH -> "空头占优"
            AppLang.VI -> "Short trội"
            AppLang.ID -> "Short unggul"
        }
        else -> null
    }
}
