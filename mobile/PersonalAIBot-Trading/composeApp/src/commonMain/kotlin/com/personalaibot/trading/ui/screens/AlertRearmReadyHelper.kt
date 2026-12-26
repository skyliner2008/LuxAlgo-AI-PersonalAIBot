package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs

enum class AlertRearmStatus {
    READY,
    CLOSE,
    WILL_REFIRE,
    UNKNOWN,
}

data class AlertRearmEval(
    val alertId: String,
    val status: AlertRearmStatus,
    val clearancePct: Double?,
)

data class AlertRearmSummary(
    val triggeredCount: Int,
    val readyCount: Int,
    val closeCount: Int,
    val willRefireCount: Int,
    val unknownCount: Int,
    val readyIds: List<String>,
    val evalsById: Map<String, AlertRearmEval>,
)

/**
 * Pure KMP triggered-alert hygiene helper checking whether a triggered alert's live
 * symbol-matched price has pulled back safely past target price (preventing instant
 * re-fire on re-arm). Reuses `OrderSpreadCostHelper.formatFixed` with zero new `Strings` fields.
 */
object AlertRearmReadyHelper {
    const val DEFAULT_CLEARANCE_PCT: Double = 0.1

    fun evaluate(
        alert: PriceAlertItem,
        livePrice: Double?,
        minClearancePct: Double = DEFAULT_CLEARANCE_PCT,
    ): AlertRearmEval? {
        if (!alert.triggered) return null
        if (livePrice == null || !livePrice.isFinite() || livePrice <= 0.0) {
            return AlertRearmEval(alert.id, AlertRearmStatus.UNKNOWN, null)
        }
        if (!alert.targetPrice.isFinite() || alert.targetPrice <= 0.0) {
            return AlertRearmEval(alert.id, AlertRearmStatus.UNKNOWN, null)
        }
        val buffer = if (minClearancePct.isFinite() && minClearancePct > 0.0) {
            minClearancePct
        } else {
            DEFAULT_CLEARANCE_PCT
        }
        val clearancePct = when (alert.condition.trim().uppercase()) {
            "ABOVE" -> ((alert.targetPrice - livePrice) / alert.targetPrice) * 100.0
            "BELOW" -> ((livePrice - alert.targetPrice) / alert.targetPrice) * 100.0
            else -> return AlertRearmEval(alert.id, AlertRearmStatus.UNKNOWN, null)
        }
        val status = when {
            clearancePct <= 0.0 -> AlertRearmStatus.WILL_REFIRE
            clearancePct < buffer -> AlertRearmStatus.CLOSE
            else -> AlertRearmStatus.READY
        }
        return AlertRearmEval(alert.id, status, clearancePct)
    }

    fun summarize(
        alerts: List<PriceAlertItem>,
        priceForSymbol: (String) -> Double?,
        minClearancePct: Double = DEFAULT_CLEARANCE_PCT,
    ): AlertRearmSummary {
        var triggeredCount = 0
        var readyCount = 0
        var closeCount = 0
        var willRefireCount = 0
        var unknownCount = 0
        val readyIds = mutableListOf<String>()
        val evalsById = LinkedHashMap<String, AlertRearmEval>()

        for (al in alerts) {
            val eval = evaluate(al, priceForSymbol(al.symbol), minClearancePct) ?: continue
            triggeredCount++
            evalsById[al.id] = eval
            when (eval.status) {
                AlertRearmStatus.READY -> {
                    readyCount++
                    readyIds += al.id
                }
                AlertRearmStatus.CLOSE -> closeCount++
                AlertRearmStatus.WILL_REFIRE -> willRefireCount++
                AlertRearmStatus.UNKNOWN -> unknownCount++
            }
        }
        return AlertRearmSummary(
            triggeredCount = triggeredCount,
            readyCount = readyCount,
            closeCount = closeCount,
            willRefireCount = willRefireCount,
            unknownCount = unknownCount,
            readyIds = readyIds,
            evalsById = evalsById,
        )
    }

