package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

/**
 * Pure KMP batch-cleanup helper built on top of [AlertAuditHelper] to safely pause
 * only currently active, untriggered alerts that have already been crossed by live price.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AlertBatchAuditHelper {

    fun crossedIdsToPause(
        alerts: List<PriceAlertItem>,
        summary: AlertAuditSummary,
    ): List<String> {
        if (summary.crossedIds.isEmpty()) return emptyList()
        val seen = LinkedHashSet<String>()
        for (al in alerts) {
            if (al.active && !al.triggered && al.id in summary.crossedIds) {
                seen.add(al.id)
            }
        }
        return seen.toList()
    }

    fun pauseCrossed(
        alerts: List<PriceAlertItem>,
        summary: AlertAuditSummary,
    ): Pair<List<PriceAlertItem>, Int> {
        val targetIds = crossedIdsToPause(alerts, summary).toSet()
        if (targetIds.isEmpty()) return alerts to 0
        var paused = 0
        val updated = alerts.map { al ->
            if (al.id in targetIds && al.active && !al.triggered) {
                paused++
                al.copy(active = false)
            } else {
                al
            }
        }
        return updated to paused
    }

    fun pauseCrossedFromPrices(
        alerts: List<PriceAlertItem>,
        nowMs: Long,
        priceForSymbol: (String) -> Double?,
    ): Pair<List<PriceAlertItem>, Int> {
        val summary = AlertAuditHelper.audit(alerts, nowMs, priceForSymbol)
        return pauseCrossed(alerts, summary)
    }

    fun pauseCrossedLabel(count: Int, lang: AppLang): String {
        val safe = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "พัก ($safe)"
            AppLang.EN -> "Pause ($safe)"
            AppLang.ZH -> "暂停 ($safe)"
            AppLang.VI -> "Dừng ($safe)"
            AppLang.ID -> "Jeda ($safe)"
        }
    }
}
