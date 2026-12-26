package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.roundToInt

enum class MtfDivergenceState {
    ALIGNED_BULL,
    ALIGNED_BEAR,
    DIVERGENT,
    NEUTRAL,
}

data class ChartMtfDivergenceEval(
    val state: MtfDivergenceState,
    val activeBias: MtfTrendDirection,
    val htfBias: MtfTrendDirection,
    val activeRsi: Double?,
    val htfBullCount: Int,
    val htfBearCount: Int,
    val htfTotal: Int,
)

/**
 * Pure KMP multi-timeframe alignment & momentum divergence helper for
 * `ChartScreen`'s horizontal `FLOW` strip (zero extra vertical chart height).
 * Compares active-TF EMA/RSI bias against higher-TF trend states (`ALIGNED_BULL`,
 * `ALIGNED_BEAR`, `DIVERGENT`, `NEUTRAL`). Reuses [ChartMtfHelper.classifyTrend]
 * and [IndicatorMath.rsi]; zero new fields added to `Strings`.
 */
object ChartMtfDivergenceHelper {
    const val MIN_ACTIVE_BARS: Int = 20

    fun evaluate(
        bars: List<MarketBar>,
        htfTrends: List<MtfTrendState>,
    ): ChartMtfDivergenceEval? {
        if (bars.size < MIN_ACTIVE_BARS || htfTrends.isEmpty()) return null

        val activeTrend = ChartMtfHelper.classifyTrend("active", bars).direction
        val activeRsi = if (bars.size >= 15) {
            val closes: List<Double?> = bars.map { it.close }
            IndicatorMath.rsi(closes, 14).lastOrNull()?.takeIf { it.isFinite() }
        } else {
            null
        }

        val activeBias = when {
            activeTrend == MtfTrendDirection.BULL && (activeRsi == null || activeRsi >= 48.0) ->
                MtfTrendDirection.BULL
            activeTrend == MtfTrendDirection.BEAR && (activeRsi == null || activeRsi <= 52.0) ->
                MtfTrendDirection.BEAR
            activeRsi != null && activeRsi >= 58.0 -> MtfTrendDirection.BULL
            activeRsi != null && activeRsi <= 42.0 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }

        val bullCount = htfTrends.count { it.direction == MtfTrendDirection.BULL }
        val bearCount = htfTrends.count { it.direction == MtfTrendDirection.BEAR }
        val total = htfTrends.size
        val htfBias = when {
            bullCount > bearCount && bullCount * 2 >= total -> MtfTrendDirection.BULL
            bearCount > bullCount && bearCount * 2 >= total -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }

        val state = when {
            activeBias == MtfTrendDirection.BULL && htfBias == MtfTrendDirection.BULL ->
                MtfDivergenceState.ALIGNED_BULL
            activeBias == MtfTrendDirection.BEAR && htfBias == MtfTrendDirection.BEAR ->
                MtfDivergenceState.ALIGNED_BEAR
            (activeBias == MtfTrendDirection.BULL && htfBias == MtfTrendDirection.BEAR) ||
                (activeBias == MtfTrendDirection.BEAR && htfBias == MtfTrendDirection.BULL) ->
                MtfDivergenceState.DIVERGENT
            else -> MtfDivergenceState.NEUTRAL
        }

        return ChartMtfDivergenceEval(
            state = state,
            activeBias = activeBias,
            htfBias = htfBias,
            activeRsi = activeRsi,
            htfBullCount = bullCount,
            htfBearCount = bearCount,
            htfTotal = total,
        )
    }

    fun pillText(eval: ChartMtfDivergenceEval, lang: AppLang): String {
        val rsiTag = eval.activeRsi?.let { " R${it.roundToInt()}" } ?: ""
        return when (eval.state) {
            MtfDivergenceState.ALIGNED_BULL -> when (lang) {
                AppLang.TH -> "MTF ขึ้นตรง$rsiTag"
                AppLang.EN -> "MTF BULL$rsiTag"
                AppLang.ZH -> "多周期看涨$rsiTag"
                AppLang.VI -> "MTF TĂNG$rsiTag"
                AppLang.ID -> "MTF NAIK$rsiTag"
            }
            MtfDivergenceState.ALIGNED_BEAR -> when (lang) {
                AppLang.TH -> "MTF ลงตรง$rsiTag"
                AppLang.EN -> "MTF BEAR$rsiTag"
                AppLang.ZH -> "多周期看跌$rsiTag"
                AppLang.VI -> "MTF GIẢM$rsiTag"
                AppLang.ID -> "MTF TURUN$rsiTag"
            }
            MtfDivergenceState.DIVERGENT -> when (lang) {
                AppLang.TH -> "MTF สวนทาง$rsiTag"
                AppLang.EN -> "MTF DIV$rsiTag"
                AppLang.ZH -> "多周期背离$rsiTag"
                AppLang.VI -> "MTF LỆCH$rsiTag"
                AppLang.ID -> "MTF BEDA$rsiTag"
            }
            MtfDivergenceState.NEUTRAL -> when (lang) {
                AppLang.TH -> "MTF กลาง$rsiTag"
                AppLang.EN -> "MTF FLAT$rsiTag"
                AppLang.ZH -> "多周期震荡$rsiTag"
                AppLang.VI -> "MTF ĐI NGANG$rsiTag"
                AppLang.ID -> "MTF DATAR$rsiTag"
            }
        }
    }
}
