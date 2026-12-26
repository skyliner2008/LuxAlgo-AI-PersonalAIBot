package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.round

enum class SmcRangeZone {
    PREMIUM,
    EQUILIBRIUM,
    DISCOUNT,
}

data class ChartRangePositionSummary(
    val swingHigh: Double,
    val swingLow: Double,
    val refPrice: Double,
    val rangePct: Double,
    val distFromHighPct: Double,
    val distFromLowPct: Double,
    val zone: SmcRangeZone,
    val barsUsed: Int,
)

/**
 * Pure KMP helper computing visible-window swing High/Low range `%`, signed distance from
 * swing high/low, and SMC `PREMIUM / EQUILIBRIUM / DISCOUNT` zone classification.
 * Zero new fields added to `Strings`.
 */
object ChartRangePositionHelper {
    const val DEFAULT_LOOKBACK_BARS: Int = 80
    const val MIN_BARS: Int = 5
    const val PREMIUM_THRESHOLD_PCT: Double = 62.0
    const val DISCOUNT_THRESHOLD_PCT: Double = 38.0

    fun evaluate(
        bars: List<MarketBar>,
        currentPrice: Double = 0.0,
        lookbackBars: Int = DEFAULT_LOOKBACK_BARS,
    ): ChartRangePositionSummary? {
        val windowSize = if (lookbackBars >= MIN_BARS) lookbackBars else DEFAULT_LOOKBACK_BARS
        val valid = bars
            .filter {
                it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                    it.high >= it.low && it.low > 0.0 && it.close > 0.0
            }
            .takeLast(windowSize)

        if (valid.size < MIN_BARS) return null

        val swingHigh = valid.maxOf { it.high }
        val swingLow = valid.minOf { it.low }
        val span = swingHigh - swingLow
        if (!span.isFinite() || span <= 1e-12) return null

        val refPrice = currentPrice.takeIf { it.isFinite() && it > 0.0 } ?: valid.last().close
        if (refPrice <= 0.0) return null

        val rangePct = (((refPrice - swingLow) / span) * 100.0).coerceIn(0.0, 100.0)
        val distFromHighPct = ((refPrice - swingHigh) / swingHigh) * 100.0
        val distFromLowPct = ((refPrice - swingLow) / swingLow) * 100.0

        val zone = when {
            rangePct >= PREMIUM_THRESHOLD_PCT -> SmcRangeZone.PREMIUM
            rangePct <= DISCOUNT_THRESHOLD_PCT -> SmcRangeZone.DISCOUNT
            else -> SmcRangeZone.EQUILIBRIUM
        }

        return ChartRangePositionSummary(
            swingHigh = swingHigh,
            swingLow = swingLow,
            refPrice = refPrice,
            rangePct = rangePct,
            distFromHighPct = distFromHighPct,
            distFromLowPct = distFromLowPct,
            zone = zone,
            barsUsed = valid.size,
        )
    }

    fun zoneLabel(zone: SmcRangeZone, lang: AppLang): String = when (zone) {
        SmcRangeZone.PREMIUM -> when (lang) {
            AppLang.TH -> "พรีเมียม"
            AppLang.EN -> "PREM"
            AppLang.ZH -> "溢价"
            AppLang.VI -> "CAO"
            AppLang.ID -> "MAHAL"
        }
        SmcRangeZone.EQUILIBRIUM -> when (lang) {
            AppLang.TH -> "สมดุล"
            AppLang.EN -> "EQ"
            AppLang.ZH -> "均衡"
            AppLang.VI -> "CB"
            AppLang.ID -> "TGH"
        }
        SmcRangeZone.DISCOUNT -> when (lang) {
            AppLang.TH -> "ดิสเคานต์"
            AppLang.EN -> "DISC"
            AppLang.ZH -> "折价"
            AppLang.VI -> "THẤP"
            AppLang.ID -> "MURAH"
        }
    }

    fun pillText(summary: ChartRangePositionSummary, lang: AppLang): String {
        val pct = round(summary.rangePct).toInt()
        val hSign = if (summary.distFromHighPct >= 0.0) "+" else "-"
        val lSign = if (summary.distFromLowPct >= 0.0) "+" else "-"
        val hTxt = "$hSign${OrderSpreadCostHelper.formatFixed(abs(summary.distFromHighPct), 1)}%"
        val lTxt = "$lSign${OrderSpreadCostHelper.formatFixed(abs(summary.distFromLowPct), 1)}%"
        return "${zoneLabel(summary.zone, lang)} $pct% · H$hTxt L$lTxt"
    }
}
