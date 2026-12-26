package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs

data class AlertOverlapCluster(
    val alerts: List<PriceAlertItem>,
    val minPrice: Double,
    val maxPrice: Double,
    val spanPct: Double,
    val hasOppositeConditions: Boolean,
)

data class ChartAlertClusterSummary(
    val activeCount: Int,
    val clusterCount: Int,
    val clusteredAlertCount: Int,
    val tightestGapPct: Double?,
    val hasOverlapConflict: Boolean,
    val clusters: List<AlertOverlapCluster>,
) {
    val hasClusters: Boolean get() = clusterCount > 0
}

/**
 * Pure KMP detector identifying >=2 active alerts clustered within `<=0.25%` on the active chart
 * symbol, highlighting redundant triggers and opposite-direction whipsaw conflicts.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object ChartAlertClusterHelper {
    const val DEFAULT_CLUSTER_PCT: Double = 0.25

    fun detect(
        alerts: List<PriceAlertItem>,
        clusterThresholdPct: Double = DEFAULT_CLUSTER_PCT,
    ): ChartAlertClusterSummary {
        val threshold = if (clusterThresholdPct.isFinite() && clusterThresholdPct > 0.0) {
            clusterThresholdPct
        } else {
            DEFAULT_CLUSTER_PCT
        }

        val active = alerts
            .filter { it.active && !it.triggered && it.targetPrice.isFinite() && it.targetPrice > 0.0 }
            .sortedBy { it.targetPrice }

        if (active.size < 2) {
            return ChartAlertClusterSummary(
                activeCount = active.size,
                clusterCount = 0,
                clusteredAlertCount = 0,
                tightestGapPct = null,
                hasOverlapConflict = false,
                clusters = emptyList(),
            )
        }

        var tightestGap: Double? = null
        val groups = mutableListOf<MutableList<PriceAlertItem>>()
        var current = mutableListOf(active.first())

        for (i in 1 until active.size) {
            val prev = active[i - 1]
            val item = active[i]
            val gapPct = (abs(item.targetPrice - prev.targetPrice) / prev.targetPrice) * 100.0
            if (tightestGap == null || gapPct < tightestGap) tightestGap = gapPct
            if (gapPct <= threshold) {
                current += item
            } else {
                if (current.size >= 2) groups += current
                current = mutableListOf(item)
            }
        }
        if (current.size >= 2) groups += current

        val clusters = groups.map { list ->
            val minPx = list.first().targetPrice
            val maxPx = list.last().targetPrice
            val spanPct = ((maxPx - minPx) / minPx) * 100.0
            val conds = list.map { it.condition.trim().uppercase() }.toSet()
            AlertOverlapCluster(
                alerts = list,
                minPrice = minPx,
                maxPrice = maxPx,
                spanPct = spanPct,
                hasOppositeConditions = conds.contains("ABOVE") && conds.contains("BELOW"),
            )
        }

        return ChartAlertClusterSummary(
            activeCount = active.size,
            clusterCount = clusters.size,
            clusteredAlertCount = clusters.sumOf { it.alerts.size },
            tightestGapPct = tightestGap,
            hasOverlapConflict = clusters.any { it.hasOppositeConditions },
            clusters = clusters,
        )
    }

    fun badgeText(summary: ChartAlertClusterSummary, lang: AppLang): String {
        val n = summary.clusteredAlertCount
        return if (summary.hasOverlapConflict) {
            when (lang) {
                AppLang.TH -> "แจ้งเตือนชนกัน $n"
                AppLang.EN -> "Conflict ×$n"
                AppLang.ZH -> "冲突提醒 ×$n"
                AppLang.VI -> "Xung đột ×$n"
                AppLang.ID -> "Konflik ×$n"
            }
        } else {
            when (lang) {
                AppLang.TH -> "เตือนซ้อน $n"
                AppLang.EN -> "Cluster ×$n"
                AppLang.ZH -> "重叠提醒 ×$n"
                AppLang.VI -> "Cụm ×$n"
                AppLang.ID -> "Klaster ×$n"
            }
        }
    }
}
