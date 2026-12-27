package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.roundToInt

enum class ChartClvState {
    ACCUMULATION,
    DISTRIBUTION,
    BALANCED,
}

data class ChartCloseLocationEval(
    val state: ChartClvState,
    val sampleBars: Int,
    val meanClvPct: Double,
    val highCloseCount: Int,
    val lowCloseCount: Int,
)

/**
 * Pure KMP Close-Location Value (`CLV = (close - low) / (high - low)`)
 * accumulation/distribution pill inside `ChartScreen`'s horizontal `FLOW` strip
 * (zero extra vertical chart height; zero new fields added to `Strings`).
 */
object ChartCloseLocationHelper {
    const val DEFAULT_LOOKBACK = 10
    const val MIN_BARS = 5
    const val ACCUM_MIN = 0.62
    const val DISTRIB_MAX = 0.38
    const val HIGH_CLOSE_MARK = 0.70
    const val LOW_CLOSE_MARK = 0.30
    private const val FLAT_EPS = 1e-12

    fun evaluate(
        bars: List<MarketBar>,
        lookback: Int = DEFAULT_LOOKBACK,
    ): ChartCloseLocationEval? {
        if (bars.isEmpty()) return null
        val n = lookback.coerceAtLeast(MIN_BARS)
        val validBars = bars.takeLast(n).filter { b ->
            b.high.isFinite() &&
                b.low.isFinite() &&
                b.close.isFinite() &&
                (b.high - b.low) > FLAT_EPS
        }
        if (validBars.size < MIN_BARS) return null

        var sum = 0.0
        var highCloses = 0
        var lowCloses = 0
        for (b in validBars) {
            val clv = ((b.close - b.low) / (b.high - b.low)).coerceIn(0.0, 1.0)
            sum += clv
            if (clv >= HIGH_CLOSE_MARK) highCloses++
            else if (clv <= LOW_CLOSE_MARK) lowCloses++
        }

        val mean = sum / validBars.size.toDouble()
        val state = when {
            mean >= ACCUM_MIN -> ChartClvState.ACCUMULATION
            mean <= DISTRIB_MAX -> ChartClvState.DISTRIBUTION
            else -> ChartClvState.BALANCED
        }

        return ChartCloseLocationEval(
            state = state,
            sampleBars = validBars.size,
            meanClvPct = mean * 100.0,
            highCloseCount = highCloses,
            lowCloseCount = lowCloses,
        )
    }

    fun pillText(eval: ChartCloseLocationEval, lang: AppLang): String {
        val pct = eval.meanClvPct.roundToInt()
        return when (eval.state) {
            ChartClvState.ACCUMULATION -> when (lang) {
                AppLang.TH -> "สะสม CLV $pct%"
                AppLang.EN -> "ACCUM CLV $pct%"
                AppLang.ZH -> "吸筹 CLV $pct%"
                AppLang.VI -> "TÍCH LŨY CLV $pct%"
                AppLang.ID -> "AKUMULASI CLV $pct%"
            }
            ChartClvState.DISTRIBUTION -> when (lang) {
                AppLang.TH -> "กระจาย CLV $pct%"
                AppLang.EN -> "DISTRIB CLV $pct%"
                AppLang.ZH -> "派发 CLV $pct%"
                AppLang.VI -> "PHÂN PHỐI CLV $pct%"
                AppLang.ID -> "DISTRIBUSI CLV $pct%"
            }
            ChartClvState.BALANCED -> when (lang) {
                AppLang.TH -> "สมดุล CLV $pct%"
                AppLang.EN -> "MID CLV $pct%"
                AppLang.ZH -> "均衡 CLV $pct%"
                AppLang.VI -> "CÂN BẰNG CLV $pct%"
                AppLang.ID -> "SEIMBANG CLV $pct%"
            }
        }
    }
}
