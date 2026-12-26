package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class ChartEmaStretchState {
    EXTENDED_HIGH,
    EXTENDED_LOW,
    BALANCED,
}

data class ChartEmaStretchEval(
    val state: ChartEmaStretchState,
    val price: Double,
    val ema20: Double,
    val ema50: Double,
    val stretch20Pct: Double,
    val stretch50Pct: Double,
)

/**
 * Pure KMP mean-reversion stretch pill comparing active price (or last close)
 * against EMA(20) and EMA(50) inside `ChartScreen`'s horizontal `FLOW` strip
 * (zero extra vertical chart height). Reuses [IndicatorMath.ema] and
 * [OrderSpreadCostHelper.formatFixed]; zero new fields added to `Strings`.
 */
object ChartEmaStretchHelper {
    const val MIN_BARS = 50
    const val EMA20_STRETCH_THRESHOLD_PCT = 2.0
    const val EMA50_STRETCH_THRESHOLD_PCT = 3.5

    fun evaluate(
        bars: List<MarketBar>,
        activePrice: Double? = null,
    ): ChartEmaStretchEval? {
        if (bars.size < MIN_BARS) return null

        val closes = bars.map { bar ->
            if (bar.close.isFinite() && bar.close > 0.0) bar.close else null
        }
        val lastValidClose = closes.lastOrNull { it != null }
        val price = activePrice?.takeIf { it.isFinite() && it > 0.0 } ?: lastValidClose ?: return null

        val ema20 = IndicatorMath.ema(closes, 20).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return null
        val ema50 = IndicatorMath.ema(closes, 50).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return null

        val stretch20Pct = ((price - ema20) / ema20) * 100.0
        val stretch50Pct = ((price - ema50) / ema50) * 100.0
        if (!stretch20Pct.isFinite() || !stretch50Pct.isFinite()) return null

        val state = when {
            stretch20Pct >= EMA20_STRETCH_THRESHOLD_PCT ||
                stretch50Pct >= EMA50_STRETCH_THRESHOLD_PCT -> ChartEmaStretchState.EXTENDED_HIGH
            stretch20Pct <= -EMA20_STRETCH_THRESHOLD_PCT ||
                stretch50Pct <= -EMA50_STRETCH_THRESHOLD_PCT -> ChartEmaStretchState.EXTENDED_LOW
            else -> ChartEmaStretchState.BALANCED
        }

        return ChartEmaStretchEval(
            state = state,
            price = price,
            ema20 = ema20,
            ema50 = ema50,
            stretch20Pct = stretch20Pct,
            stretch50Pct = stretch50Pct,
        )
    }

    fun formatSignedPct(pct: Double): String {
        if (!pct.isFinite()) return "—"
        if (abs(pct) < 0.05) return "0.0%"
        val sign = if (pct > 0.0) "+" else "-"
        return "$sign${OrderSpreadCostHelper.formatFixed(abs(pct), 1)}%"
    }

    fun pillText(eval: ChartEmaStretchEval, lang: AppLang): String {
        val s20 = formatSignedPct(eval.stretch20Pct)
        val s50 = formatSignedPct(eval.stretch50Pct)
        return when (eval.state) {
            ChartEmaStretchState.EXTENDED_HIGH -> when (lang) {
                AppLang.TH -> "ยืดสูง E20 $s20 · E50 $s50"
                AppLang.EN -> "STRETCH+ E20 $s20 · E50 $s50"
                AppLang.ZH -> "偏高 E20 $s20 · E50 $s50"
                AppLang.VI -> "GIÃN+ E20 $s20 · E50 $s50"
                AppLang.ID -> "REGANG+ E20 $s20 · E50 $s50"
            }
            ChartEmaStretchState.EXTENDED_LOW -> when (lang) {
                AppLang.TH -> "ยืดต่ำ E20 $s20 · E50 $s50"
                AppLang.EN -> "STRETCH- E20 $s20 · E50 $s50"
                AppLang.ZH -> "偏低 E20 $s20 · E50 $s50"
                AppLang.VI -> "GIÃN- E20 $s20 · E50 $s50"
                AppLang.ID -> "REGANG- E20 $s20 · E50 $s50"
            }
            ChartEmaStretchState.BALANCED -> when (lang) {
                AppLang.TH -> "สมดุล E20 $s20 · E50 $s50"
                AppLang.EN -> "EMA BAL E20 $s20 · E50 $s50"
                AppLang.ZH -> "均值附近 E20 $s20 · E50 $s50"
                AppLang.VI -> "CÂN BẰNG E20 $s20 · E50 $s50"
                AppLang.ID -> "SEIMBANG E20 $s20 · E50 $s50"
            }
        }
    }
}
