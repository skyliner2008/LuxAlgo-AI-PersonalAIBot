package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.roundToInt

enum class AlertPriorityState {
    EMPTY,
    CONCENTRATED,
    SINGLE_SIDED,
    DIVERSIFIED,
}

data class AlertPriorityMixSummary(
    val state: AlertPriorityState,
    val totalActive: Int,
    val distinctActiveSymbols: Int,
    val topSymbol: String?,
    val topSymbolCount: Int,
    val topSymbolSharePct: Double,
    val notedActiveCount: Int,
    val crossOrOtherCount: Int,
)

/**
 * Pure KMP alert-concentration & trigger-context audit helper for `AlertsScreen`.
 * Composes [AlertGroupHelper.groupBySymbol] (bare ticker normalization) and
 * [AlertSideBalanceHelper.summarize] (side/other counts & one-sided check) with
 * zero duplicated math and zero new fields added to `Strings`.
 */
object AlertPriorityMixHelper {
    const val CONCENTRATED_SHARE_PCT: Double = 60.0
    const val MIN_CONCENTRATION_SAMPLE: Int = 2

    fun summarize(alerts: List<PriceAlertItem>): AlertPriorityMixSummary {
        val activeAlerts = alerts.filter { it.active && !it.triggered }
        if (activeAlerts.isEmpty()) {
            return AlertPriorityMixSummary(
                state = AlertPriorityState.EMPTY,
                totalActive = 0,
                distinctActiveSymbols = 0,
                topSymbol = null,
                topSymbolCount = 0,
                topSymbolSharePct = 0.0,
                notedActiveCount = 0,
                crossOrOtherCount = 0,
            )
        }

        val groups = AlertGroupHelper.groupBySymbol(activeAlerts).filter { it.activeCount > 0 }
        val side = AlertSideBalanceHelper.summarize(activeAlerts)
        val totalActive = activeAlerts.size
        val topGroup = groups.firstOrNull()
        val topSymbol = topGroup?.bareSymbol
        val topCount = topGroup?.activeCount ?: 0
        val topSharePct = (topCount.toDouble() / totalActive.toDouble()) * 100.0
        val notedCount = activeAlerts.count { it.note.isNotBlank() }

        val state = when {
            totalActive >= MIN_CONCENTRATION_SAMPLE && topSharePct >= CONCENTRATED_SHARE_PCT ->
                AlertPriorityState.CONCENTRATED
            side.isOneSided -> AlertPriorityState.SINGLE_SIDED
            else -> AlertPriorityState.DIVERSIFIED
        }

        return AlertPriorityMixSummary(
            state = state,
            totalActive = totalActive,
            distinctActiveSymbols = groups.size,
            topSymbol = topSymbol,
            topSymbolCount = topCount,
            topSymbolSharePct = topSharePct,
            notedActiveCount = notedCount,
            crossOrOtherCount = side.otherCount,
        )
    }

    fun compactText(summary: AlertPriorityMixSummary, lang: AppLang): String {
        val sym = summary.topSymbol?.take(10) ?: "—"
        val pct = summary.topSymbolSharePct.roundToInt()
        val notePart = if (summary.notedActiveCount > 0) " · N:${summary.notedActiveCount}" else ""
        val otherPart = if (summary.crossOrOtherCount > 0) " · X:${summary.crossOrOtherCount}" else ""
        val prefix = when (lang) {
            AppLang.TH -> "เด่น"
            AppLang.EN -> "Top"
            AppLang.ZH -> "集中"
            AppLang.VI -> "Tâm"
            AppLang.ID -> "Top"
        }
        return "$prefix $sym $pct% (${summary.topSymbolCount}/${summary.totalActive})$notePart$otherPart"
    }

    fun badgeLabel(state: AlertPriorityState, lang: AppLang): String = when (state) {
        AlertPriorityState.CONCENTRATED -> when (lang) {
            AppLang.TH -> "กระจุกตัว"
            AppLang.EN -> "CONC"
            AppLang.ZH -> "过度集中"
            AppLang.VI -> "TẬP TRUNG"
            AppLang.ID -> "TERPUSAT"
        }
        AlertPriorityState.SINGLE_SIDED -> when (lang) {
            AppLang.TH -> "ฝั่งเดียว"
            AppLang.EN -> "1-SIDE"
            AppLang.ZH -> "单边"
            AppLang.VI -> "MỘT PHÍA"
            AppLang.ID -> "1-ARAH"
        }
        AlertPriorityState.DIVERSIFIED -> when (lang) {
            AppLang.TH -> "กระจายดี"
            AppLang.EN -> "BROAD"
            AppLang.ZH -> "分散"
            AppLang.VI -> "PHÂN BỔ"
            AppLang.ID -> "MERATA"
        }
        AlertPriorityState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }
}
