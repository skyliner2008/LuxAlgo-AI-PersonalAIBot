package com.personalaibot.trading.indicators

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlinx.serialization.Serializable
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

enum class IndicatorCategory(val id: String) {
    TREND("trend"),
    MOMENTUM("momentum"),
    VOLUME("volume"),
    SMC("smc"),
    PINE("pine"),
}

enum class IndicatorPlacement {
    OVERLAY,
    SUBPANE,
}

data class IndicatorDefinition(
    val id: String,
    val name: String,
    val shortName: String,
    val category: IndicatorCategory,
    val placement: IndicatorPlacement,
    val descriptionTh: String,
    val descriptionEn: String,
    val descriptionZh: String = descriptionEn,
    val descriptionVi: String = descriptionEn,
    val descriptionId: String = descriptionEn,
    val accentHex: Long,
    val isCustomPine: Boolean = false,
) {
    fun descriptionFor(lang: AppLang): String = when (lang) {
        AppLang.TH -> descriptionTh
        AppLang.EN -> descriptionEn
        AppLang.ZH -> descriptionZh
        AppLang.VI -> descriptionVi
        AppLang.ID -> descriptionId
    }
}

@Serializable
data class CustomPineScript(
    val id: String,
    val name: String,
    val fileName: String,
    val source: String,
    val overlay: Boolean = true,
    val addedAt: Long = 0L,
)

data class OverlayLineSeries(
    val id: String,
    val label: String,
    val values: List<Double?>,
    val colorHex: Long,
    val strokeWidthDp: Float = 1.6f,
    val dashed: Boolean = false,
    val isDots: Boolean = false,
    val perBarColors: List<Long?>? = null,
)

data class OverlayBandFill(
    val id: String,
    val upper: List<Double?>,
    val lower: List<Double?>,
    val fillHex: Long,
    val bearFillHex: Long? = null, // When non-null, fill bearFillHex where upper < lower (e.g., Ichimoku Kumo)
)

data class OverlayBoxZone(
    val id: String,
    val startIndex: Int,
    val endIndex: Int, // -1 means extend to right edge
    val topPrice: Double,
    val bottomPrice: Double,
    val fillHex: Long,
    val borderHex: Long,
    val label: String = "",
    val labelColorHex: Long = 0xFFE8ECEF,
)

data class OverlayHLine(
    val id: String,
    val startIndex: Int,
    val endIndex: Int, // -1 means extend to right edge
    val price: Double,
    val colorHex: Long,
    val label: String = "",
    val dashed: Boolean = true,
    val strokeWidthDp: Float = 1.2f,
)

data class OverlayMarker(
    val barIndex: Int,
    val price: Double,
    val isAbove: Boolean,
    val text: String,
    val colorHex: Long,
)

data class VpvrBucket(
    val priceLow: Double,
    val priceHigh: Double,
    val bullVolume: Double,
    val bearVolume: Double,
    val isPoc: Boolean = false,
)

data class SubPaneSeries(
    val id: String,
    val label: String,
    val values: List<Double?>,
    val colorHex: Long,
    val isHistogram: Boolean = false,
    val perBarColors: List<Long?>? = null,
    val strokeWidthDp: Float = 1.5f,
)

data class SubPaneModel(
    val indicatorId: String,
    val title: String,
    val series: List<SubPaneSeries>,
    val refLevels: List<Double> = emptyList(),
    val fixedMin: Double? = null,
    val fixedMax: Double? = null,
)

data class ChartIndicatorBundle(
    val lines: List<OverlayLineSeries> = emptyList(),
    val bands: List<OverlayBandFill> = emptyList(),
    val boxes: List<OverlayBoxZone> = emptyList(),
    val hLines: List<OverlayHLine> = emptyList(),
    val markers: List<OverlayMarker> = emptyList(),
    val vpvrBuckets: List<VpvrBucket> = emptyList(),
    val subPanes: List<SubPaneModel> = emptyList(),
    val legendChips: List<Pair<String, Long>> = emptyList(),
)

/**
 * Pure verified mathematical primitives strictly aligned with LuxAlgo Vela's
 * canonical `repos/Vela/src/core/native-indicators/classics/math.ts` implementations.
 */
object IndicatorMath {

