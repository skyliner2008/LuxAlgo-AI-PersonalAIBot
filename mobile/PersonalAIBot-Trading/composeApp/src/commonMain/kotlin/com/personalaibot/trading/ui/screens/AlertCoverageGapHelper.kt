package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.roundToInt

enum class AlertCoverageGapState {
    EMPTY,
    COVERED,
    WATCH_GAP,
}

data class AlertCoverageGapSummary(
    val state: AlertCoverageGapState,
    val pinnedCount: Int,
    val coveredCount: Int,
    val coveragePct: Int,
    val missingSymbols: List<String>,
)

/**
 * Pure KMP pinned-watchlist alert coverage auditor for `AlertsScreen`.
 * Compares pinned watchlist tickers against active un-triggered alerts
 * (reusing [AlertGroupHelper.normalizeBare]) so traders spot un-guarded
 * priority symbols immediately. Zero new fields added to `Strings`.
 */
object AlertCoverageGapHelper {

    fun summarize(
        watchlist: List<WatchlistItem>,
        alerts: List<PriceAlertItem>,
    ): AlertCoverageGapSummary {
        val pinnedSymbols = LinkedHashSet<String>()
        for (item in watchlist) {
            if (!item.pinned) continue
            val bare = AlertGroupHelper.normalizeBare(item.symbol)
            if (bare.isNotEmpty()) {
                pinnedSymbols.add(bare)
            }
        }
        if (pinnedSymbols.isEmpty()) {
            return AlertCoverageGapSummary(
                state = AlertCoverageGapState.EMPTY,
                pinnedCount = 0,
                coveredCount = 0,
                coveragePct = 0,
                missingSymbols = emptyList(),
            )
        }

        val activeAlertSymbols = alerts
            .asSequence()
            .filter { it.active && !it.triggered }
            .map { AlertGroupHelper.normalizeBare(it.symbol) }
            .filter { it.isNotEmpty() }
            .toSet()

        val missing = pinnedSymbols.filter { it !in activeAlertSymbols }
        val total = pinnedSymbols.size
        val covered = total - missing.size
        val pct = ((covered.toDouble() * 100.0) / total.toDouble()).roundToInt()

        val state = if (missing.isEmpty()) {
            AlertCoverageGapState.COVERED
        } else {
            AlertCoverageGapState.WATCH_GAP
        }

        return AlertCoverageGapSummary(
            state = state,
            pinnedCount = total,
            coveredCount = covered,
            coveragePct = pct,
            missingSymbols = missing,
        )
    }

    fun badgeLabel(state: AlertCoverageGapState, lang: AppLang): String = when (state) {
        AlertCoverageGapState.COVERED -> when (lang) {
            AppLang.TH -> "ครบ"
            AppLang.EN -> "COVERED"
            AppLang.ZH -> "已覆盖"
            AppLang.VI -> "ĐỦ BÁO"
            AppLang.ID -> "TERCAKUP"
        }
        AlertCoverageGapState.WATCH_GAP -> when (lang) {
            AppLang.TH -> "ขาดเตือน"
            AppLang.EN -> "GAP"
            AppLang.ZH -> "缺提醒"
            AppLang.VI -> "THIẾU BÁO"
            AppLang.ID -> "CELAH"
        }
        AlertCoverageGapState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "NONE"
            AppLang.ZH -> "无"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun compactText(summary: AlertCoverageGapSummary, lang: AppLang): String = when (summary.state) {
        AlertCoverageGapState.EMPTY -> when (lang) {
            AppLang.TH -> "ปักหมุด: ยังไม่มีรายการ"
            AppLang.EN -> "Pinned: none yet"
            AppLang.ZH -> "置顶: 暂无标的"
            AppLang.VI -> "Ghim: chưa có mã"
            AppLang.ID -> "Semat: belum ada"
        }
        AlertCoverageGapState.COVERED -> {
            val ratio = "${summary.coveredCount}/${summary.pinnedCount} (${summary.coveragePct}%)"
            when (lang) {
                AppLang.TH -> "ปักหมุด: ${ratio} มีเตือนครบ"
                AppLang.EN -> "Pinned: ${ratio} alerted"
                AppLang.ZH -> "置顶: ${ratio} 均已设提醒"
                AppLang.VI -> "Ghim: ${ratio} đã đặt báo"
                AppLang.ID -> "Semat: ${ratio} ber-alarm"
            }
        }
        AlertCoverageGapState.WATCH_GAP -> {
            val ratio = "${summary.coveredCount}/${summary.pinnedCount}"
            val shown = summary.missingSymbols.take(2).joinToString(",") { it.take(8) }
            val extra = (summary.missingSymbols.size - 2).coerceAtLeast(0)
            val preview = if (extra > 0) "${shown} +${extra}" else shown
            when (lang) {
                AppLang.TH -> "ปักหมุด ${ratio} · ขาด: ${preview}"
                AppLang.EN -> "Pinned ${ratio} · Missing: ${preview}"
                AppLang.ZH -> "置顶 ${ratio} · 缺失: ${preview}"
                AppLang.VI -> "Ghim ${ratio} · Thiếu: ${preview}"
                AppLang.ID -> "Semat ${ratio} · Belum: ${preview}"
            }
        }
    }
}
