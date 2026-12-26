package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.round

enum class RsiRegime {
    OVERBOUGHT,
    BULLISH,
    NEUTRAL,
    BEARISH,
    OVERSOLD,
    UNKNOWN,
}

data class BucketConfluenceItem(
    val factor: Int,
    val label: String,
    val direction: MtfTrendDirection,
    val rsi: Double?,
    val rsiRegime: RsiRegime,
    val barCount: Int,
    val sufficient: Boolean,
)

data class BucketConfluenceSummary(
    val buckets: List<BucketConfluenceItem>,
    val alignedDirection: MtfTrendDirection,
    val bullCount: Int,
    val bearCount: Int,
    val activeBuckets: Int,
)

/**
 * Pure KMP zero-network multi-period confluence helper aggregating the active chart's
 * bars into `1x / 4x / 16x` buckets and computing directional trend (`EMA20/EMA50` via
 * [ChartMtfHelper] when >=20 bars) plus Wilder `RSI(14)` regime.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object ChartBucketConfluenceHelper {
    val BUCKET_FACTORS: List<Int> = listOf(1, 4, 16)
    private const val MIN_SHORT_BARS = 6
    private const val MIN_RSI_BARS = 15

    fun aggregateBuckets(bars: List<MarketBar>, factor: Int): List<MarketBar> {
        val valid = bars.filter {
            it.open.isFinite() && it.open > 0.0 &&
                it.high.isFinite() && it.high > 0.0 &&
                it.low.isFinite() && it.low > 0.0 &&
                it.close.isFinite() && it.close > 0.0
        }
        if (factor <= 1 || valid.isEmpty()) return valid
        val out = ArrayList<MarketBar>((valid.size + factor - 1) / factor)
        var i = 0
        while (i < valid.size) {
            val end = minOf(i + factor, valid.size)
            val first = valid[i]
            val last = valid[end - 1]
            var hi = first.high
            var lo = first.low
            var vol = 0.0
            for (j in i until end) {
                val b = valid[j]
                if (b.high > hi) hi = b.high
                if (b.low < lo) lo = b.low
                if (b.volume.isFinite() && b.volume > 0.0) vol += b.volume
            }
            out.add(
                MarketBar(
                    time = first.time,
                    open = first.open,
                    high = hi,
                    low = lo,
                    close = last.close,
                    volume = vol,
                ),
            )
            i = end
        }
        return out
    }

    fun classifyRsiRegime(rsi: Double?): RsiRegime {
        if (rsi == null || !rsi.isFinite()) return RsiRegime.UNKNOWN
        return when {
            rsi >= 70.0 -> RsiRegime.OVERBOUGHT
            rsi >= 55.0 -> RsiRegime.BULLISH
            rsi <= 30.0 -> RsiRegime.OVERSOLD
            rsi <= 45.0 -> RsiRegime.BEARISH
            else -> RsiRegime.NEUTRAL
        }
    }

    fun evaluate(bars: List<MarketBar>): BucketConfluenceSummary {
        val items = BUCKET_FACTORS.map { factor ->
            val label = "${factor}x"
            val agg = aggregateBuckets(bars, factor)
            val direction: MtfTrendDirection
            val sufficient: Boolean
            when {
                agg.size >= 20 -> {
                    direction = ChartMtfHelper.classifyTrend(label, agg).direction
                    sufficient = true
                }
                agg.size >= MIN_SHORT_BARS -> {
                    val closes = agg.map { it.close }
                    val lastClose = closes.last()
                    val emaLen = minOf(8, agg.size)
                    val fastEma = IndicatorMath.ema(closes, emaLen).lastOrNull()
                    direction = if (fastEma != null && fastEma.isFinite() && fastEma > 0.0) {
                        when {
                            lastClose > fastEma * 1.001 -> MtfTrendDirection.BULL
                            lastClose < fastEma * 0.999 -> MtfTrendDirection.BEAR
                            else -> MtfTrendDirection.NEUTRAL
                        }
                    } else {
                        MtfTrendDirection.NEUTRAL
                    }
                    sufficient = true
                }
                else -> {
                    direction = MtfTrendDirection.NEUTRAL
                    sufficient = false
                }
            }

            val rsiVal = if (agg.size >= MIN_RSI_BARS) {
                val nullableCloses: List<Double?> = agg.map { it.close }
                IndicatorMath.rsi(nullableCloses, 14).lastOrNull()?.takeIf { it.isFinite() }
            } else {
                null
            }

            BucketConfluenceItem(
                factor = factor,
                label = label,
                direction = direction,
                rsi = rsiVal,
                rsiRegime = classifyRsiRegime(rsiVal),
                barCount = agg.size,
                sufficient = sufficient,
            )
        }

        val active = items.count { it.sufficient }
        val bull = items.count { it.sufficient && it.direction == MtfTrendDirection.BULL }
        val bear = items.count { it.sufficient && it.direction == MtfTrendDirection.BEAR }
        val aligned = when {
            active >= 2 && bull >= 2 && bear == 0 -> MtfTrendDirection.BULL
            active >= 2 && bear >= 2 && bull == 0 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }

        return BucketConfluenceSummary(
            buckets = items,
            alignedDirection = aligned,
            bullCount = bull,
            bearCount = bear,
            activeBuckets = active,
        )
    }

    fun formatRsiShort(rsi: Double?): String {
        if (rsi == null || !rsi.isFinite()) return "—"
        return round(rsi).toInt().toString()
    }

    fun headerLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "คลื่น"
        AppLang.EN -> "FLOW"
        AppLang.ZH -> "波段"
        AppLang.VI -> "NHỊP"
        AppLang.ID -> "ARUS"
    }

    fun alignedLabel(summary: BucketConfluenceSummary, lang: AppLang): String = when (summary.alignedDirection) {
        MtfTrendDirection.BULL -> when (lang) {
            AppLang.TH -> "ขาขึ้น ${summary.bullCount}/${summary.activeBuckets}"
            AppLang.EN -> "Bull ${summary.bullCount}/${summary.activeBuckets}"
            AppLang.ZH -> "看涨 ${summary.bullCount}/${summary.activeBuckets}"
            AppLang.VI -> "Tăng ${summary.bullCount}/${summary.activeBuckets}"
            AppLang.ID -> "Naik ${summary.bullCount}/${summary.activeBuckets}"
        }
        MtfTrendDirection.BEAR -> when (lang) {
            AppLang.TH -> "ขาลง ${summary.bearCount}/${summary.activeBuckets}"
            AppLang.EN -> "Bear ${summary.bearCount}/${summary.activeBuckets}"
            AppLang.ZH -> "看跌 ${summary.bearCount}/${summary.activeBuckets}"
            AppLang.VI -> "Giảm ${summary.bearCount}/${summary.activeBuckets}"
            AppLang.ID -> "Turun ${summary.bearCount}/${summary.activeBuckets}"
        }
        MtfTrendDirection.NEUTRAL -> when (lang) {
            AppLang.TH -> "สลับทาง"
            AppLang.EN -> "Mixed"
            AppLang.ZH -> "震荡"
            AppLang.VI -> "Hỗn hợp"
            AppLang.ID -> "Campur"
        }
    }

    fun regimeLabel(regime: RsiRegime, lang: AppLang): String = when (regime) {
        RsiRegime.OVERBOUGHT -> when (lang) {
            AppLang.TH -> "ซื้อเกิน"
            AppLang.EN -> "OB"
            AppLang.ZH -> "超买"
            AppLang.VI -> "Quá mua"
            AppLang.ID -> "Jenuh+"
        }
        RsiRegime.OVERSOLD -> when (lang) {
            AppLang.TH -> "ขายเกิน"
            AppLang.EN -> "OS"
            AppLang.ZH -> "超卖"
            AppLang.VI -> "Quá bán"
            AppLang.ID -> "Jenuh-"
        }
        RsiRegime.BULLISH -> when (lang) {
            AppLang.TH -> "แรงซื้อ"
            AppLang.EN -> "BULL"
            AppLang.ZH -> "偏强"
            AppLang.VI -> "Khỏe"
            AppLang.ID -> "Kuat"
        }
        RsiRegime.BEARISH -> when (lang) {
            AppLang.TH -> "แรงขาย"
            AppLang.EN -> "BEAR"
            AppLang.ZH -> "偏弱"
            AppLang.VI -> "Yếu"
            AppLang.ID -> "Lemah"
        }
        RsiRegime.NEUTRAL -> when (lang) {
            AppLang.TH -> "กลาง"
            AppLang.EN -> "MID"
            AppLang.ZH -> "中性"
            AppLang.VI -> "Trung"
            AppLang.ID -> "Netral"
        }
        RsiRegime.UNKNOWN -> "—"
    }
}
