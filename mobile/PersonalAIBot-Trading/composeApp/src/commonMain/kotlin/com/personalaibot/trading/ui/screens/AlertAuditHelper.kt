package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState

enum class AlertAuditFlag {
    CROSSED,
    STALE_TRIGGERED,
}

data class AlertAuditSummary(
    val crossedIds: Set<String>,
    val staleTriggeredIds: Set<String>,
    val crossedCount: Int,
    val staleTriggeredCount: Int,
) {
    val hasIssues: Boolean
        get() = crossedCount > 0 || staleTriggeredCount > 0
}

/**
 * Pure KMP alert hygiene auditor flagging:
 *  - Active, untriggered alerts already crossed by live symbol-matched price.
 *  - Triggered alerts older than [STALE_TRIGGERED_MS] (default 24h), extracting timestamps
 *    from `createdAt` or legacy `al-<epochMs>-<seq>` IDs without touching `Strings`.
 */
object AlertAuditHelper {
    const val STALE_TRIGGERED_MS: Long = 24L * 60L * 60L * 1000L
    private const val MIN_EPOCH_MS: Long = 1_000_000_000_000L
    private const val MIN_EPOCH_SEC: Long = 1_000_000_000L

    fun extractTimestampMs(alert: PriceAlertItem): Long? {
        val rawCreated = alert.createdAt.trim()
        if (rawCreated.isNotEmpty() && rawCreated.all { it.isDigit() }) {
            val numeric = rawCreated.toLongOrNull()
            if (numeric != null) {
                if (numeric >= MIN_EPOCH_MS) return numeric
                if (numeric >= MIN_EPOCH_SEC) return numeric * 1000L
            }
        }
        val id = alert.id.trim()
        if (id.startsWith("al-")) {
            val parts = id.split('-')
            if (parts.size >= 2) {
                val parsed = parts[1].toLongOrNull()
                if (parsed != null && parsed >= MIN_EPOCH_MS) return parsed
            }
        }
        return null
    }

    /**
     * Symbol-strict price lookup matching only watchlist rows or activeSymbol/activeDisplaySymbol.
     * Unlike `AlertSearchHelper.resolveReferencePrice`, returns null instead of leaking an unrelated
     * active symbol's price when no exact/bare-ticker match exists.
     */
    fun resolveMatchedPrice(symbol: String, state: TradingUiState): Double? {
        val trimmed = symbol.trim()
        if (trimmed.isEmpty()) return null
        val match = state.watchlist.firstOrNull {
            ChartCleanupHelper.symbolsMatch(it.symbol, trimmed) && it.price.isFinite() && it.price > 0.0
        }
        if (match != null) return match.price
        val activeMatches = ChartCleanupHelper.symbolsMatch(state.activeSymbol, trimmed) ||
            ChartCleanupHelper.symbolsMatch(state.activeDisplaySymbol, trimmed)
        if (activeMatches && state.activePrice.isFinite() && state.activePrice > 0.0) {
            return state.activePrice
        }
        return null
    }

    fun isCrossed(alert: PriceAlertItem, livePrice: Double?): Boolean {
        if (!alert.active || alert.triggered) return false
        if (livePrice == null || !livePrice.isFinite() || livePrice <= 0.0) return false
        if (!alert.targetPrice.isFinite() || alert.targetPrice <= 0.0) return false
        return when (alert.condition.trim().uppercase()) {
            "ABOVE" -> livePrice >= alert.targetPrice
            "BELOW" -> livePrice <= alert.targetPrice
            else -> false
        }
    }

    fun isStaleTriggered(
        alert: PriceAlertItem,
        nowMs: Long,
        staleThresholdMs: Long = STALE_TRIGGERED_MS,
    ): Boolean {
        if (!alert.triggered || nowMs <= 0L || staleThresholdMs <= 0L) return false
        val createdMs = extractTimestampMs(alert) ?: return false
        if (createdMs > nowMs) return false
        return (nowMs - createdMs) > staleThresholdMs
    }

    fun audit(
        alerts: List<PriceAlertItem>,
        nowMs: Long,
        priceForSymbol: (String) -> Double?,
        staleThresholdMs: Long = STALE_TRIGGERED_MS,
    ): AlertAuditSummary {
        val crossed = LinkedHashSet<String>()
        val stale = LinkedHashSet<String>()
        for (al in alerts) {
            if (isCrossed(al, priceForSymbol(al.symbol))) {
                crossed.add(al.id)
            } else if (isStaleTriggered(al, nowMs, staleThresholdMs)) {
                stale.add(al.id)
            }
        }
        return AlertAuditSummary(
            crossedIds = crossed,
            staleTriggeredIds = stale,
            crossedCount = crossed.size,
            staleTriggeredCount = stale.size,
        )
    }

    fun flagFor(alertId: String, summary: AlertAuditSummary): AlertAuditFlag? = when {
        alertId in summary.crossedIds -> AlertAuditFlag.CROSSED
        alertId in summary.staleTriggeredIds -> AlertAuditFlag.STALE_TRIGGERED
        else -> null
    }

    fun crossedBadgeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ข้ามเป้าแล้ว"
        AppLang.EN -> "CROSSED"
        AppLang.ZH -> "已穿越"
        AppLang.VI -> "ĐÃ VƯỢT"
        AppLang.ID -> "TERLEWAT"
    }

    fun staleBadgeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ค้าง >24ชม."
        AppLang.EN -> "STALE >24H"
        AppLang.ZH -> "过期 >24H"
        AppLang.VI -> "CŨ >24H"
        AppLang.ID -> "LAMA >24J"
    }

    fun bannerText(summary: AlertAuditSummary, lang: AppLang): String {
        val parts = mutableListOf<String>()
        if (summary.crossedCount > 0) {
            parts += when (lang) {
                AppLang.TH -> "ข้ามเป้า ${summary.crossedCount}"
                AppLang.EN -> "${summary.crossedCount} crossed"
                AppLang.ZH -> "已穿越 ${summary.crossedCount}"
                AppLang.VI -> "Đã vượt ${summary.crossedCount}"
                AppLang.ID -> "${summary.crossedCount} terlewat"
            }
        }
        if (summary.staleTriggeredCount > 0) {
            parts += when (lang) {
                AppLang.TH -> "ค้าง >24ชม. ${summary.staleTriggeredCount}"
                AppLang.EN -> "${summary.staleTriggeredCount} stale >24h"
                AppLang.ZH -> "过期>24H ${summary.staleTriggeredCount}"
                AppLang.VI -> "Cũ >24h ${summary.staleTriggeredCount}"
                AppLang.ID -> "${summary.staleTriggeredCount} lama >24j"
            }
        }
        return parts.joinToString(" · ")
    }

    fun clearStaleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ล้าง"
        AppLang.EN -> "Clear"
        AppLang.ZH -> "清理"
        AppLang.VI -> "Xóa"
        AppLang.ID -> "Hapus"
    }
}
