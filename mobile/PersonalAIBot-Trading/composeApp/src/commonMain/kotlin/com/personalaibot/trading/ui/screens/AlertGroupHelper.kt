package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

data class AlertSymbolGroup(
    val bareSymbol: String,
    val totalCount: Int,
    val activeCount: Int,
    val triggeredCount: Int,
    val pausedCount: Int,
)

/**
 * Pure KMP helper grouping price alerts by normalized bare ticker (stripping `EXCHANGE:` prefixes)
 * with active/triggered/paused counts for compact tap-to-filter chip bars.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AlertGroupHelper {

    fun normalizeBare(raw: String): String {
        val upper = raw.trim().uppercase()
        val idx = upper.lastIndexOf(':')
        return if (idx in 0 until upper.length - 1) upper.substring(idx + 1) else upper
    }

    fun groupBySymbol(alerts: List<PriceAlertItem>): List<AlertSymbolGroup> {
        if (alerts.isEmpty()) return emptyList()
        data class Acc(var total: Int = 0, var active: Int = 0, var triggered: Int = 0, var paused: Int = 0)

        val map = LinkedHashMap<String, Acc>()
        for (al in alerts) {
            val bare = normalizeBare(al.symbol).ifEmpty { "UNKNOWN" }
            val acc = map.getOrPut(bare) { Acc() }
            acc.total++
            when {
                al.triggered -> acc.triggered++
                al.active -> acc.active++
                else -> acc.paused++
            }
        }
        return map.entries
            .map { (sym, acc) ->
                AlertSymbolGroup(
                    bareSymbol = sym,
                    totalCount = acc.total,
                    activeCount = acc.active,
                    triggeredCount = acc.triggered,
                    pausedCount = acc.paused,
                )
            }
            .sortedWith(
                compareByDescending<AlertSymbolGroup> { it.activeCount }
                    .thenByDescending { it.totalCount }
                    .thenBy { it.bareSymbol },
            )
    }

    fun filterBySymbol(
        alerts: List<PriceAlertItem>,
        selectedBareSymbol: String?,
    ): List<PriceAlertItem> {
        val target = selectedBareSymbol?.let(::normalizeBare)?.takeIf { it.isNotEmpty() } ?: return alerts
        return alerts.filter { normalizeBare(it.symbol) == target }
    }

    fun chipLabel(group: AlertSymbolGroup): String = buildString {
        append(group.bareSymbol.take(10))
        append(' ')
        append(group.activeCount)
        if (group.triggeredCount > 0) {
            append("·")
            append(group.triggeredCount)
            append('!')
        }
    }

    fun allChipLabel(total: Int, lang: AppLang): String {
        val safe = total.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "ทั้งหมด ($safe)"
            AppLang.EN -> "All ($safe)"
            AppLang.ZH -> "全部 ($safe)"
            AppLang.VI -> "Tất cả ($safe)"
            AppLang.ID -> "Semua ($safe)"
        }
    }
}
