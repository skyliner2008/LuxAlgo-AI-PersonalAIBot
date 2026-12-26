package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class ChartSqueezeState {
    SQUEEZE,
    NORMAL,
    EXPANSION,
}

data class ChartSqueezeEval(
    val state: ChartSqueezeState,
    val ratio: Double,
    val shortAvgRange: Double,
    val atr20: Double,
)

/**
 * Pure KMP short-window range vs 20-bar ATR compression/expansion detector for
 * `ChartScreen`'s horizontal `FLOW` strip (zero extra vertical chart height).
 * Reuses `IndicatorMath.atr` and `OrderSpreadCostHelper.formatFixed`;
 * zero new fields added to `Strings`.
 */
object ChartSqueezeHelper {
    const val ATR_PERIOD = 20
    const val SHORT_WINDOW = 5
    const val MIN_BARS = ATR_PERIOD + 1
    const val SQUEEZE_MAX_RATIO = 0.6
    const val EXPANSION_MIN_RATIO = 1.6

    fun evaluate(bars: List<MarketBar>): ChartSqueezeEval? {
        val validBars = bars.filter {
            it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                it.high >= it.low && it.close > 0.0
        }
        if (validBars.size < MIN_BARS) return null

        val atr20 = IndicatorMath.atr(validBars, ATR_PERIOD).lastOrNull()
            ?.takeIf { it.isFinite() && it > 0.0 }
            ?: run {
                val trs = mutableListOf<Double>()
                for (i in 1 until validBars.size) {
                    val h = validBars[i].high
                    val l = validBars[i].low
                    val pc = validBars[i - 1].close
                    trs += maxOf(h - l, abs(h - pc), abs(l - pc))
                }
                if (trs.size < ATR_PERIOD) return null
                trs.takeLast(ATR_PERIOD).average()
            }

        if (!atr20.isFinite() || atr20 <= 1e-12) return null

        val shortAvgRange = validBars.takeLast(SHORT_WINDOW).map { it.high - it.low }.average()
        if (!shortAvgRange.isFinite() || shortAvgRange < 0.0) return null

        val ratio = shortAvgRange / atr20
        val state = when {
            ratio < SQUEEZE_MAX_RATIO -> ChartSqueezeState.SQUEEZE
            ratio > EXPANSION_MIN_RATIO -> ChartSqueezeState.EXPANSION
            else -> ChartSqueezeState.NORMAL
        }

        return ChartSqueezeEval(
            state = state,
            ratio = ratio,
            shortAvgRange = shortAvgRange,
            atr20 = atr20,
        )
    }

    fun pillText(eval: ChartSqueezeEval, lang: AppLang): String {
        val r = "${OrderSpreadCostHelper.formatFixed(eval.ratio, 2)}x"
        return when (eval.state) {
            ChartSqueezeState.SQUEEZE -> when (lang) {
                AppLang.TH -> "บีบตัว $r"
                AppLang.EN -> "SQZ $r"
                AppLang.ZH -> "挤压 $r"
                AppLang.VI -> "NÉN $r"
                AppLang.ID -> "MAMPAT $r"
            }
            ChartSqueezeState.EXPANSION -> when (lang) {
                AppLang.TH -> "ขยายแรง $r"
                AppLang.EN -> "EXP $r"
                AppLang.ZH -> "扩张 $r"
                AppLang.VI -> "BUNG $r"
                AppLang.ID -> "LEBAR $r"
            }
            ChartSqueezeState.NORMAL -> when (lang) {
                AppLang.TH -> "กรอบ $r"
                AppLang.EN -> "RNG $r"
                AppLang.ZH -> "常态 $r"
                AppLang.VI -> "VÙNG $r"
                AppLang.ID -> "RNTG $r"
            }
        }
    }
}
