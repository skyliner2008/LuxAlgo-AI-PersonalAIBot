package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class ChartBreakoutZone {
    AT_HIGH,
    AT_LOW,
    MID_RANGE,
}

data class ChartBreakoutProxEval(
    val zone: ChartBreakoutZone,
    val sessionHigh: Double,
    val sessionLow: Double,
    val distFromHighPct: Double,
    val distFromLowPct: Double,
    val isBreakout: Boolean,
    val barsUsed: Int,
)

/**
 * Pure KMP 24-bar session high/low breakout proximity detector for `ChartScreen`'s
 * horizontal `FLOW` strip (zero extra vertical chart height).
 * Reuses [ChartRangePositionHelper.evaluate] and [OrderSpreadCostHelper.formatFixed];
 * zero new fields added to `Strings`.
 */
object ChartBreakoutProxHelper {
    const val SESSION_LOOKBACK_BARS: Int = 24
    const val PROX_THRESHOLD_PCT: Double = 0.35

    fun evaluate(
        bars: List<MarketBar>,
        currentPrice: Double = 0.0,
        proxThresholdPct: Double = PROX_THRESHOLD_PCT,
    ): ChartBreakoutProxEval? {
        val range = ChartRangePositionHelper.evaluate(
            bars = bars,
            currentPrice = currentPrice,
            lookbackBars = SESSION_LOOKBACK_BARS,
        ) ?: return null

        val threshold = if (proxThresholdPct.isFinite() && proxThresholdPct > 0.0) {
            proxThresholdPct
        } else {
            PROX_THRESHOLD_PCT
        }

        val zone = when {
            range.distFromHighPct >= -threshold -> ChartBreakoutZone.AT_HIGH
            range.distFromLowPct <= threshold -> ChartBreakoutZone.AT_LOW
            else -> ChartBreakoutZone.MID_RANGE
        }
        val isBreakout =
            (zone == ChartBreakoutZone.AT_HIGH && range.distFromHighPct > 0.0) ||
                (zone == ChartBreakoutZone.AT_LOW && range.distFromLowPct < 0.0)

        return ChartBreakoutProxEval(
            zone = zone,
            sessionHigh = range.swingHigh,
            sessionLow = range.swingLow,
            distFromHighPct = range.distFromHighPct,
            distFromLowPct = range.distFromLowPct,
            isBreakout = isBreakout,
            barsUsed = range.barsUsed,
        )
    }

    fun pillText(eval: ChartBreakoutProxEval, lang: AppLang): String = when (eval.zone) {
        ChartBreakoutZone.AT_HIGH -> {
            val pct = "${OrderSpreadCostHelper.formatFixed(abs(eval.distFromHighPct), 2)}%"
            when (lang) {
                AppLang.TH -> if (eval.isBreakout) "▲ ทะลุไฮ $pct" else "▲ ใกล้ไฮ $pct"
                AppLang.EN -> if (eval.isBreakout) "▲ BRK H $pct" else "▲ AT H $pct"
                AppLang.ZH -> if (eval.isBreakout) "▲ 破高 $pct" else "▲ 近高 $pct"
                AppLang.VI -> if (eval.isBreakout) "▲ VƯỢT ĐỈNH $pct" else "▲ SÁT ĐỈNH $pct"
                AppLang.ID -> if (eval.isBreakout) "▲ TEMBUS H $pct" else "▲ DEKAT H $pct"
            }
        }
        ChartBreakoutZone.AT_LOW -> {
            val pct = "${OrderSpreadCostHelper.formatFixed(abs(eval.distFromLowPct), 2)}%"
            when (lang) {
                AppLang.TH -> if (eval.isBreakout) "▼ หลุดโลว์ $pct" else "▼ ใกล้โลว์ $pct"
                AppLang.EN -> if (eval.isBreakout) "▼ BRK L $pct" else "▼ AT L $pct"
                AppLang.ZH -> if (eval.isBreakout) "▼ 破低 $pct" else "▼ 近低 $pct"
                AppLang.VI -> if (eval.isBreakout) "▼ THỦNG ĐÁY $pct" else "▼ SÁT ĐÁY $pct"
                AppLang.ID -> if (eval.isBreakout) "▼ JEBOL L $pct" else "▼ DEKAT L $pct"
            }
        }
        ChartBreakoutZone.MID_RANGE -> {
            val dH = "${OrderSpreadCostHelper.formatFixed(abs(eval.distFromHighPct), 1)}%"
            val dL = "${OrderSpreadCostHelper.formatFixed(abs(eval.distFromLowPct), 1)}%"
            when (lang) {
                AppLang.TH -> "24H กรอบ -$dH/+$dL"
                AppLang.EN -> "24B MID -$dH/+$dL"
                AppLang.ZH -> "24根中轴 -$dH/+$dL"
                AppLang.VI -> "24N GIỮA -$dH/+$dL"
                AppLang.ID -> "24B TGH -$dH/+$dL"
            }
        }
    }
}
