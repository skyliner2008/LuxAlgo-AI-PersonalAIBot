package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs

enum class AlertSideBias {
    EMPTY,
    BALANCED,
    UPSIDE_HEAVY,
    DOWNSIDE_HEAVY,
}

data class AlertSideBalanceSummary(
    val aboveCount: Int,
    val belowCount: Int,
    val otherCount: Int,
    val totalActive: Int,
    val aboveSharePct: Double,
    val belowSharePct: Double,
    val bias: AlertSideBias,
    val isOneSided: Boolean,
)

/**
 * Pure KMP helper summarizing directional `ABOVE` vs `BELOW` balance across active,
 * untriggered alerts (flags one-sided blind spots when `>=2` active alerts skew `>=70%`).
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AlertSideBalanceHelper {
    const val HEAVY_SHARE_PCT: Double = 70.0
    const val MIN_BIAS_SAMPLE: Int = 2

    fun summarize(alerts: List<PriceAlertItem>): AlertSideBalanceSummary {
        var above = 0
        var below = 0
        var other = 0
        for (al in alerts) {
            if (!al.active || al.triggered) continue
            when (al.condition.trim().uppercase()) {
                "ABOVE" -> above += 1
                "BELOW" -> below += 1
                else -> other += 1
            }
        }
        val total = above + below
        if (total == 0) {
            return AlertSideBalanceSummary(
                aboveCount = 0,
                belowCount = 0,
                otherCount = other,
                totalActive = 0,
                aboveSharePct = 0.0,
                belowSharePct = 0.0,
                bias = AlertSideBias.EMPTY,
                isOneSided = false,
            )
        }
        val abovePct = (above.toDouble() / total.toDouble()) * 100.0
        val belowPct = (below.toDouble() / total.toDouble()) * 100.0
        val isOneSided = total >= MIN_BIAS_SAMPLE && (above == 0 || below == 0)
        val bias = when {
            total < MIN_BIAS_SAMPLE -> AlertSideBias.BALANCED
            abovePct >= HEAVY_SHARE_PCT -> AlertSideBias.UPSIDE_HEAVY
            belowPct >= HEAVY_SHARE_PCT -> AlertSideBias.DOWNSIDE_HEAVY
            abs(abovePct - 50.0) < 20.0 -> AlertSideBias.BALANCED
            else -> AlertSideBias.BALANCED
        }
        return AlertSideBalanceSummary(
            aboveCount = above,
            belowCount = below,
            otherCount = other,
            totalActive = total,
            aboveSharePct = abovePct,
            belowSharePct = belowPct,
            bias = bias,
            isOneSided = isOneSided,
        )
    }

    fun ratioText(summary: AlertSideBalanceSummary): String =
        "▲${summary.aboveCount} / ▼${summary.belowCount}"

    fun biasBadgeLabel(bias: AlertSideBias, lang: AppLang): String = when (bias) {
        AlertSideBias.UPSIDE_HEAVY -> when (lang) {
            AppLang.TH -> "เอียงขึ้น"
            AppLang.EN -> "UPSIDE"
            AppLang.ZH -> "偏向上方"
            AppLang.VI -> "THIÊN LÊN"
            AppLang.ID -> "ATAS"
        }
        AlertSideBias.DOWNSIDE_HEAVY -> when (lang) {
            AppLang.TH -> "เอียงลง"
            AppLang.EN -> "DOWNSIDE"
            AppLang.ZH -> "偏向下方"
            AppLang.VI -> "THIÊN XUỐNG"
            AppLang.ID -> "BAWAH"
        }
        AlertSideBias.BALANCED -> when (lang) {
            AppLang.TH -> "สมดุล"
            AppLang.EN -> "BALANCED"
            AppLang.ZH -> "均衡"
            AppLang.VI -> "CÂN BẰNG"
            AppLang.ID -> "SEIMBANG"
        }
        AlertSideBias.EMPTY -> "—"
    }

    fun oneSidedHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ด้านเดียว"
        AppLang.EN -> "1-SIDE"
        AppLang.ZH -> "单边"
        AppLang.VI -> "1 CHIỀU"
        AppLang.ID -> "1 SISI"
    }
}
