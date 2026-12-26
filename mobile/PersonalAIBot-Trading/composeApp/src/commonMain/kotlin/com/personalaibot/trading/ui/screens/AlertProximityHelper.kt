package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs

enum class AlertProximityTier {
    CROSSED,
    NEAR,
    NORMAL,
    FAR,
}

data class AlertProximity(
    val distancePct: Double,
    val absDistancePct: Double,
    val tier: AlertProximityTier,
    val isNear: Boolean,
)

/**
 * Pure KMP helper computing signed % distance from a live symbol-matched price to an
 * active alert target (`AlertAuditHelper.resolveMatchedPrice`), highlighting NEAR <=1%.
 * Zero new fields added to `Strings`.
 */
object AlertProximityHelper {
    const val NEAR_THRESHOLD_PCT: Double = 1.0
    const val NORMAL_MAX_PCT: Double = 5.0

    fun evaluate(
        alert: PriceAlertItem,
        livePrice: Double?,
        nearThresholdPct: Double = NEAR_THRESHOLD_PCT,
    ): AlertProximity? {
        if (!alert.active || alert.triggered) return null
        if (livePrice == null || !livePrice.isFinite() || livePrice <= 0.0) return null
        if (!alert.targetPrice.isFinite() || alert.targetPrice <= 0.0) return null

        val threshold = if (nearThresholdPct.isFinite() && nearThresholdPct > 0.0) {
            nearThresholdPct
        } else {
            NEAR_THRESHOLD_PCT
        }
        val signedPct = ((alert.targetPrice - livePrice) / livePrice) * 100.0
        val absPct = abs(signedPct)

        if (AlertAuditHelper.isCrossed(alert, livePrice)) {
            return AlertProximity(
                distancePct = signedPct,
                absDistancePct = absPct,
                tier = AlertProximityTier.CROSSED,
                isNear = false,
            )
        }

        val tier = when {
            absPct <= threshold -> AlertProximityTier.NEAR
            absPct <= NORMAL_MAX_PCT -> AlertProximityTier.NORMAL
            else -> AlertProximityTier.FAR
        }
        return AlertProximity(
            distancePct = signedPct,
            absDistancePct = absPct,
            tier = tier,
            isNear = tier == AlertProximityTier.NEAR,
        )
    }

    fun countNear(
        alerts: List<PriceAlertItem>,
        priceForSymbol: (String) -> Double?,
        nearThresholdPct: Double = NEAR_THRESHOLD_PCT,
    ): Int = alerts.count { evaluate(it, priceForSymbol(it.symbol), nearThresholdPct)?.isNear == true }

    fun badgeLabel(prox: AlertProximity, lang: AppLang): String {
        val sign = if (prox.distancePct >= 0.0) "+" else "-"
        val pctText = "$sign${OrderSpreadCostHelper.formatFixed(prox.absDistancePct, 2)}%"
        return when (prox.tier) {
            AlertProximityTier.CROSSED -> when (lang) {
                AppLang.TH -> "ถึงเป้า"
                AppLang.EN -> "HIT"
                AppLang.ZH -> "已触达"
                AppLang.VI -> "CHẠM"
                AppLang.ID -> "KENA"
            }
            AlertProximityTier.NEAR -> when (lang) {
                AppLang.TH -> "ใกล้ $pctText"
                AppLang.EN -> "NEAR $pctText"
                AppLang.ZH -> "接近 $pctText"
                AppLang.VI -> "GẦN $pctText"
                AppLang.ID -> "DEKAT $pctText"
            }
            AlertProximityTier.NORMAL, AlertProximityTier.FAR -> pctText
        }
    }
}
