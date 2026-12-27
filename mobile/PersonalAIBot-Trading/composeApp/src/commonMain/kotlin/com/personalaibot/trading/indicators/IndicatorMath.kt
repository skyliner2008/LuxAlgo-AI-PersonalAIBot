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
            if (i == 0) {
                out[i] = b.high - b.low
            } else {
                val pc = bars[i - 1].close
                out[i] = max(b.high - b.low, max(abs(b.high - pc), abs(b.low - pc)))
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
            if (a != null && b != null) {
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
            if (h == null || l == null) null
            else if (h == l) 50.0
            else 100.0 * (bars[i].close - l) / (h - l)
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
        val upper = List(closes.size) { i ->
            val b = basis[i]
            val d = dev[i]
            if (b != null && d != null) b + d * mult else null
        }
        val lower = List(closes.size) { i ->
            val b = basis[i]
            val d = dev[i]
            if (b != null && d != null) b - d * mult else null
        }
        return Triple(basis, upper, lower)
    }

    /** SuperTrend (matches Vela `bands.ts` `supertrend`). */
    fun supertrend(
        bars: List<MarketBar>,
        atrLen: Int = 10,
        mult: Double = 3.0,
    ): Pair<List<Double?>, List<Double?>> {
        val n = bars.size
        val range = atr(bars, atrLen)
        val up = MutableList<Double?>(n) { null }
        val down = MutableList<Double?>(n) { null }
        var finalUpper = Double.NaN
        var finalLower = Double.NaN
        var trend = -1
        for (i in 0 until n) {
            val r = range[i] ?: continue
            val b = bars[i]
            val mid = (b.high + b.low) / 2.0
            val basicUpper = mid + mult * r
            val basicLower = mid - mult * r
            val prevUpper = if (finalUpper.isFinite()) finalUpper else basicUpper
            val prevLower = if (finalLower.isFinite()) finalLower else basicLower
            val prevClose = if (i > 0) bars[i - 1].close else b.close
            finalUpper = if (prevClose <= prevUpper) min(basicUpper, prevUpper) else basicUpper
            finalLower = if (prevClose >= prevLower) max(basicLower, prevLower) else basicLower
            trend = when {
                b.close > finalUpper -> 1
                b.close < finalLower -> -1
                else -> trend
            }
            if (trend == 1) up[i] = finalLower else down[i] = finalUpper
        }
        return up to down
    }

    /** Parabolic SAR with 2-bar clamp (matches Vela `overlays.ts` `parabolicSar`). */
    fun parabolicSar(
        bars: List<MarketBar>,
        start: Double = 0.02,
        increment: Double = 0.02,
        maximum: Double = 0.2,
    ): List<Double?> {
        val n = bars.size
        val values = MutableList<Double?>(n) { null }
        if (n < 2) return values
        var long = bars[1].close >= bars[0].close
        var sar = if (long) bars[0].low else bars[0].high
        var ep = if (long) bars[0].high else bars[0].low
        var af = start
        for (i in 1 until n) {
            val b = bars[i]
            sar += af * (ep - sar)
            sar = if (long) {
                min(sar, min(bars[i - 1].low, if (i >= 2) bars[i - 2].low else bars[i - 1].low))
            } else {
                max(sar, max(bars[i - 1].high, if (i >= 2) bars[i - 2].high else bars[i - 1].high))
            }
            val reversed = if (long) b.low < sar else b.high > sar
            if (reversed) {
                long = !long
                sar = ep
                ep = if (long) b.high else b.low
                af = start
            } else if (long && b.high > ep) {
                ep = b.high
                af = min(maximum, af + increment)
            } else if (!long && b.low < ep) {
                ep = b.low
                af = min(maximum, af + increment)
            }
            values[i] = sar
        }
        return values
    }

    /** Session-anchored VWAP + ±1σ volume-weighted bands (matches Vela `overlays.ts` `vwap`). */
    fun vwap(bars: List<MarketBar>): Triple<List<Double?>, List<Double?>, List<Double?>> {
        val dayMs = 86_400_000L
        val n = bars.size
        val mid = MutableList<Double?>(n) { null }
        val upper = MutableList<Double?>(n) { null }
        val lower = MutableList<Double?>(n) { null }
        var lastDay = Long.MIN_VALUE
        var mean = 0.0
        var m2 = 0.0
        var scale = 0.0
        var cumV = 0.0
        for (i in 0 until n) {
            val b = bars[i]
            val dayKey = b.time / dayMs
            if (dayKey != lastDay) {
                lastDay = dayKey
                mean = 0.0
                m2 = 0.0
                scale = 0.0
                cumV = 0.0
            }
            val v = if (b.volume > 0.0 && b.volume.isFinite()) b.volume else 1.0
            val tp = b.low + ((b.high - b.low) + (b.close - b.low)) / 3.0
            val nextV = cumV + v
            if (nextV > 0.0 && nextV.isFinite() && tp.isFinite()) {
                val delta = tp - mean
                mean += (v / nextV) * delta
                val delta2 = tp - mean
                val stepScale = max(abs(delta), abs(delta2))
                if (stepScale > scale && stepScale.isFinite()) {
                    val ratio = if (scale > 0.0) scale / stepScale else 0.0
                    m2 *= ratio * ratio
                    scale = stepScale
                }
                if (scale > 0.0 && scale.isFinite()) {
                    m2 += v * (delta / scale) * (delta2 / scale)
                }
                cumV = nextV
                val sd = if (scale > 0.0 && m2.isFinite()) scale * sqrt(max(0.0, m2 / cumV)) else 0.0
                val upVal = mean + sd
                val loVal = mean - sd
                mid[i] = if (mean.isFinite()) mean else null
                upper[i] = if (upVal.isFinite()) upVal else mid[i]
                lower[i] = if (loVal.isFinite()) loVal else mid[i]
            }
        }
        return Triple(mid, upper, lower)
    }

    /** ADX + +DI + −DI (matches Vela `trend.ts` `adx`). */
    fun adx(
        bars: List<MarketBar>,
        diLen: Int = 14,
        adxLen: Int = 14,
    ): Triple<List<Double?>, List<Double?>, List<Double?>> {
        val n = bars.size
        val plusDm = MutableList<Double?>(n) { null }
        val minusDm = MutableList<Double?>(n) { null }
        for (i in 1 until n) {
            val up = bars[i].high - bars[i - 1].high
            val dn = bars[i - 1].low - bars[i].low
            plusDm[i] = if (up > dn && up > 0.0) up else 0.0
            minusDm[i] = if (dn > up && dn > 0.0) dn else 0.0
        }
        val atrLine = atr(bars, diLen)
        val rmaPlus = rma(plusDm, diLen)
        val rmaMinus = rma(minusDm, diLen)
        val plusDi = List(n) { i ->
            val d = rmaPlus[i]
            val a = atrLine[i]
            if (d == null || a == null) null else if (a == 0.0) 0.0 else 100.0 * d / a
        }
        val minusDi = List(n) { i ->
            val d = rmaMinus[i]
            val a = atrLine[i]
            if (d == null || a == null) null else if (a == 0.0) 0.0 else 100.0 * d / a
        }
        val dx = List(n) { i ->
            val p = plusDi[i]
            val m = minusDi[i]
            if (p == null || m == null) null else if (p + m == 0.0) 0.0 else 100.0 * abs(p - m) / (p + m)
        }
        return Triple(rma(dx, adxLen), plusDi, minusDi)
    }

    /** Money Flow Index (matches Vela `volume.ts` `mfi`). */
    fun mfi(bars: List<MarketBar>, len: Int = 14): List<Double?> {
        val n = bars.size
        val tp = bars.map { (it.high + it.low + it.close) / 3.0 }
        val pos = MutableList<Double?>(n) { null }
        val neg = MutableList<Double?>(n) { null }
        for (i in 1 until n) {
            val v = if (bars[i].volume > 0.0) bars[i].volume else 1.0
            val flow = tp[i] * v
            val d = tp[i] - tp[i - 1]
            pos[i] = if (d > 0.0) flow else 0.0
            neg[i] = if (d < 0.0) flow else 0.0
        }
        val posSum = rollingSum(pos, len)
        val negSum = rollingSum(neg, len)
        return List(n) { i ->
            val p = posSum[i]
            val w = negSum[i]
            if (p == null || w == null || p + w <= 0.0) null else 100.0 * p / (p + w)
        }
    }

    /** On-Balance Volume (matches Vela `volume.ts` `obv`). */
    fun obv(bars: List<MarketBar>): List<Double?> {
        val n = bars.size
        val out = MutableList<Double?>(n) { null }
        var acc = 0.0
        for (i in 0 until n) {
            if (i > 0) {
                val d = bars[i].close - bars[i - 1].close
                val v = if (bars[i].volume > 0.0) bars[i].volume else 0.0
                if (d > 0.0) acc += v else if (d < 0.0) acc -= v
            }
            out[i] = acc
        }
        return out
    }
}
