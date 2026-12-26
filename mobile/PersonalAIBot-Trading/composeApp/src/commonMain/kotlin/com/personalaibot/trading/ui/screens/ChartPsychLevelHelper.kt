package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.round

data class ChartPsychLevelEval(
    val price: Double,
    val step: Double,
    val decimals: Int,
    val nearestLevel: Double,
    val supportLevel: Double,
    val resistanceLevel: Double,
    val distToNearestPct: Double,
    val distToSupportPct: Double,
    val distToResistancePct: Double,
    val isNearMagnet: Boolean,
)

/**
 * Pure KMP asset-scale-aware psychological round-number magnet locator for `ChartScreen`'s
 * horizontal `FLOW` strip (zero extra vertical chart height).
 * Reuses `OrderSpreadCostHelper.formatFixed`; zero new fields added to `Strings`.
 */
object ChartPsychLevelHelper {
    const val DEFAULT_MAGNET_PCT: Double = 0.2

    fun resolveStep(price: Double): Pair<Double, Int> = when {
        price >= 50_000.0 -> 1_000.0 to 0
        price >= 10_000.0 -> 500.0 to 0
        price >= 1_000.0 -> 50.0 to 0
        price >= 100.0 -> 10.0 to 0
        price >= 10.0 -> 1.0 to 0
        price >= 2.0 -> 0.5 to 1
        price >= 0.05 -> 0.01 to 2
        else -> 0.001 to 3
    }

    fun evaluate(
        price: Double,
        magnetThresholdPct: Double = DEFAULT_MAGNET_PCT,
    ): ChartPsychLevelEval? {
        if (!price.isFinite() || price <= 0.0) return null
        val threshold = if (magnetThresholdPct.isFinite() && magnetThresholdPct > 0.0) {
            magnetThresholdPct
        } else {
            DEFAULT_MAGNET_PCT
        }
        val (step, decimals) = resolveStep(price)
        val eps = step * 1e-6
        val nearest = round(price / step) * step
        val support = floor((price - eps) / step) * step
        val resistance = ceil((price + eps) / step) * step

        val distNearest = ((nearest - price) / price) * 100.0
        val distSupport = ((support - price) / price) * 100.0
        val distResistance = ((resistance - price) / price) * 100.0

        return ChartPsychLevelEval(
            price = price,
            step = step,
            decimals = decimals,
            nearestLevel = nearest,
            supportLevel = support,
            resistanceLevel = resistance,
            distToNearestPct = distNearest,
            distToSupportPct = distSupport,
            distToResistancePct = distResistance,
            isNearMagnet = abs(distNearest) <= threshold,
        )
    }

    fun formatLevel(level: Double, decimals: Int): String =
        OrderSpreadCostHelper.formatFixed(level, decimals)

    fun pillText(eval: ChartPsychLevelEval, lang: AppLang): String {
        val prefix = when (lang) {
            AppLang.TH -> "จิต"
            AppLang.EN -> "RN"
            AppLang.ZH -> "整"
            AppLang.VI -> "TN"
            AppLang.ID -> "BLT"
        }
        val levelStr = formatLevel(eval.nearestLevel, eval.decimals)
        val absPct = abs(eval.distToNearestPct)
        val sign = when {
            eval.distToNearestPct > 1e-4 -> "+"
            eval.distToNearestPct < -1e-4 -> "-"
            else -> ""
        }
        val pctStr = "$sign${OrderSpreadCostHelper.formatFixed(absPct, 1)}%"
        return if (eval.isNearMagnet) "◆ $prefix $levelStr ($pctStr)" else "$prefix $levelStr ($pctStr)"
    }
}
