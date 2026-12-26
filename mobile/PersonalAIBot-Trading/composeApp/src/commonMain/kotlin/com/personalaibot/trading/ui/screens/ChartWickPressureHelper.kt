package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.roundToInt

enum class ChartWickPressureState {
    BUY_REJECTION,
    SELL_REJECTION,
    INDECISION,
    BALANCED,
}

data class ChartWickPressureEval(
    val state: ChartWickPressureState,
    val sampleBars: Int,
    val upperWickPct: Double,
    val lowerWickPct: Double,
    val dojiCount: Int,
    val dojiPct: Double,
)

/**
 * Pure KMP wick-to-body rejection pressure & doji indecision pill over the
 * latest valid bars inside `ChartScreen`'s horizontal `FLOW` strip (zero extra
 * vertical chart height; zero new fields added to `Strings`).
 */
object ChartWickPressureHelper {
    const val DEFAULT_LOOKBACK = 20
    const val MIN_BARS = 5
    const val DOJI_BODY_RATIO_MAX = 0.15
    const val DOMINANT_WICK_MIN_PCT = 35.0
    const val WICK_SKEW_MIN_PCT = 12.0
    const val INDECISION_DOJI_MIN_PCT = 35.0
    const val INDECISION_TOTAL_WICK_MIN_PCT = 65.0

    fun evaluate(
        bars: List<MarketBar>,
        lookback: Int = DEFAULT_LOOKBACK,
    ): ChartWickPressureEval? {
        if (bars.isEmpty()) return null
        val n = lookback.coerceAtLeast(MIN_BARS)
        val window = bars.takeLast(n)

        var valid = 0
        var totalRange = 0.0
        var totalUpper = 0.0
        var totalLower = 0.0
        var dojiCount = 0

        for (b in window) {
            if (
                !b.open.isFinite() ||
                !b.high.isFinite() ||
                !b.low.isFinite() ||
                !b.close.isFinite()
            ) continue
            val range = b.high - b.low
            if (range <= 1e-12) continue

            val bodyHigh = maxOf(b.open, b.close)
            val bodyLow = minOf(b.open, b.close)
            val upper = (b.high - bodyHigh).coerceAtLeast(0.0)
            val lower = (bodyLow - b.low).coerceAtLeast(0.0)
            val body = abs(b.close - b.open)

            totalRange += range
            totalUpper += upper
            totalLower += lower
            if (body / range <= DOJI_BODY_RATIO_MAX) dojiCount++
            valid++
        }

        if (valid < MIN_BARS || totalRange <= 1e-12) return null

        val upperPct = (totalUpper / totalRange) * 100.0
        val lowerPct = (totalLower / totalRange) * 100.0
        val skew = lowerPct - upperPct
        val dojiPct = (dojiCount.toDouble() / valid.toDouble()) * 100.0

        val state = when {
            lowerPct >= DOMINANT_WICK_MIN_PCT && skew >= WICK_SKEW_MIN_PCT ->
                ChartWickPressureState.BUY_REJECTION
            upperPct >= DOMINANT_WICK_MIN_PCT && skew <= -WICK_SKEW_MIN_PCT ->
                ChartWickPressureState.SELL_REJECTION
            dojiPct >= INDECISION_DOJI_MIN_PCT || (upperPct + lowerPct) >= INDECISION_TOTAL_WICK_MIN_PCT ->
                ChartWickPressureState.INDECISION
            else -> ChartWickPressureState.BALANCED
        }

        return ChartWickPressureEval(
            state = state,
            sampleBars = valid,
            upperWickPct = upperPct,
            lowerWickPct = lowerPct,
            dojiCount = dojiCount,
            dojiPct = dojiPct,
        )
    }

    fun pillText(eval: ChartWickPressureEval, lang: AppLang): String {
        val up = eval.upperWickPct.roundToInt()
        val lo = eval.lowerWickPct.roundToInt()
        val dj = eval.dojiPct.roundToInt()
        return when (eval.state) {
            ChartWickPressureState.BUY_REJECTION -> when (lang) {
                AppLang.TH -> "ไส้ล่าง $lo% · แรงรับ"
                AppLang.EN -> "LOW WICK $lo% · BID"
                AppLang.ZH -> "下影$lo% · 承接"
                AppLang.VI -> "RÂU DƯỚI $lo% · ĐỠ"
                AppLang.ID -> "EKOR BWH $lo% · BELI"
            }
            ChartWickPressureState.SELL_REJECTION -> when (lang) {
                AppLang.TH -> "ไส้บน $up% · แรงขาย"
                AppLang.EN -> "TOP WICK $up% · ASK"
                AppLang.ZH -> "上影$up% · 抛压"
                AppLang.VI -> "RÂU TRÊN $up% · BÁN"
                AppLang.ID -> "EKOR ATS $up% · JUAL"
            }
            ChartWickPressureState.INDECISION -> when (lang) {
                AppLang.TH -> "ลังเล Doji $dj%"
                AppLang.EN -> "INDECISION Doji $dj%"
                AppLang.ZH -> "犹豫 十字星$dj%"
                AppLang.VI -> "DO DỰ Doji $dj%"
                AppLang.ID -> "RAGU Doji $dj%"
            }
            ChartWickPressureState.BALANCED -> when (lang) {
                AppLang.TH -> "ไส้สมดุล ↑$up/↓$lo%"
                AppLang.EN -> "WICK BAL ↑$up/↓$lo%"
                AppLang.ZH -> "影线均衡 ↑$up/↓$lo%"
                AppLang.VI -> "RÂU CÂN ↑$up/↓$lo%"
                AppLang.ID -> "EKOR RATA ↑$up/↓$lo%"
            }
        }
    }
}
