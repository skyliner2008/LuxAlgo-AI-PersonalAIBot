package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs

enum class WatchlistVolSkewState {
    EMPTY,
    CALM,
    ACTIVE,
    OUTLIER_SPIKE,
}

data class WatchlistVolatilitySkewSummary(
    val state: WatchlistVolSkewState,
    val sampleCount: Int,
    val medianAbsMovePct: Double,
    val maxAbsMovePct: Double,
    val outlierCount: Int,
    val topMoverSymbol: String?,
    val topMoverChangePct: Double,
)

/**
 * Pure KMP cross-watchlist `|changePct|` move-dispersion & outlier-mover pill
 * for `WatchlistScreen`'s compact header strip. (Note: `WatchlistItem` carries
 * `changePct`, not intraday `high/low`.) Reuses [AlertGroupHelper.normalizeBare]
 * and [OrderSpreadCostHelper.formatFixed]; zero new fields added to `Strings`.
 */
object WatchlistVolatilitySkewHelper {
    const val MIN_ITEMS = 3
    const val OUTLIER_MEDIAN_MULT = 2.0
    const val OUTLIER_MIN_MOVE_PCT = 1.5
    const val ACTIVE_MEDIAN_PCT = 1.5

    fun summarize(items: List<WatchlistItem>): WatchlistVolatilitySkewSummary {
        val valid = items.filter {
            it.price.isFinite() && it.price > 0.0 && it.changePct.isFinite()
        }
        if (valid.size < MIN_ITEMS) {
            return WatchlistVolatilitySkewSummary(
                state = WatchlistVolSkewState.EMPTY,
                sampleCount = valid.size,
                medianAbsMovePct = 0.0,
                maxAbsMovePct = 0.0,
                outlierCount = 0,
                topMoverSymbol = null,
                topMoverChangePct = 0.0,
            )
        }

        val sortedAbs = valid.map { abs(it.changePct) }.sorted()
        val mid = sortedAbs.size / 2
        val medianAbs = if (sortedAbs.size % 2 == 1) {
            sortedAbs[mid]
        } else {
            (sortedAbs[mid - 1] + sortedAbs[mid]) * 0.5
        }
        val threshold = maxOf(medianAbs * OUTLIER_MEDIAN_MULT, OUTLIER_MIN_MOVE_PCT)
        val outlierCount = sortedAbs.count { it >= threshold - 1e-9 }

        val topItem = valid.maxWithOrNull(
            compareBy<WatchlistItem> { abs(it.changePct) }.thenBy { it.symbol },
        )
        val topSym = topItem?.let { AlertGroupHelper.normalizeBare(it.symbol).ifBlank { it.symbol } }
        val maxAbs = topItem?.let { abs(it.changePct) } ?: 0.0

        val state = when {
            outlierCount > 0 -> WatchlistVolSkewState.OUTLIER_SPIKE
            medianAbs >= ACTIVE_MEDIAN_PCT -> WatchlistVolSkewState.ACTIVE
            else -> WatchlistVolSkewState.CALM
        }

        return WatchlistVolatilitySkewSummary(
            state = state,
            sampleCount = valid.size,
            medianAbsMovePct = medianAbs,
            maxAbsMovePct = maxAbs,
            outlierCount = outlierCount,
            topMoverSymbol = topSym,
            topMoverChangePct = topItem?.changePct ?: 0.0,
        )
    }

    fun pillText(summary: WatchlistVolatilitySkewSummary, lang: AppLang): String {
        val med = "${OrderSpreadCostHelper.formatFixed(summary.medianAbsMovePct, 1)}%"
        val sym = summary.topMoverSymbol?.take(8) ?: "—"
        val out = summary.outlierCount
        return when (summary.state) {
            WatchlistVolSkewState.OUTLIER_SPIKE -> when (lang) {
                AppLang.TH -> "ผันผวนโดด $sym $med ($out)"
                AppLang.EN -> "SPIKE $sym $med ($out)"
                AppLang.ZH -> "异动 $sym $med ($out)"
                AppLang.VI -> "ĐỘT BIẾN $sym $med ($out)"
                AppLang.ID -> "LONJAK $sym $med ($out)"
            }
            WatchlistVolSkewState.ACTIVE -> when (lang) {
                AppLang.TH -> "เหวี่ยงแรง $med"
                AppLang.EN -> "VOL $med"
                AppLang.ZH -> "波动 $med"
                AppLang.VI -> "BIẾN $med"
                AppLang.ID -> "GERAK $med"
            }
            WatchlistVolSkewState.CALM -> when (lang) {
                AppLang.TH -> "นิ่ง $med"
                AppLang.EN -> "CALM $med"
                AppLang.ZH -> "平稳 $med"
                AppLang.VI -> "ÊM $med"
                AppLang.ID -> "TENANG $med"
            }
            WatchlistVolSkewState.EMPTY -> when (lang) {
                AppLang.TH -> "ว่าง"
                AppLang.EN -> "EMPTY"
                AppLang.ZH -> "空"
                AppLang.VI -> "TRỐNG"
                AppLang.ID -> "KOSONG"
            }
        }
    }
}
