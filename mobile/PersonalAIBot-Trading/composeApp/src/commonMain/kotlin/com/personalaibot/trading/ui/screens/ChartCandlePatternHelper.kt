package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs

enum class CandleMomentumPattern {
    IMPULSE_BULL,
    IMPULSE_BEAR,
    PIN_BULL,
    PIN_BEAR,
    DOJI,
    NORMAL,
}

data class ChartCandlePatternEval(
    val pattern: CandleMomentumPattern,
    val isBullish: Boolean,
    val bodyRatioPct: Double,
    val upperWickPct: Double,
    val lowerWickPct: Double,
)

/**
 * Pure KMP latest-candle body-to-wick momentum & rejection classifier for `ChartScreen`'s
 * horizontal `FLOW` strip (zero extra vertical chart height).
 * Reuses `OrderSpreadCostHelper.formatFixed`; zero new fields added to `Strings`.
 */
object ChartCandlePatternHelper {
    const val IMPULSE_MIN_BODY_PCT: Double = 65.0
    const val DOJI_MAX_BODY_PCT: Double = 15.0
    const val PIN_MIN_WICK_PCT: Double = 55.0
    const val PIN_MAX_OPP_WICK_PCT: Double = 20.0
    const val PIN_MAX_BODY_PCT: Double = 35.0

    fun evaluateLatest(bars: List<MarketBar>): ChartCandlePatternEval? {
        val bar = bars.lastOrNull {
            it.open.isFinite() && it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                it.high >= it.low && it.low > 0.0 && it.open > 0.0 && it.close > 0.0
        } ?: return null

        val span = bar.high - bar.low
        if (!span.isFinite() || span <= 1e-12) return null

        val body = abs(bar.close - bar.open)
        val upperWick = (bar.high - maxOf(bar.open, bar.close)).coerceAtLeast(0.0)
        val lowerWick = (minOf(bar.open, bar.close) - bar.low).coerceAtLeast(0.0)
        val isBullish = bar.close >= bar.open

        val bodyPct = (body / span) * 100.0
        val upperPct = (upperWick / span) * 100.0
        val lowerPct = (lowerWick / span) * 100.0

        val pattern = when {
            lowerPct >= PIN_MIN_WICK_PCT && upperPct <= PIN_MAX_OPP_WICK_PCT && bodyPct <= PIN_MAX_BODY_PCT ->
                CandleMomentumPattern.PIN_BULL
            upperPct >= PIN_MIN_WICK_PCT && lowerPct <= PIN_MAX_OPP_WICK_PCT && bodyPct <= PIN_MAX_BODY_PCT ->
                CandleMomentumPattern.PIN_BEAR
            bodyPct <= DOJI_MAX_BODY_PCT -> CandleMomentumPattern.DOJI
            bodyPct >= IMPULSE_MIN_BODY_PCT && isBullish -> CandleMomentumPattern.IMPULSE_BULL
            bodyPct >= IMPULSE_MIN_BODY_PCT && !isBullish -> CandleMomentumPattern.IMPULSE_BEAR
            else -> CandleMomentumPattern.NORMAL
        }

        return ChartCandlePatternEval(
            pattern = pattern,
            isBullish = isBullish,
            bodyRatioPct = bodyPct,
            upperWickPct = upperPct,
            lowerWickPct = lowerPct,
        )
    }

    fun pillText(eval: ChartCandlePatternEval, lang: AppLang): String {
        val bodyStr = "${OrderSpreadCostHelper.formatFixed(eval.bodyRatioPct, 0)}%"
        val wickMax = maxOf(eval.upperWickPct, eval.lowerWickPct)
        val wickStr = "${OrderSpreadCostHelper.formatFixed(wickMax, 0)}%"
        return when (eval.pattern) {
            CandleMomentumPattern.IMPULSE_BULL -> when (lang) {
                AppLang.TH -> "▲ พุ่งขึ้น $bodyStr"
                AppLang.EN -> "▲ IMP $bodyStr"
                AppLang.ZH -> "▲ 强阳 $bodyStr"
                AppLang.VI -> "▲ XUNG $bodyStr"
                AppLang.ID -> "▲ IMPUL $bodyStr"
            }
            CandleMomentumPattern.IMPULSE_BEAR -> when (lang) {
                AppLang.TH -> "▼ พุ่งลง $bodyStr"
                AppLang.EN -> "▼ IMP $bodyStr"
                AppLang.ZH -> "▼ 强阴 $bodyStr"
                AppLang.VI -> "▼ XẢ $bodyStr"
                AppLang.ID -> "▼ TEKAN $bodyStr"
            }
            CandleMomentumPattern.PIN_BULL -> when (lang) {
                AppLang.TH -> "▲ ปฏิเสธล่าง $wickStr"
                AppLang.EN -> "▲ PIN $wickStr"
                AppLang.ZH -> "▲ 下影拒 $wickStr"
                AppLang.VI -> "▲ RÚT CHÂN $wickStr"
                AppLang.ID -> "▲ TOLAK↑ $wickStr"
            }
            CandleMomentumPattern.PIN_BEAR -> when (lang) {
                AppLang.TH -> "▼ ปฏิเสธบน $wickStr"
                AppLang.EN -> "▼ PIN $wickStr"
                AppLang.ZH -> "▼ 上影拒 $wickStr"
                AppLang.VI -> "▼ RÚT ĐẦU $wickStr"
                AppLang.ID -> "▼ TOLAK↓ $wickStr"
            }
            CandleMomentumPattern.DOJI -> when (lang) {
                AppLang.TH -> "โดจิ $bodyStr"
                AppLang.EN -> "DOJI $bodyStr"
                AppLang.ZH -> "十字 $bodyStr"
                AppLang.VI -> "DOJI $bodyStr"
                AppLang.ID -> "DOJI $bodyStr"
            }
            CandleMomentumPattern.NORMAL -> when (lang) {
                AppLang.TH -> "แท่ง $bodyStr"
                AppLang.EN -> "BAR $bodyStr"
                AppLang.ZH -> "K线 $bodyStr"
                AppLang.VI -> "NẾN $bodyStr"
                AppLang.ID -> "LILIN $bodyStr"
            }
        }
    }
}
