package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

data class AlertFilterHealthSummary(
    val statusFilterActive: Boolean,
    val symbolFilterActive: Boolean,
    val queryFilterActive: Boolean,
    val activeFilterCount: Int,
    val hasActiveFilter: Boolean,
    val matchedCount: Int,
    val totalCount: Int,
    val totalNearCount: Int,
    val filteredNearCount: Int,
)

/**
 * Pure KMP helper summarizing active alert filters (`status + symbol + query`),
 * matched/total counts, and live `NEAR <=1%` trigger counts via `AlertProximityHelper`.
 * Zero new fields added to `Strings`.
 */
object AlertFilterHealthHelper {
    fun summarize(
        allAlerts: List<PriceAlertItem>,
        filteredAlerts: List<PriceAlertItem>,
        selectedSegment: Int,
        effectiveSymbolGroup: String?,
        searchQuery: String,
        priceForSymbol: (String) -> Double?,
        nearThresholdPct: Double = AlertProximityHelper.NEAR_THRESHOLD_PCT,
    ): AlertFilterHealthSummary {
        val statusActive = selectedSegment in 1..3
        val symbolActive = !effectiveSymbolGroup.isNullOrBlank()
        val queryActive = searchQuery.isNotBlank()
        val count = (if (statusActive) 1 else 0) +
            (if (symbolActive) 1 else 0) +
            (if (queryActive) 1 else 0)
        val totalNear = AlertProximityHelper.countNear(
            alerts = allAlerts,
            priceForSymbol = priceForSymbol,
            nearThresholdPct = nearThresholdPct,
        )
        val filteredNear = if (count == 0 && filteredAlerts.size == allAlerts.size) {
            totalNear
        } else {
            AlertProximityHelper.countNear(
                alerts = filteredAlerts,
                priceForSymbol = priceForSymbol,
                nearThresholdPct = nearThresholdPct,
            )
        }
        return AlertFilterHealthSummary(
            statusFilterActive = statusActive,
            symbolFilterActive = symbolActive,
            queryFilterActive = queryActive,
            activeFilterCount = count,
            hasActiveFilter = count > 0,
            matchedCount = filteredAlerts.size,
            totalCount = allAlerts.size,
            totalNearCount = totalNear,
            filteredNearCount = filteredNear,
        )
    }

    fun filterBadgeText(summary: AlertFilterHealthSummary, lang: AppLang): String {
        val ratio = "${summary.matchedCount}/${summary.totalCount}"
        val n = summary.activeFilterCount
        return when (lang) {
            AppLang.TH -> "กรอง $n · $ratio"
            AppLang.EN -> "$n ${if (n == 1) "filter" else "filters"} · $ratio"
            AppLang.ZH -> "筛选 $n · $ratio"
            AppLang.VI -> "Lọc $n · $ratio"
            AppLang.ID -> "Filter $n · $ratio"
        }
    }

    fun nearPillText(count: Int, lang: AppLang): String = when (lang) {
        AppLang.TH -> "ใกล้ $count"
        AppLang.EN -> "NEAR $count"
        AppLang.ZH -> "接近 $count"
        AppLang.VI -> "GẦN $count"
        AppLang.ID -> "DEKAT $count"
    }

    fun resetLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "รีเซ็ต"
        AppLang.EN -> "Reset"
        AppLang.ZH -> "重置"
        AppLang.VI -> "Đặt lại"
        AppLang.ID -> "Atur ulang"
    }
}