    fun sma(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = values[i]
            if (v != null && v.isFinite()) {
                run++
            } else {
                run = 0
            }
            if (run >= len) {
                var sum = 0.0
                for (k in (i - len + 1)..i) sum += values[k]!!
                out[i] = sum / len
            }
        }
        return out
    }

    private fun recursiveAverage(values: List<Double?>, len: Int, alpha: Double): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        var run = 0
        var prev = Double.NaN
        for (i in 0 until n) {
            val x = values[i]
            if (x == null || !x.isFinite()) {
                run = 0
                prev = Double.NaN
                continue
            }
            run++
            if (prev.isFinite()) {
                prev = alpha * x + (1.0 - alpha) * prev
                out[i] = prev
            } else if (run >= len) {
                var sum = 0.0
                for (k in (i - len + 1)..i) sum += values[k]!!
                prev = sum / len
                out[i] = prev
            }
        }
        return out
    }

    /** EMA with alpha = 2 / (len + 1), SMA-seeded on first clean window (matches Vela `ema`). */
    fun ema(values: List<Double?>, len: Int): List<Double?> =
        recursiveAverage(values, len, 2.0 / (len + 1.0))

    /** Wilder's RMA / SMMA with alpha = 1 / len, SMA-seeded (matches Vela `rma`). */
    fun rma(values: List<Double?>, len: Int): List<Double?> =
        recursiveAverage(values, len, 1.0 / len.toDouble())

    /** Population standard deviation over `len` bars with scale normalization to prevent squared overflow (matches Vela `stdev`). */
    fun stdev(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = values[i]
            if (v != null && v.isFinite()) run++ else run = 0
            if (run >= len) {
                var sum = 0.0
                for (k in (i - len + 1)..i) sum += values[k]!!
                val mean = sum / len
                var maxAbsDev = 0.0
                for (k in (i - len + 1)..i) {
                    val ad = abs(values[k]!! - mean)
                    if (ad > maxAbsDev) maxAbsDev = ad
                }
                if (!maxAbsDev.isFinite() || maxAbsDev <= 0.0) {
                    out[i] = 0.0
                } else {
                    var scaledSq = 0.0
                    for (k in (i - len + 1)..i) {
                        val s = (values[k]!! - mean) / maxAbsDev
                        scaledSq += s * s
                    }
                    val res = maxAbsDev * sqrt(scaledSq / len)
                    out[i] = if (res.isFinite()) res else null
                }
            }
        }
        return out
    }

    fun highest(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = values[i]
            if (v != null && v.isFinite()) run++ else run = 0
            if (run >= len) {
                var m = Double.NEGATIVE_INFINITY
                for (k in (i - len + 1)..i) if (values[k]!! > m) m = values[k]!!
                out[i] = m
            }
        }
        return out
    }

    fun lowest(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = values[i]
            if (v != null && v.isFinite()) run++ else run = 0
            if (run >= len) {
                var m = Double.POSITIVE_INFINITY
                for (k in (i - len + 1)..i) if (values[k]!! < m) m = values[k]!!
                out[i] = m
            }
        }
        return out
    }

    fun rollingSum(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = values[i]
            if (v != null && v.isFinite()) run++ else run = 0
            if (run >= len) {
                var s = 0.0
                for (k in (i - len + 1)..i) s += values[k]!!
                out[i] = s
            }
        }
        return out
    }

    fun trueRange(bars: List<MarketBar>): List<Double?> {
        val n = bars.size
        val out = MutableList<Double?>(n) { null }
        for (i in 0 until n) {
            val b = bars[i]
            if (!b.high.isFinite() || !b.low.isFinite()) continue
            if (i == 0) {
                val tr = b.high - b.low
                out[i] = if (tr.isFinite()) tr else null
            } else {
                val pc = bars[i - 1].close
                val tr = if (pc.isFinite()) {
                    max(b.high - b.low, max(abs(b.high - pc), abs(b.low - pc)))
                } else {
                    b.high - b.low
                }
                out[i] = if (tr.isFinite()) tr else null
            }
        }
        return out
    }

    fun atr(bars: List<MarketBar>, len: Int): List<Double?> = rma(trueRange(bars), len)

    /** Wilder RSI (matches Vela `math.ts` `rsi`). */
    fun rsi(closes: List<Double?>, len: Int): List<Double?> {
        val n = closes.size
        val up = MutableList<Double?>(n) { null }
        val dn = MutableList<Double?>(n) { null }
        for (i in 1 until n) {
            val a = closes[i]
            val b = closes[i - 1]
            if (a != null && b != null && a.isFinite() && b.isFinite()) {
                val d = a - b
                up[i] = max(d, 0.0)
                dn[i] = max(-d, 0.0)
            }
        }
        val avgUp = rma(up, len)
        val avgDn = rma(dn, len)
        return List(n) { i ->
            val u = avgUp[i]
            val w = avgDn[i]
            if (u == null || w == null) null
            else if (w == 0.0) 100.0
            else 100.0 - 100.0 / (1.0 + u / w)
        }
    }

    /** MACD (matches Vela `oscillators.ts` `macd`). */
    fun macd(
        closes: List<Double?>,
        fastLen: Int = 12,
        slowLen: Int = 26,
        signalLen: Int = 9,
    ): Triple<List<Double?>, List<Double?>, List<Double?>> {
        val fast = ema(closes, fastLen)
        val slow = ema(closes, slowLen)
        val line = List(closes.size) { i ->
            val f = fast[i]
            val s = slow[i]
            if (f != null && s != null) f - s else null
        }
        val signal = ema(line, signalLen)
        val hist = List(closes.size) { i ->
            val l = line[i]
            val s = signal[i]
            if (l != null && s != null) l - s else null
        }
        return Triple(line, signal, hist)
    }

    /** Slow Stochastic %K / %D (matches Vela `oscillators.ts` `stochastic`). */
    fun stochastic(
        bars: List<MarketBar>,
        kLen: Int = 14,
        kSmooth: Int = 3,
        dLen: Int = 3,
    ): Pair<List<Double?>, List<Double?>> {
        val hh = highest(bars.map { it.high }, kLen)
        val ll = lowest(bars.map { it.low }, kLen)
        val rawK = List(bars.size) { i ->
            val h = hh[i]
            val l = ll[i]
            val c = bars[i].close
            if (h == null || l == null || !c.isFinite()) null
            else if (h == l) 50.0
            else 100.0 * (c - l) / (h - l)
        }
        val k = sma(rawK, kSmooth)
        val d = sma(k, dLen)
        return k to d
    }

    /** Bollinger Bands (matches Vela `bands.ts` `bollinger`). */
    fun bollinger(
        closes: List<Double?>,
        len: Int = 20,
        mult: Double = 2.0,
    ): Triple<List<Double?>, List<Double?>, List<Double?>> {
        val basis = sma(closes, len)
        val dev = stdev(closes, len)
        val safeMult = if (mult.isFinite()) mult else 2.0
        val upper = List(closes.size) { i ->
            val b = basis[i]
            val d = dev[i]
            if (b != null && d != null) b + d * safeMult else null
        }
        val lower = List(closes.size) { i ->
            val b = basis[i]
            val d = dev[i]
            if (b != null && d != null) b - d * safeMult else null
        }
        return Triple(basis, upper, lower)
    }

    /** SuperTrend (matches Vela `bands.ts` `supertrend`). Delegated to [IndicatorMathStudies]. */
    fun supertrend(
        bars: List<MarketBar>,
        atrLen: Int = 10,
        mult: Double = 3.0,
    ): Pair<List<Double?>, List<Double?>> = IndicatorMathStudies.supertrend(bars, atrLen, mult)

    /** Parabolic SAR with 2-bar clamp (matches Vela `overlays.ts` `parabolicSar`). */
    fun parabolicSar(
        bars: List<MarketBar>,
        start: Double = 0.02,
        increment: Double = 0.02,
        maximum: Double = 0.2,
    ): List<Double?> = IndicatorMathStudies.parabolicSar(bars, start, increment, maximum)

    /** Session-anchored VWAP + ±1σ volume-weighted bands (matches Vela `overlays.ts` `vwap`). */
    fun vwap(bars: List<MarketBar>): Triple<List<Double?>, List<Double?>, List<Double?>> =
        IndicatorMathStudies.vwap(bars)

    /** ADX + +DI + −DI (matches Vela `trend.ts` `adx`). */
    fun adx(
        bars: List<MarketBar>,
        diLen: Int = 14,
        adxLen: Int = 14,
    ): Triple<List<Double?>, List<Double?>, List<Double?>> =
        IndicatorMathStudies.adx(bars, diLen, adxLen)

    /** Money Flow Index (matches Vela `volume.ts` `mfi`). */
    fun mfi(bars: List<MarketBar>, len: Int = 14): List<Double?> =
        IndicatorMathStudies.mfi(bars, len)

    /** On-Balance Volume (matches Vela `volume.ts` `obv`). */
    fun obv(bars: List<MarketBar>): List<Double?> =
        IndicatorMathStudies.obv(bars)
}
