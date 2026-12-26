package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.roundToInt

enum class ChartBodyMomentumState {
    BULL_IMPULSE,
    BEAR_IMPULSE,
    CHOPPY,
    NEUTRAL,
}

data class ChartBodyMomentumEval(
    val state: ChartBodyMomentumState,
    val sampleBars: Int,
    val meanBodyPct: Double,
    val streakDirection: Int, // +1 bull, -1 bear, 0 flat
    val streakLength: Int,
)

/**
 * Pure KMP body-to-range efficiency & consecutive directional candle streak pill
 * inside `ChartScreen`'s horizontal `FLOW` strip (zero extra vertical chart height;
 * zero new fields added to `Strings`).
 */
object ChartBodyMomentumHelper {
    const val DEFAULT_LOOKBACK = 10
    const val MIN_BARS = 5
    const val IMPULSE_STREAK_MIN = 3
    const val IMPULSE_BODY_RATIO_MIN = 0.55
    const val CHOPPY_BODY_RATIO_MAX = 0.35
    private const val FLAT_EPS = 1e-12

    fun evaluate(
        bars: List<MarketBar>,
        lookback: Int = DEFAULT_LOOKBACK,
    ): ChartBodyMomentumEval? {
        if (bars.isEmpty()) return null
        val n = lookback.coerceAtLeast(MIN_BARS)
        val validBars = bars.takeLast(n).filter { b ->
            b.open.isFinite() &&
                b.high.isFinite() &&
                b.low.isFinite() &&
                b.close.isFinite() &&
                (b.high - b.low) > FLAT_EPS
        }
        if (validBars.size < MIN_BARS) return null

        var ratioSum = 0.0
        for (b in validBars) {
            val range = b.high - b.low
            ratioSum += (abs(b.close - b.open) / range).coerceIn(0.0, 1.0)
        }
        val meanBodyRatio = ratioSum / validBars.size.toDouble()

        val last = validBars.last()
        val lastDiff = last.close - last.open
        val streakDir = when {
            lastDiff > FLAT_EPS -> 1
            lastDiff < -FLAT_EPS -> -1
            else -> 0
        }
        var streakLen = 0
        if (streakDir != 0) {
            for (i in validBars.lastIndex downTo 0) {
                val d = validBars[i].close - validBars[i].open
                val dir = when {
                    d > FLAT_EPS -> 1
                    d < -FLAT_EPS -> -1
                    else -> 0
                }
                if (dir == streakDir) streakLen++ else break
            }
        }

        val state = when {
            streakDir > 0 && streakLen >= IMPULSE_STREAK_MIN && meanBodyRatio >= IMPULSE_BODY_RATIO_MIN ->
                ChartBodyMomentumState.BULL_IMPULSE
            streakDir < 0 && streakLen >= IMPULSE_STREAK_MIN && meanBodyRatio >= IMPULSE_BODY_RATIO_MIN ->
                ChartBodyMomentumState.BEAR_IMPULSE
            meanBodyRatio < CHOPPY_BODY_RATIO_MAX ->
                ChartBodyMomentumState.CHOPPY
            else ->
                ChartBodyMomentumState.NEUTRAL
        }

        return ChartBodyMomentumEval(
            state = state,
            sampleBars = validBars.size,
            meanBodyPct = meanBodyRatio * 100.0,
            streakDirection = streakDir,
            streakLength = streakLen,
        )
    }

    fun pillText(eval: ChartBodyMomentumEval, lang: AppLang): String {
        val pct = eval.meanBodyPct.roundToInt()
        val n = eval.streakLength
        val dirChar = when {
            eval.streakDirection > 0 -> "▲"
            eval.streakDirection < 0 -> "▼"
            else -> "="
        }
        return when (eval.state) {
            ChartBodyMomentumState.BULL_IMPULSE -> when (lang) {
                AppLang.TH -> "แรงขึ้น ${n}แท่ง · เนื้อ${pct}%"
                AppLang.EN -> "BULL ${n}x · BODY ${pct}%"
                AppLang.ZH -> "连阳${n}根 · 实体${pct}%"
                AppLang.VI -> "TĂNG ${n}n · THÂN ${pct}%"
                AppLang.ID -> "NAIK ${n}x · BADAN ${pct}%"
            }
            ChartBodyMomentumState.BEAR_IMPULSE -> when (lang) {
                AppLang.TH -> "แรงลง ${n}แท่ง · เนื้อ${pct}%"
                AppLang.EN -> "BEAR ${n}x · BODY ${pct}%"
                AppLang.ZH -> "连阴${n}根 · 实体${pct}%"
                AppLang.VI -> "GIẢM ${n}n · THÂN ${pct}%"
                AppLang.ID -> "TURUN ${n}x · BADAN ${pct}%"
            }
            ChartBodyMomentumState.CHOPPY -> when (lang) {
                AppLang.TH -> "แกว่งไร้ทิศ · เนื้อ${pct}%"
                AppLang.EN -> "CHOP · BODY ${pct}%"
                AppLang.ZH -> "震荡 · 实体${pct}%"
                AppLang.VI -> "GIẰNG CO · THÂN ${pct}%"
                AppLang.ID -> "ACAK · BADAN ${pct}%"
            }
            ChartBodyMomentumState.NEUTRAL -> when (lang) {
                AppLang.TH -> "เนื้อเทียน ${pct}% · ${dirChar}${n}"
                AppLang.EN -> "BODY ${pct}% · ${dirChar}${n}"
                AppLang.ZH -> "实体${pct}% · ${dirChar}${n}"
                AppLang.VI -> "THÂN ${pct}% · ${dirChar}${n}"
                AppLang.ID -> "BADAN ${pct}% · ${dirChar}${n}"
            }
        }
    }
}
