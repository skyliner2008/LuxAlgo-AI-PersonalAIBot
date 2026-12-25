package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs
import kotlin.math.round

data class NearestAlertInfo(
    val symbol: String,
    val condition: String,
    val targetPrice: Double,
    val distancePct: Double,
)

data class AlertHealthSummary(
    val total: Int,
    val active: Int,
    val triggered: Int,
    val paused: Int,
    val duplicateTargetCount: Int,
    val nearest: NearestAlertInfo?,
)

/**
 * Pure KMP alert rule-health evaluator (status breakdown, near-duplicate target detection,
 * and nearest active alert distance % matching Web Cycle 94 parity).
 */
object AlertHealthHelper {
    const val DUPLICATE_RATIO_THRESHOLD = 0.001 // 0.1%

    fun normalizeBareSymbol(raw: String): String {
        val trimmed = raw.trim().uppercase()
        val idx = trimmed.lastIndexOf(':')
        return if (idx >= 0 && idx < trimmed.lastIndex) trimmed.substring(idx + 1) else trimmed
    }

    fun computeDistancePct(targetPrice: Double, currentPrice: Double): Double? {
        if (!targetPrice.isFinite() || !currentPrice.isFinite() || targetPrice <= 0.0 || currentPrice <= 0.0) {
            return null
        }
        return ((targetPrice - currentPrice) / currentPrice) * 100.0
    }

    fun summarize(
        alerts: List<PriceAlertItem>,
        priceForSymbol: (String) -> Double?,
    ): AlertHealthSummary {
        var active = 0
        var triggered = 0
        var paused = 0
        val activeList = mutableListOf<PriceAlertItem>()
        var nearest: NearestAlertInfo? = null

        for (al in alerts) {
            when {
                al.triggered -> triggered++
                al.active -> {
                    active++
                    activeList += al
                    val refPx = priceForSymbol(al.symbol) ?: 0.0
                    val dist = computeDistancePct(al.targetPrice, refPx)
                    if (dist != null) {
                        if (nearest == null || abs(dist) < abs(nearest.distancePct)) {
                            nearest = NearestAlertInfo(
                                symbol = normalizeBareSymbol(al.symbol),
                                condition = al.condition.trim().uppercase(),
                                targetPrice = al.targetPrice,
                                distancePct = dist,
                            )
                        }
                    }
                }
                else -> paused++
            }
        }

        // Count active alerts that sit within 0.1% of an earlier active alert on same bare symbol & side
        var duplicateCount = 0
        val seenByKey = mutableMapOf<String, MutableList<Double>>()
        for (al in activeList) {
            if (!al.targetPrice.isFinite() || al.targetPrice <= 0.0) continue
            val key = "${normalizeBareSymbol(al.symbol)}|${al.condition.trim().uppercase()}"
            val prior = seenByKey.getOrPut(key) { mutableListOf() }
            val isDup = prior.any { prev ->
                val base = maxOf(prev, al.targetPrice)
                base > 0.0 && (abs(prev - al.targetPrice) / base) <= DUPLICATE_RATIO_THRESHOLD
            }
            if (isDup) duplicateCount++ else prior += al.targetPrice
        }

        return AlertHealthSummary(
            total = alerts.size,
            active = active,
            triggered = triggered,
            paused = paused,
            duplicateTargetCount = duplicateCount,
            nearest = nearest,
        )
    }

    fun formatDistancePct(distancePct: Double?): String {
        if (distancePct == null || !distancePct.isFinite()) return "—"
        val rounded = round(distancePct * 100.0) / 100.0
        val sign = if (rounded > 0.0) "+" else ""
        return "$sign$rounded%"
    }
}
