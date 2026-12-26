package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

data class AlertDistanceBucketSummary(
    val crossedCount: Int,
    val nearCount: Int,
    val midCount: Int,
    val farCount: Int,
    val unpricedCount: Int,
    val pricedTotal: Int,
    val totalActive: Int,
    val hotPct: Double,
    val isHotCluster: Boolean,
)

/**
 * Pure KMP helper bucketing active untriggered alerts by % target distance
 * (`<=1%`, `1-5%`, `>5%`, plus already-crossed & unpriced) by reusing
 * [AlertProximityHelper.evaluate].
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AlertDistanceBucketHelper {
    const val HOT_SHARE_PCT: Double = 50.0
    const val HOT_COUNT_THRESHOLD: Int = 2

    fun summarize(
        alerts: List<PriceAlertItem>,
        priceForSymbol: (String) -> Double?,
    ): AlertDistanceBucketSummary {
        var crossed = 0
        var near = 0
        var mid = 0
        var far = 0
        var unpriced = 0

        for (al in alerts) {
            if (!al.active || al.triggered) continue
            val prox = AlertProximityHelper.evaluate(al, priceForSymbol(al.symbol))
            if (prox == null) {
                unpriced += 1
                continue
            }
            when (prox.tier) {
                AlertProximityTier.CROSSED -> crossed += 1
                AlertProximityTier.NEAR -> near += 1
                AlertProximityTier.NORMAL -> mid += 1
                AlertProximityTier.FAR -> far += 1
            }
        }

        val pricedTotal = crossed + near + mid + far
        val totalActive = pricedTotal + unpriced
        val hotCount = crossed + near
        val hotPct = if (pricedTotal > 0) (hotCount.toDouble() / pricedTotal.toDouble()) * 100.0 else 0.0
        val isHotCluster = hotCount >= HOT_COUNT_THRESHOLD || (pricedTotal >= 2 && hotPct >= HOT_SHARE_PCT)

        return AlertDistanceBucketSummary(
            crossedCount = crossed,
            nearCount = near,
            midCount = mid,
            farCount = far,
            unpricedCount = unpriced,
            pricedTotal = pricedTotal,
            totalActive = totalActive,
            hotPct = hotPct,
            isHotCluster = isHotCluster,
        )
    }

    fun sectionLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ระยะเป้า"
        AppLang.EN -> "DIST"
        AppLang.ZH -> "距目标"
        AppLang.VI -> "CÁCH"
        AppLang.ID -> "JARAK"
    }

    fun hotBadgeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "โซนร้อน"
        AppLang.EN -> "HOT"
        AppLang.ZH -> "密集"
        AppLang.VI -> "NÓNG"
        AppLang.ID -> "PANAS"
    }

    private fun hitTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ถึง"
        AppLang.EN -> "HIT"
        AppLang.ZH -> "触"
        AppLang.VI -> "CHẠM"
        AppLang.ID -> "KENA"
    }

    fun compactCountsText(summary: AlertDistanceBucketSummary, lang: AppLang): String {
        val parts = mutableListOf<String>()
        if (summary.crossedCount > 0) {
            parts.add("${hitTag(lang)}:${summary.crossedCount}")
        }
        parts.add("≤1%:${summary.nearCount}")
        parts.add("1-5%:${summary.midCount}")
        parts.add(">5%:${summary.farCount}")
        if (summary.unpricedCount > 0) {
            parts.add("?:${summary.unpricedCount}")
        }
        return parts.joinToString(" · ")
    }
}
