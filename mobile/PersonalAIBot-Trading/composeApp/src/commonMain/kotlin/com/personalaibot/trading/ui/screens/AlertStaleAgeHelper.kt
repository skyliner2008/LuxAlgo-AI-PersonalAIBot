package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

enum class AlertStaleReason {
    AGED,
    FAR,
    BOTH,
}

data class AlertStaleAgeSummary(
    val agedCount: Int,
    val farCount: Int,
    val flaggedIds: Set<String>,
    val oldestAgeDays: Int,
    val reasonsById: Map<String, AlertStaleReason>,
) {
    val totalFlagged: Int get() = flaggedIds.size
    val hasCleanupHints: Boolean get() = flaggedIds.isNotEmpty()
}

/**
 * Pure KMP hygiene helper flagging active, untriggered alerts older than `7d`
 * or `>10%` away from live price.
 * Reuses [AlertAuditHelper.extractTimestampMs] and [AlertProximityHelper.evaluate];
 * zero new fields added to `Strings`.
 */
object AlertStaleAgeHelper {
    const val DAY_MS: Long = 24L * 60L * 60L * 1000L
    const val STALE_AGE_MS: Long = 7L * DAY_MS
    const val FAR_DRIFT_PCT: Double = 10.0

    fun summarize(
        alerts: List<PriceAlertItem>,
        nowMs: Long,
        priceForSymbol: (String) -> Double?,
        staleAgeMs: Long = STALE_AGE_MS,
        farDriftPct: Double = FAR_DRIFT_PCT,
    ): AlertStaleAgeSummary {
        var agedCount = 0
        var farCount = 0
        var oldestAgeDays = 0
        val flagged = LinkedHashSet<String>()
        val reasons = LinkedHashMap<String, AlertStaleReason>()

        for (al in alerts) {
            if (!al.active || al.triggered) continue

            val createdMs = AlertAuditHelper.extractTimestampMs(al)
            val isAged = if (createdMs != null && nowMs > 0L && createdMs <= nowMs) {
                val ageMs = nowMs - createdMs
                val days = (ageMs / DAY_MS).toInt()
                if (days > oldestAgeDays) oldestAgeDays = days
                staleAgeMs > 0L && ageMs > staleAgeMs
            } else {
                false
            }

            val prox = AlertProximityHelper.evaluate(al, priceForSymbol(al.symbol))
            val isFar = prox != null && prox.absDistancePct > farDriftPct

            if (isAged) agedCount += 1
            if (isFar) farCount += 1
            if (isAged || isFar) {
                flagged.add(al.id)
                reasons[al.id] = when {
                    isAged && isFar -> AlertStaleReason.BOTH
                    isAged -> AlertStaleReason.AGED
                    else -> AlertStaleReason.FAR
                }
            }
        }

        return AlertStaleAgeSummary(
            agedCount = agedCount,
            farCount = farCount,
            flaggedIds = flagged,
            oldestAgeDays = oldestAgeDays,
            reasonsById = reasons,
        )
    }

    fun cleanupBadgeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ควรทบทวน"
        AppLang.EN -> "REVIEW"
        AppLang.ZH -> "待清理"
        AppLang.VI -> "RÀ SOÁT"
        AppLang.ID -> "TINJAU"
    }

    fun bannerText(summary: AlertStaleAgeSummary, lang: AppLang): String {
        val parts = mutableListOf<String>()
        if (summary.agedCount > 0) {
            parts.add(
                when (lang) {
                    AppLang.TH -> "เก่า>7วัน:${summary.agedCount} (${summary.oldestAgeDays}ว)"
                    AppLang.EN -> ">7D:${summary.agedCount} (${summary.oldestAgeDays}d)"
                    AppLang.ZH -> ">7天:${summary.agedCount} (${summary.oldestAgeDays}天)"
                    AppLang.VI -> ">7N:${summary.agedCount} (${summary.oldestAgeDays}n)"
                    AppLang.ID -> ">7H:${summary.agedCount} (${summary.oldestAgeDays}h)"
                },
            )
        }
        if (summary.farCount > 0) {
            parts.add(
                when (lang) {
                    AppLang.TH -> "ห่าง>10%:${summary.farCount}"
                    AppLang.EN -> ">10%:${summary.farCount}"
                    AppLang.ZH -> "偏离>10%:${summary.farCount}"
                    AppLang.VI -> "XA>10%:${summary.farCount}"
                    AppLang.ID -> "JAUH>10%:${summary.farCount}"
                },
            )
        }
        return parts.joinToString(" · ")
    }
}
