package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.round

enum class VolatilityRegime {
    CALM,
    NORMAL,
    EXPANDING,
    SPIKE,
    UNKNOWN,
}

data class ChartVolatilitySummary(
    val atr14: Double,
    val atrPct: Double,
    val medianRangePct: Double,
    val expansionRatio: Double,
    val regime: VolatilityRegime,
) {
    val valid: Boolean get() = regime != VolatilityRegime.UNKNOWN
}

/**
 * Pure KMP volatility regime classifier using canonical Wilder ATR(14)% vs median bar range%.
 */
object ChartVolatilityHelper {
    const val MIN_BARS = 15

    fun classify(bars: List<MarketBar>, currentPrice: Double = 0.0): ChartVolatilitySummary {
        val validBars = bars.filter {
            it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                it.high >= it.low && it.close > 0.0
        }
        if (validBars.size < MIN_BARS) {
            return ChartVolatilitySummary(0.0, 0.0, 0.0, 0.0, VolatilityRegime.UNKNOWN)
        }

        val wilderAtr = IndicatorMath.atr(validBars, 14).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
        val atr14 = wilderAtr ?: run {
            val trs = mutableListOf<Double>()
            for (i in 1 until validBars.size) {
                val h = validBars[i].high
                val l = validBars[i].low
                val pc = validBars[i - 1].close
                trs += maxOf(h - l, abs(h - pc), abs(l - pc))
            }
            if (trs.isEmpty()) 0.0 else trs.takeLast(14).average()
        }

        val refPrice = currentPrice.takeIf { it.isFinite() && it > 0.0 } ?: validBars.last().close
        if (refPrice <= 0.0 || !atr14.isFinite() || atr14 < 0.0) {
            return ChartVolatilitySummary(0.0, 0.0, 0.0, 0.0, VolatilityRegime.UNKNOWN)
        }

        val atrPct = (atr14 / refPrice) * 100.0
        val rangePcts = validBars.map { ((it.high - it.low) / it.close) * 100.0 }.sorted()
        val mid = rangePcts.size / 2
        val medianRangePct = if (rangePcts.size % 2 == 1) {
            rangePcts[mid]
        } else {
            (rangePcts[mid - 1] + rangePcts[mid]) / 2.0
        }
        val ratio = if (medianRangePct > 1e-9) atrPct / medianRangePct else 1.0
        val regime = when {
            ratio < 0.75 -> VolatilityRegime.CALM
            ratio < 1.25 -> VolatilityRegime.NORMAL
            ratio < 1.75 -> VolatilityRegime.EXPANDING
            else -> VolatilityRegime.SPIKE
        }
        return ChartVolatilitySummary(
            atr14 = atr14,
            atrPct = atrPct,
            medianRangePct = medianRangePct,
            expansionRatio = ratio,
            regime = regime,
        )
    }

    fun formatAtrPct(summary: ChartVolatilitySummary): String {
        if (!summary.valid || !summary.atrPct.isFinite()) return "—"
        val hundredths = round(summary.atrPct * 100.0).toLong()
        val rem = hundredths % 100L
        val dec = if (rem < 10L) "0$rem" else rem.toString()
        return "${hundredths / 100L}.$dec%"
    }

    fun regimeLabel(regime: VolatilityRegime, lang: AppLang): String = when (regime) {
        VolatilityRegime.CALM -> when (lang) {
            AppLang.TH -> "นิ่ง"
            AppLang.EN -> "CALM"
            AppLang.ZH -> "平静"
            AppLang.VI -> "ÊM"
            AppLang.ID -> "TENANG"
        }
        VolatilityRegime.NORMAL -> when (lang) {
            AppLang.TH -> "ปกติ"
            AppLang.EN -> "NORM"
            AppLang.ZH -> "正常"
            AppLang.VI -> "BT"
            AppLang.ID -> "NORM"
        }
        VolatilityRegime.EXPANDING -> when (lang) {
            AppLang.TH -> "ขยาย"
            AppLang.EN -> "EXP"
            AppLang.ZH -> "放大"
            AppLang.VI -> "MỞ"
            AppLang.ID -> "NAIK"
        }
        VolatilityRegime.SPIKE -> when (lang) {
            AppLang.TH -> "พุ่งแรง"
            AppLang.EN -> "SPIKE"
            AppLang.ZH -> "剧烈"
            AppLang.VI -> "SỐC"
            AppLang.ID -> "SPIKE"
        }
        VolatilityRegime.UNKNOWN -> "—"
    }
}
