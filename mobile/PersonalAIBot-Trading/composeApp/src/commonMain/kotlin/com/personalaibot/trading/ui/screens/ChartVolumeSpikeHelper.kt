package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar

enum class ChartVolumeSpikeState {
    CLIMAX,
    ELEVATED,
    NORMAL,
    DRY,
}

data class ChartVolumeSpikeEval(
    val state: ChartVolumeSpikeState,
    val ratio: Double,
    val latestVolume: Double,
    val avgVolume: Double,
    val baselineBars: Int,
)

/**
 * Pure KMP 20-bar rolling volume-spike and climax activity detector for
 * `ChartScreen`'s horizontal `FLOW` strip (zero extra vertical chart height).
 * Compares the latest bar's volume against the prior 20-bar average, skipping
 * non-positive or non-finite volumes so zero-volume feeds return `null`.
 * Reuses [OrderSpreadCostHelper.formatFixed]; zero new fields added to `Strings`.
 */
object ChartVolumeSpikeHelper {
    const val ROLLING_WINDOW: Int = 20
    const val MIN_BARS: Int = ROLLING_WINDOW + 1
    const val CLIMAX_RATIO: Double = 2.5
    const val ELEVATED_RATIO: Double = 1.5
    const val DRY_RATIO: Double = 0.5

    fun evaluate(
        bars: List<MarketBar>,
        window: Int = ROLLING_WINDOW,
    ): ChartVolumeSpikeEval? {
        val safeWindow = if (window >= 2) window else ROLLING_WINDOW
        if (bars.size < safeWindow + 1) return null

        val latest = bars.last().volume
        if (!latest.isFinite() || latest <= 0.0) return null

        val priorSlice = bars.subList(bars.size - safeWindow - 1, bars.size - 1)
        val validPrior = priorSlice.mapNotNull { bar ->
            val v = bar.volume
            if (v.isFinite() && v > 0.0) v else null
        }
        val minBaseline = (safeWindow / 2).coerceAtLeast(2)
        if (validPrior.size < minBaseline) return null

        val avgVolume = validPrior.sum() / validPrior.size.toDouble()
        if (!avgVolume.isFinite() || avgVolume <= 0.0) return null

        val ratio = latest / avgVolume
        if (!ratio.isFinite() || ratio <= 0.0) return null

        val state = when {
            ratio >= CLIMAX_RATIO -> ChartVolumeSpikeState.CLIMAX
            ratio >= ELEVATED_RATIO -> ChartVolumeSpikeState.ELEVATED
            ratio <= DRY_RATIO -> ChartVolumeSpikeState.DRY
            else -> ChartVolumeSpikeState.NORMAL
        }

        return ChartVolumeSpikeEval(
            state = state,
            ratio = ratio,
            latestVolume = latest,
            avgVolume = avgVolume,
            baselineBars = validPrior.size,
        )
    }

    fun pillText(eval: ChartVolumeSpikeEval, lang: AppLang): String {
        val mult = "${OrderSpreadCostHelper.formatFixed(eval.ratio, 2)}x"
        return when (eval.state) {
            ChartVolumeSpikeState.CLIMAX -> when (lang) {
                AppLang.TH -> "วอลุ่มพุ่งจัด $mult"
                AppLang.EN -> "VOL CLIMAX $mult"
                AppLang.ZH -> "放量高潮 $mult"
                AppLang.VI -> "KL ĐỘT BIẾN $mult"
                AppLang.ID -> "VOL KLIMAKS $mult"
            }
            ChartVolumeSpikeState.ELEVATED -> when (lang) {
                AppLang.TH -> "วอลุ่มสูง $mult"
                AppLang.EN -> "VOL HIGH $mult"
                AppLang.ZH -> "放量 $mult"
                AppLang.VI -> "KL CAO $mult"
                AppLang.ID -> "VOL TINGGI $mult"
            }
            ChartVolumeSpikeState.DRY -> when (lang) {
                AppLang.TH -> "วอลุ่มบาง $mult"
                AppLang.EN -> "VOL DRY $mult"
                AppLang.ZH -> "缩量 $mult"
                AppLang.VI -> "KL THẤP $mult"
                AppLang.ID -> "VOL KERING $mult"
            }
            ChartVolumeSpikeState.NORMAL -> when (lang) {
                AppLang.TH -> "วอลุ่มปกติ $mult"
                AppLang.EN -> "VOL NORM $mult"
                AppLang.ZH -> "量能正常 $mult"
                AppLang.VI -> "KL B.THG $mult"
                AppLang.ID -> "VOL NRM $mult"
            }
        }
    }
}
