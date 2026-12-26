package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
import kotlin.math.roundToInt

enum class ChartHistoryDepthState {
    CAPPED,
    EXPANDED,
    STANDARD,
    SHALLOW,
}

data class ChartHistoryDepthEval(
    val state: ChartHistoryDepthState,
    val barCount: Int,
    val maxBars: Int,
    val fillPct: Int,
    val spanMs: Long,
    val spanLabel: String,
)

/**
 * Pure KMP historical bar depth & auto-backfill cap summary helper for
 * `ChartScreen`'s horizontal `FLOW` strip (zero extra vertical chart height).
 * Reuses [ChartHistoryPaginationHelper] constants and [OrderSpreadCostHelper.formatFixed];
 * zero new fields added to `Strings`.
 */
object ChartHistoryDepthHelper {
    private const val MS_PER_MIN = 60_000.0
    private const val MS_PER_HOUR = 3_600_000.0
    private const val MS_PER_DAY = 86_400_000.0
    private const val MS_PER_MONTH = 30.44 * MS_PER_DAY
    private const val MS_PER_YEAR = 365.25 * MS_PER_DAY

    fun evaluate(
        bars: List<MarketBar>,
        maxBars: Int = ChartHistoryPaginationHelper.MAX_HISTORY_BARS,
    ): ChartHistoryDepthEval? {
        if (bars.size < 2) return null

        val safeMax = if (maxBars > 0) maxBars else ChartHistoryPaginationHelper.MAX_HISTORY_BARS
        var minTs = Long.MAX_VALUE
        var maxTs = Long.MIN_VALUE
        for (bar in bars) {
            if (bar.time > 0L) {
                if (bar.time < minTs) minTs = bar.time
                if (bar.time > maxTs) maxTs = bar.time
            }
        }
        val spanMs = if (minTs < maxTs && minTs != Long.MAX_VALUE) maxTs - minTs else 0L
        val fillPct = ((bars.size.toDouble() / safeMax.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)

        val state = when {
            bars.size >= safeMax -> ChartHistoryDepthState.CAPPED
            bars.size > ChartHistoryPaginationHelper.INITIAL_CHART_BARS -> ChartHistoryDepthState.EXPANDED
            bars.size >= 200 -> ChartHistoryDepthState.STANDARD
            else -> ChartHistoryDepthState.SHALLOW
        }

        return ChartHistoryDepthEval(
            state = state,
            barCount = bars.size,
            maxBars = safeMax,
            fillPct = fillPct,
            spanMs = spanMs,
            spanLabel = formatSpan(spanMs),
        )
    }

    fun formatSpan(spanMs: Long): String {
        if (spanMs <= 0L) return "—"
        val ms = spanMs.toDouble()
        return when {
            ms < MS_PER_HOUR -> "${(ms / MS_PER_MIN).roundToInt().coerceAtLeast(1)}m"
            ms < 48.0 * MS_PER_HOUR -> "${(ms / MS_PER_HOUR).roundToInt()}h"
            ms < 60.0 * MS_PER_DAY -> "${(ms / MS_PER_DAY).roundToInt()}d"
            ms < 365.0 * MS_PER_DAY -> "${OrderSpreadCostHelper.formatFixed(ms / MS_PER_MONTH, 1)}mo"
            else -> "${OrderSpreadCostHelper.formatFixed(ms / MS_PER_YEAR, 1)}y"
        }
    }

    fun pillText(eval: ChartHistoryDepthEval, lang: AppLang): String = when (eval.state) {
        ChartHistoryDepthState.CAPPED -> when (lang) {
            AppLang.TH -> "${eval.barCount} แท่ง (เต็ม) · ${eval.spanLabel}"
            AppLang.EN -> "${eval.barCount}B MAX · ${eval.spanLabel}"
            AppLang.ZH -> "${eval.barCount}根(满) · ${eval.spanLabel}"
            AppLang.VI -> "${eval.barCount}N MAX · ${eval.spanLabel}"
            AppLang.ID -> "${eval.barCount}B MAKS · ${eval.spanLabel}"
        }
        ChartHistoryDepthState.EXPANDED -> when (lang) {
            AppLang.TH -> "${eval.barCount} แท่ง (ย้อนหลัง) · ${eval.spanLabel}"
            AppLang.EN -> "${eval.barCount}B +BF · ${eval.spanLabel}"
            AppLang.ZH -> "${eval.barCount}根+回溯 · ${eval.spanLabel}"
            AppLang.VI -> "${eval.barCount}N +TẢI · ${eval.spanLabel}"
            AppLang.ID -> "${eval.barCount}B +HIST · ${eval.spanLabel}"
        }
        ChartHistoryDepthState.STANDARD -> when (lang) {
            AppLang.TH -> "${eval.barCount} แท่ง · ${eval.spanLabel}"
            AppLang.EN -> "${eval.barCount}B · ${eval.spanLabel}"
            AppLang.ZH -> "${eval.barCount}根 · ${eval.spanLabel}"
            AppLang.VI -> "${eval.barCount}N · ${eval.spanLabel}"
            AppLang.ID -> "${eval.barCount}BTG · ${eval.spanLabel}"
        }
        ChartHistoryDepthState.SHALLOW -> when (lang) {
            AppLang.TH -> "${eval.barCount} แท่ง (สั้น) · ${eval.spanLabel}"
            AppLang.EN -> "${eval.barCount}B LOW · ${eval.spanLabel}"
            AppLang.ZH -> "${eval.barCount}根(短) · ${eval.spanLabel}"
            AppLang.VI -> "${eval.barCount}N ÍT · ${eval.spanLabel}"
            AppLang.ID -> "${eval.barCount}B PENDEK · ${eval.spanLabel}"
        }
    }
}
