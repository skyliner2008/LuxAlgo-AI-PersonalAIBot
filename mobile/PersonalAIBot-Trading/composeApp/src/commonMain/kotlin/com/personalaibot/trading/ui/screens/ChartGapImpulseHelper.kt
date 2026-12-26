package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class ChartGapImpulseState {
    GAP_UP,
    GAP_DOWN,
    FLAT,
}

data class ChartGapImpulseEval(
    val state: ChartGapImpulseState,
    val gapPct: Double,
    val gapAtrRatio: Double,
    val atr14: Double,
    val recentGapCount: Int,
    val sampleBars: Int,
)

/**
 * Pure KMP open-price gap & session-open impulse pill comparing bar-to-bar
 * `open - prev.close` against prior-bar ATR(14) inside `ChartScreen`'s
 * horizontal `FLOW` strip (zero extra vertical chart height). Reuses
 * [IndicatorMath.atr] and [OrderSpreadCostHelper.formatFixed]; zero new fields
 * added to `Strings`.
 */
object ChartGapImpulseHelper {
    const val ATR_PERIOD = 14
    const val MIN_BARS = ATR_PERIOD + 1
    const val DEFAULT_LOOKBACK = 20
    const val GAP_ATR_THRESHOLD = 0.35

    fun evaluate(
        bars: List<MarketBar>,
        lookback: Int = DEFAULT_LOOKBACK,
    ): ChartGapImpulseEval? {
        if (bars.size < MIN_BARS) return null

        val lastIdx = bars.lastIndex
        val prev = bars[lastIdx - 1]
        val curr = bars[lastIdx]
        if (!prev.close.isFinite() || prev.close <= 0.0 || !curr.open.isFinite()) return null

        val atrSeries = IndicatorMath.atr(bars, ATR_PERIOD)
        val prevAtr = atrSeries.getOrNull(lastIdx - 1)?.takeIf { it.isFinite() && it > 1e-12 }
            ?: return null

        val diff = curr.open - prev.close
        val gapPct = (diff / prev.close) * 100.0
        val gapAtrRatio = abs(diff) / prevAtr
        if (!gapPct.isFinite() || !gapAtrRatio.isFinite()) return null

        val state = when {
            diff > 0.0 && gapAtrRatio >= GAP_ATR_THRESHOLD -> ChartGapImpulseState.GAP_UP
            diff < 0.0 && gapAtrRatio >= GAP_ATR_THRESHOLD -> ChartGapImpulseState.GAP_DOWN
            else -> ChartGapImpulseState.FLAT
        }

        val windowLen = lookback.coerceAtLeast(1)
        val startIdx = (bars.size - windowLen).coerceAtLeast(1)
        var recentGapCount = 0
        var sampleBars = 0
        for (i in startIdx..lastIdx) {
            val p = bars[i - 1]
            val c = bars[i]
            val refAtr = atrSeries.getOrNull(i - 1)?.takeIf { it.isFinite() && it > 1e-12 } ?: continue
            if (!p.close.isFinite() || p.close <= 0.0 || !c.open.isFinite()) continue
            sampleBars++
            if (abs(c.open - p.close) / refAtr >= GAP_ATR_THRESHOLD) {
                recentGapCount++
            }
        }

        return ChartGapImpulseEval(
            state = state,
            gapPct = gapPct,
            gapAtrRatio = gapAtrRatio,
            atr14 = prevAtr,
            recentGapCount = recentGapCount,
            sampleBars = sampleBars.coerceAtLeast(1),
        )
    }

    fun pillText(eval: ChartGapImpulseEval, lang: AppLang): String {
        val cleanPct = if (abs(eval.gapPct) < 0.005) 0.0 else eval.gapPct
        val pctPrefix = if (cleanPct > 0.0) "+" else ""
        val pctStr = "$pctPrefix${OrderSpreadCostHelper.formatFixed(cleanPct, 2)}%"
        val atrStr = "${OrderSpreadCostHelper.formatFixed(eval.gapAtrRatio, 2)}ATR"
        val freqSuffix = if (eval.recentGapCount >= 2) " · ${eval.recentGapCount}/${eval.sampleBars}" else ""
        return when (eval.state) {
            ChartGapImpulseState.GAP_UP -> when (lang) {
                AppLang.TH -> "แกปขึ้น $pctStr · $atrStr$freqSuffix"
                AppLang.EN -> "GAP UP $pctStr · $atrStr$freqSuffix"
                AppLang.ZH -> "高开 $pctStr · $atrStr$freqSuffix"
                AppLang.VI -> "GAP TĂNG $pctStr · $atrStr$freqSuffix"
                AppLang.ID -> "CELAH NAIK $pctStr · $atrStr$freqSuffix"
            }
            ChartGapImpulseState.GAP_DOWN -> when (lang) {
                AppLang.TH -> "แกปลง $pctStr · $atrStr$freqSuffix"
                AppLang.EN -> "GAP DN $pctStr · $atrStr$freqSuffix"
                AppLang.ZH -> "低开 $pctStr · $atrStr$freqSuffix"
                AppLang.VI -> "GAP GIẢM $pctStr · $atrStr$freqSuffix"
                AppLang.ID -> "CELAH TURUN $pctStr · $atrStr$freqSuffix"
            }
            ChartGapImpulseState.FLAT -> when (lang) {
                AppLang.TH -> "ไร้แกป $atrStr$freqSuffix"
                AppLang.EN -> "NO GAP $atrStr$freqSuffix"
                AppLang.ZH -> "无缺口 $atrStr$freqSuffix"
                AppLang.VI -> "KHÔNG GAP $atrStr$freqSuffix"
                AppLang.ID -> "DATAR $atrStr$freqSuffix"
            }
        }
    }
}