    fun rowPillLabel(eval: AlertRearmEval, lang: AppLang): String? {
        if (eval.status == AlertRearmStatus.UNKNOWN || eval.clearancePct == null) return null
        val absPct = abs(eval.clearancePct)
        val decimals = if (absPct < 0.1) 2 else 1
        val sign = when {
            eval.clearancePct > 0.0 -> "+"
            eval.clearancePct < 0.0 -> "-"
            else -> ""
        }
        val pctText = "$sign${OrderSpreadCostHelper.formatFixed(absPct, decimals)}%"
        return when (eval.status) {
            AlertRearmStatus.READY -> when (lang) {
                AppLang.TH -> "พร้อม $pctText"
                AppLang.EN -> "READY $pctText"
                AppLang.ZH -> "可重设 $pctText"
                AppLang.VI -> "SẴN $pctText"
                AppLang.ID -> "SIAP $pctText"
            }
            AlertRearmStatus.CLOSE -> when (lang) {
                AppLang.TH -> "ชิด $pctText"
                AppLang.EN -> "CLOSE $pctText"
                AppLang.ZH -> "贴近 $pctText"
                AppLang.VI -> "SÁT $pctText"
                AppLang.ID -> "DEKAT $pctText"
            }
            AlertRearmStatus.WILL_REFIRE -> when (lang) {
                AppLang.TH -> "เตือนซ้ำ $pctText"
                AppLang.EN -> "RE-FIRE $pctText"
                AppLang.ZH -> "会重触 $pctText"
                AppLang.VI -> "BÁO LẠI $pctText"
                AppLang.ID -> "PICU LAGI $pctText"
            }
            AlertRearmStatus.UNKNOWN -> null
        }
    }

    fun bannerText(summary: AlertRearmSummary, lang: AppLang): String {
        val parts = mutableListOf<String>()
        if (summary.readyCount > 0) {
            parts += when (lang) {
                AppLang.TH -> "พร้อมเปิด ${summary.readyCount}"
                AppLang.EN -> "${summary.readyCount} ready"
                AppLang.ZH -> "可重设 ${summary.readyCount}"
                AppLang.VI -> "Sẵn ${summary.readyCount}"
                AppLang.ID -> "${summary.readyCount} siap"
            }
        }
        if (summary.closeCount > 0) {
            parts += when (lang) {
                AppLang.TH -> "ชิดเป้า ${summary.closeCount}"
                AppLang.EN -> "${summary.closeCount} close"
                AppLang.ZH -> "贴近 ${summary.closeCount}"
                AppLang.VI -> "Sát ${summary.closeCount}"
                AppLang.ID -> "${summary.closeCount} dekat"
            }
        }
        if (summary.willRefireCount > 0) {
            parts += when (lang) {
                AppLang.TH -> "เสี่ยงเตือนซ้ำ ${summary.willRefireCount}"
                AppLang.EN -> "${summary.willRefireCount} re-fire"
                AppLang.ZH -> "会重触 ${summary.willRefireCount}"
                AppLang.VI -> "Báo lại ${summary.willRefireCount}"
                AppLang.ID -> "${summary.willRefireCount} picu lagi"
            }
        }
        if (summary.unknownCount > 0 && parts.isEmpty()) {
            parts += when (lang) {
                AppLang.TH -> "รอราคา ${summary.unknownCount}"
                AppLang.EN -> "${summary.unknownCount} no px"
                AppLang.ZH -> "待报价 ${summary.unknownCount}"
                AppLang.VI -> "Chờ giá ${summary.unknownCount}"
                AppLang.ID -> "${summary.unknownCount} tnp hrg"
            }
        }
        return parts.joinToString(" · ")
    }

    fun rearmReadyLabel(count: Int, lang: AppLang): String {
        val safe = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "เปิดพร้อม ($safe)"
            AppLang.EN -> "Re-arm ($safe)"
            AppLang.ZH -> "重设 ($safe)"
            AppLang.VI -> "Bật lại ($safe)"
            AppLang.ID -> "Aktifkan ($safe)"
        }
    }
}
