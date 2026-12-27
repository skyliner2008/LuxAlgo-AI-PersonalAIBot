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

/**
 * Full LuxAlgo Library & Verified On-Device Technical Indicator Engine (24 native studies + Custom `.pine` scripts).
 */
object IndicatorEngine {

    val catalog: List<IndicatorDefinition> = listOf(
        // ── TREND / OVERLAYS (11) ──
        IndicatorDefinition(
            id = "ema-20-50",
            name = "EMA 20 / 50 Ribbon",
            shortName = "EMA 20/50",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้นค่าเฉลี่ยเคลื่อนที่แบบเอ็กซ์โปเนนเชียล 20 และ 50 แท่ง วัดแนวโน้มระยะสั้น-กลาง",
            descriptionEn = "Exponential Moving Averages (20 & 50) for dynamic trend & crossover detection",
            descriptionZh = "20 与 50 周期指数移动平均线，识别动态趋势与金叉/死叉",
            descriptionVi = "Đường trung bình động hàm mũ (20 & 50) theo dõi xu hướng và điểm giao cắt",
            descriptionId = "Exponential Moving Average (20 & 50) untuk deteksi tren dinamis & crossover",
            accentHex = 0xFF38BDF8,
        ),
        IndicatorDefinition(
            id = "ema-200",
            name = "EMA 200 Institutional",
            shortName = "EMA 200",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น EMA 200 มาตรฐานสถาบัน สำหรับแยกเทรนด์หลักขาขึ้นและขาลง",
            descriptionEn = "Institutional 200-period EMA baseline separating bull & bear regimes",
            descriptionZh = "机构级 200 周期 EMA 基准线，区分牛熊主趋势",
            descriptionVi = "Đường EMA 200 chuẩn tổ chức phân tách xu hướng tăng và giảm dài hạn",
            descriptionId = "Garis dasar EMA 200 institusional pemisah rezim bull dan bear",
            accentHex = 0xFFEAB308,
        ),
        IndicatorDefinition(
            id = "sma-50-200",
            name = "SMA 50 / 200 Golden Cross",
            shortName = "SMA 50/200",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น SMA 50 และ 200 ตรวจจับ Golden Cross / Death Cross",
            descriptionEn = "Classic Simple Moving Averages (50 & 200) for Golden/Death Cross",
            descriptionZh = "经典 50 与 200 周期简单移动平均线，捕捉黄金交叉/死亡交叉",
            descriptionVi = "Đường SMA 50 & 200 cổ điển phát hiện Golden Cross / Death Cross",
            descriptionId = "Simple Moving Average klasik (50 & 200) untuk Golden/Death Cross",
            accentHex = 0xFFF97316,
        ),
        IndicatorDefinition(
            id = "bollinger-bands",
            name = "Bollinger Bands (20, 2)",
            shortName = "BB(20,2)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบความผันผวน SMA 20 ± 2 ส่วนเบี่ยงเบนมาตรฐาน พร้อมแรเงา",
            descriptionEn = "20-period SMA ± 2.0 population StdDev volatility envelope",
            descriptionZh = "20 周期 SMA ± 2 倍标准差布林波动通道及阴影填充",
            descriptionVi = "Dải biến động SMA 20 ± 2 độ lệch chuẩn kèm vùng tô mờ",
            descriptionId = "Amplop volatilitas SMA 20 ± 2 simpangan baku dengan arsiran",
            accentHex = 0xFF3B82F6,
        ),
        IndicatorDefinition(
            id = "supertrend",
            name = "SuperTrend (10, 3.0)",
            shortName = "SuperTrend",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น Trailing Stop ตามความผันผวน Wilder ATR เปลี่ยนสีตามทิศทางเทรนด์",
            descriptionEn = "ATR-based ratcheting trailing stop with instant bull/bear flips",
            descriptionZh = "基于 Wilder ATR 的动态追踪止损线，实时切换多空方向",
            descriptionVi = "Đường Trailing Stop theo Wilder ATR tự đổi màu khi đảo chiều xu hướng",
            descriptionId = "Trailing stop dinamis berbasis Wilder ATR dengan sinyal flip bull/bear",
            accentHex = 0xFF10B981,
        ),
        IndicatorDefinition(
            id = "vwap",
            name = "VWAP + ±1σ Bands",
            shortName = "VWAP",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ราคาเฉลี่ยถ่วงน้ำหนักด้วยวอลุ่มรายเซสชัน พร้อมกรอบ ±1σ",
            descriptionEn = "Session-anchored Volume Weighted Average Price with ±1σ bands",
            descriptionZh = "按交易时段锚定的成交量加权平均价及 ±1σ 通道",
            descriptionVi = "Giá trung bình gia quyền khối lượng theo phiên kèm dải ±1σ",
            descriptionId = "Harga rata-rata tertimbang volume per sesi dengan pita ±1σ",
            accentHex = 0xFF22D3EE,
        ),
        IndicatorDefinition(
            id = "parabolic-sar",
            name = "Parabolic SAR",
            shortName = "PSAR",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "จุดกลับตัว Stop and Reverse (0.02 / 0.2) แบบ 2-bar clamp มาตรฐาน Vela",
            descriptionEn = "Stop-and-Reverse dots with Vela's canonical 2-bar clamp",
            descriptionZh = "抛物线转向点（0.02 / 0.2），采用 Vela 标准 2 根 K 线钳位",
            descriptionVi = "Điểm đảo chiều Stop and Reverse (0.02 / 0.2) chuẩn kẹp 2 nến Vela",
            descriptionId = "Titik Stop-and-Reverse (0.02 / 0.2) dengan clamp 2-bar standar Vela",
            accentHex = 0xFFF59E0B,
        ),
        IndicatorDefinition(
            id = "donchian",
            name = "Donchian Channels (20)",
            shortName = "DC(20)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบราคาสูงสุด-ต่ำสุดย้อนหลัง 20 แท่ง สำหรับกลยุทธ์ Breakout",
            descriptionEn = "20-bar highest-high / lowest-low breakout channel with midline",
            descriptionZh = "20 根 K 线高低突破通道及中轨，适用于突破策略",
            descriptionVi = "Kênh phá vỡ đỉnh/đáy cao nhất-thấp nhất 20 nến kèm đường giữa",
            descriptionId = "Kanal breakout tertinggi/terendah 20 bar lengkap dengan garis tengah",
            accentHex = 0xFF6366F1,
        ),
        IndicatorDefinition(
            id = "keltner",
            name = "Keltner Channels (20, 2)",
            shortName = "KC(20,2)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบ EMA 20 ± 2×ATR(10) สำหรับตรวจจับ Squeeze คู่ Bollinger Bands",
            descriptionEn = "EMA 20 ± 2×Wilder ATR(10) channel for volatility squeeze reads",
            descriptionZh = "EMA 20 ± 2×ATR(10) 肯特纳通道，配合布林带识别挤压突破",
            descriptionVi = "Kênh EMA 20 ± 2×ATR(10) nhận diện nén biến động cùng Bollinger Bands",
            descriptionId = "Kanal EMA 20 ± 2×Wilder ATR(10) untuk pembacaan volatility squeeze",
            accentHex = 0xFFA855F7,
        ),
        IndicatorDefinition(
            id = "ichimoku",
            name = "Ichimoku Cloud (9, 26, 52)",
            shortName = "Ichimoku",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เมฆอิชิโมกุ Tenkan / Kijun / Kumo Cloud มองแนวรับ-ต้านและเทรนด์ครบในชุดเดียว",
            descriptionEn = "Tenkan-sen, Kijun-sen, and shaded Senkou A/B Kumo Cloud",
            descriptionZh = "一目均衡表转换线、基准线与 Senkou A/B 云带",
            descriptionVi = "Mây Ichimoku gồm Tenkan, Kijun và vùng mây Kumo xác định hỗ trợ/kháng cự",
            descriptionId = "Awan Ichimoku Tenkan, Kijun, dan Kumo Senkou A/B dalam satu indikator",
            accentHex = 0xFF14B8A6,
        ),
        IndicatorDefinition(
            id = "pivot-points",
            name = "Pivot Points Standard",
            shortName = "Pivots",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "แนวรับ-แนวต้าน Floor Pivot (P, R1, R2, S1, S2) จากเซสชันก่อนหน้า",
            descriptionEn = "Traditional floor pivot levels (P, R1/R2, S1/S2) from prior session",
            descriptionZh = "基于上一时段计算的经典枢轴点支撑阻力位（P, R1/R2, S1/S2）",
            descriptionVi = "Mức hỗ trợ/kháng cự Pivot truyền thống (P, R1/R2, S1/S2) từ phiên trước",
            descriptionId = "Level pivot lantai tradisional (P, R1/R2, S1/S2) dari sesi sebelumnya",
            accentHex = 0xFFFBBF24,
        ),

        // ── SMC & ICT (7 — including User's V15.6!) ──
        IndicatorDefinition(
            id = "smc-mtf-ob-v156",
            name = "SMC & MTF OB Sweeps V15.6",
            shortName = "SMC V15.6",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "อินดิเคเตอร์ Multi-TF 🧱 OB Wall + 🧲 Liquidity Wall + WSS/APS + ⭐4+ & 🎯 Break Magnet (© skyliner_jojo)",
            descriptionEn = "Multi-TF 🧱 OB Walls, 🧲 Liquidity Walls, WSS/APS NetBias, ⭐4+ ⚠ & 🎯 Break Magnet",
            descriptionZh = "多周期 🧱 OB 墙、🧲 流动性墙、WSS/APS 净偏向、⭐4+ 警示与 🎯 突破磁力位",
            descriptionVi = "Đa khung thời gian 🧱 OB Wall, 🧲 Liquidity Wall, WSS/APS, ⭐4+ & 🎯 Break Magnet",
            descriptionId = "Multi-TF 🧱 Dinding OB, 🧲 Likuiditas, WSS/APS NetBias, ⭐4+ & 🎯 Break Magnet",
            accentHex = 0xFF00E5FF,
        ),
        IndicatorDefinition(
            id = "smc-structure",
            name = "SMC Market Structure (BOS/CHoCH)",
            shortName = "BOS/CHoCH",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับการทำลายโครงสร้าง BOS และจุดเปลี่ยนเทรนด์ CHoCH พร้อม Strong/Weak High-Low",
            descriptionEn = "Automatic Break of Structure (BOS), Change of Character (CHoCH) & Swing H/L",
            descriptionZh = "自动识别结构突破（BOS）、特征变化（CHoCH）及强弱高低点",
            descriptionVi = "Tự động phát hiện phá vỡ cấu trúc (BOS), đổi tính chất (CHoCH) & đỉnh/đáy",
            descriptionId = "Deteksi otomatis Break of Structure (BOS), CHoCH & Swing High/Low",
            accentHex = 0xFF00D69F,
        ),
        IndicatorDefinition(
            id = "smc-order-blocks",
            name = "SMC Order Blocks (Bull/Bear)",
            shortName = "Order Blocks",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กล่องโซน Order Block ที่ยังไม่ถูก Mitigation (กรองด้วย ATR Displacement ≥ 1.2×)",
            descriptionEn = "Unmitigated institutional Bull/Bear Order Block boxes (ATR-filtered)",
            descriptionZh = "未回补机构级看涨/看跌订单块区域（经 ATR ≥ 1.2× 过滤）",
            descriptionVi = "Vùng Order Block tổ chức chưa lấp đầy (lọc biến động ATR ≥ 1.2×)",
            descriptionId = "Zona Order Block institusional bull/bear belum termitigasi (filter ATR)",
            accentHex = 0xFF10B981,
        ),
        IndicatorDefinition(
            id = "smc-fvg",
            name = "Fair Value Gaps (FVG / Imbalance)",
            shortName = "FVG",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับช่องว่างราคา 3 แท่ง (Imbalance) ที่ยังไม่ถูกปิด",
            descriptionEn = "3-candle unmitigated Bullish & Bearish Fair Value Gap zones",
            descriptionZh = "三根 K 线未回补的看涨/看跌公允价值缺口（FVG 失衡区）",
            descriptionVi = "Phát hiện vùng mất cân bằng 3 nến (FVG) tăng/giảm chưa được lấp",
            descriptionId = "Zona Fair Value Gap (FVG) 3-candle bullish & bearish belum tertutup",
            accentHex = 0xFF8B5CF6,
        ),
        IndicatorDefinition(
            id = "smc-liquidity",
            name = "Liquidity Sweeps & EQH/EQL",
            shortName = "EQH/EQL",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้นสภาพคล่อง Equal Highs/Lows แบบ 1-bar fractal rejection pivot และจุด Sweep",
            descriptionEn = "1-bar fractal Equal Highs/Lows & resting stop-hunt liquidity walls",
            descriptionZh = "单根 K 线分形等高/等低点（EQH/EQL）流动性池与扫损位置",
            descriptionVi = "Đường thanh khoản Equal Highs/Lows phân hình 1 nến và điểm quét Sweep",
            descriptionId = "Garis likuiditas Equal Highs/Lows fractal 1-bar dan titik sapuan Sweep",
            accentHex = 0xFFF43F5E,
        ),
        IndicatorDefinition(
            id = "smc-pd-zones",
            name = "Premium / Discount Zones",
            shortName = "P/D Zones",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "แบ่งโซนแพง (Premium) · สมดุล 50% (EQ) · โซนถูก (Discount) ของช่วงสวิงล่าสุด",
            descriptionEn = "Shaded Premium, Equilibrium (50%) & Discount dealing range",
            descriptionZh = "最近波段溢价区（Premium）、50% 均衡位（EQ）与折价区（Discount）",
            descriptionVi = "Phân vùng Đắt (Premium), Cân bằng 50% (EQ) và Rẻ (Discount) của nhịp giá",
            descriptionId = "Rentang area Premium, Equilibrium (50%), dan Discount dari swing terbaru",
            accentHex = 0xFFEC4899,
        ),
        IndicatorDefinition(
            id = "pa-patterns",
            name = "Price Action & Sweeps",
            shortName = "PA/Sweep",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับแท่งเทียนกลับตัว Engulfing, Pin-Bar และ Liquidity Sweep แบบปฏิเสธไส้",
            descriptionEn = "Engulfing, Pin-Bar rejection & swing Liquidity Sweep wick-reversal signals",
            descriptionZh = "识别吞没形态（Engulfing）、Pin-Bar 长影线拒绝与流动性扫损（Sweep）信号",
            descriptionVi = "Phát hiện nến nhấn chìm Engulfing, Pin-Bar từ chối giá & quét thanh khoản Sweep",
            descriptionId = "Deteksi sinyal reversal Engulfing, Pin-Bar rejection & sapuan Liquidity Sweep",
            accentHex = 0xFFF59E0B,
        ),

        // ── MOMENTUM / OSCILLATORS SUB-PANES (5) ──
        IndicatorDefinition(
            id = "rsi-14",
            name = "RSI (14) — Wilder",
            shortName = "RSI(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "ดัชนีกำลังสัมพัทธ์แบบ Wilder RMA พร้อมเส้น Overbought 70 / Oversold 30",
            descriptionEn = "Wilder-smoothed Relative Strength Index with 70/50/30 levels",
            descriptionZh = "Wilder 平滑相对强弱指数，标注 70/50/30 超买超卖阈值",
            descriptionVi = "Chỉ số sức mạnh tương đối Wilder RMA với ngưỡng 70 / 50 / 30",
            descriptionId = "Relative Strength Index metode Wilder RMA dengan level 70/50/30",
            accentHex = 0xFFA78BFA,
        ),
        IndicatorDefinition(
            id = "macd",
            name = "MACD (12, 26, 9)",
            shortName = "MACD",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "เส้น MACD, Signal และ Histogram 4 สีวัดแรงส่งโมเมนตัม",
            descriptionEn = "12/26/9 MACD line, Signal line & 4-state momentum histogram",
            descriptionZh = "12/26/9 MACD 线、信号线及四态动能柱状图",
            descriptionVi = "Đường MACD 12/26/9, Signal và biểu đồ động lượng 4 trạng thái màu",
            descriptionId = "Garis MACD 12/26/9, Signal, dan histogram momentum 4 warna",
            accentHex = 0xFF38BDF8,
        ),
        IndicatorDefinition(
            id = "stochastic",
            name = "Stochastic (14, 3, 3)",
            shortName = "Stoch",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "Slow Stochastic %K / %D พร้อมโซน 80 / 20 ตรวจจับจังหวะกลับตัว",
            descriptionEn = "Slow Stochastic %K & %D lines with 80/20 threshold levels",
            descriptionZh = "慢速随机指标 %K / %D 线及 80/20 反转阈值区",
            descriptionVi = "Chỉ báo Stochastic chậm %K / %D kèm vùng quá mua/quá bán 80/20",
            descriptionId = "Garis Slow Stochastic %K & %D dengan level batas jenuh 80/20",
            accentHex = 0xFFF59E0B,
        ),
        IndicatorDefinition(
            id = "atr-14",
            name = "ATR (14) Volatility",
            shortName = "ATR(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "ค่าเฉลี่ยช่วงแกว่งจริงแบบ Wilder สำหรับตั้ง Stop Loss และวัดความผันผวน",
            descriptionEn = "Wilder Average True Range volatility readout for stop sizing",
            descriptionZh = "Wilder 平均真实波幅（ATR），用于衡量波动率与止损间距",
            descriptionVi = "Biên độ dao động thực trung bình Wilder ATR hỗ trợ đặt Stop Loss",
            descriptionId = "Average True Range Wilder untuk mengukur volatilitas & ukuran Stop Loss",
            accentHex = 0xFFFB7185,
        ),
        IndicatorDefinition(
            id = "adx-14",
            name = "ADX (14) +DI / −DI",
            shortName = "ADX(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "วัดความแรงเทรนด์ ADX พร้อมเส้น +DI / −DI และเส้นเกณฑ์ 25",
            descriptionEn = "Wilder ADX trend strength with +DI, −DI and key 25 threshold",
            descriptionZh = "Wilder ADX 趋势强度指标，含 +DI / −DI 线与 25 关键阈值",
            descriptionVi = "Đo độ mạnh xu hướng ADX kèm đường +DI / −DI và mốc tham chiếu 25",
            descriptionId = "Kekuatan tren Wilder ADX lengkap dengan +DI, −DI, dan ambang batas 25",
            accentHex = 0xFF34D399,
        ),

        // ── VOLUME & ORDERFLOW (4) ──
        IndicatorDefinition(
            id = "volume",
            name = "Volume Histogram + MA(20)",
            shortName = "Vol",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "แท่งปริมาณการซื้อขายแยกสีเขียว/แดง พร้อมเส้นค่าเฉลี่ย SMA 20",
            descriptionEn = "Directional volume bars with 20-bar Simple Moving Average",
            descriptionZh = "多空配色成交量柱状图及 20 周期均量线",
            descriptionVi = "Cột khối lượng giao dịch xanh/đỏ kèm đường trung bình SMA 20",
            descriptionId = "Batang volume hijau/merah searah harga dengan rata-rata SMA 20",
            accentHex = 0xFF2DD4BF,
        ),
        IndicatorDefinition(
            id = "vpvr",
            name = "Volume Profile Visible Range (VPVR)",
            shortName = "VPVR",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กราฟวอลุ่มตามระดับราคาด้านขวาของกราฟ พร้อมเส้น Point of Control (POC)",
            descriptionEn = "Horizontal visible-range volume profile with Point of Control (POC)",
            descriptionZh = "可视范围成交量分布图及控制点（POC）价位线",
            descriptionVi = "Biểu đồ phân bố khối lượng theo mức giá kèm đường Point of Control (POC)",
            descriptionId = "Profil volume rentang terlihat horizontal beserta garis Point of Control (POC)",
            accentHex = 0xFF06B6D4,
        ),
        IndicatorDefinition(
            id = "mfi-14",
            name = "Money Flow Index (14)",
            shortName = "MFI(14)",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "RSI ถ่วงน้ำหนักด้วยวอลุ่ม (Volume-Weighted RSI) พร้อมเส้น 80/20",
            descriptionEn = "Volume-weighted RSI measuring buying/selling money flow (80/20)",
            descriptionZh = "成交量加权 RSI 资金流量指标，标注 80/20 阈值",
            descriptionVi = "Chỉ số dòng tiền RSI gia quyền khối lượng với ngưỡng 80/20",
            descriptionId = "Indeks arus uang berbasis RSI tertimbang volume dengan level 80/20",
            accentHex = 0xFF60A5FA,
        ),
        IndicatorDefinition(
            id = "obv",
            name = "On-Balance Volume (OBV)",
            shortName = "OBV",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "วอลุ่มสะสมแยกทิศทางปิดแท่ง สำหรับจับ Divergence สะสม/กระจายของรายใหญ่",
            descriptionEn = "Cumulative directional volume flow for accumulation/distribution reads",
            descriptionZh = "能量潮累计成交量指标，捕捉主力吸筹/派发背离",
            descriptionVi = "Khối lượng cân bằng tích lũy phát hiện phân kỳ gom/phân phối",
            descriptionId = "Arus volume kumulatif terarah untuk membaca divergensi akumulasi/distribusi",
            accentHex = 0xFF818CF8,
        ),
    ) + VelaClassicCatalog.definitions

    data class IndicatorCacheKey(
        val symbol: String,
        val timeframe: String,
        val barCount: Int,
        val firstBarTime: Long,
        val lastBarTime: Long,
        val lastBarClose: Double,
        val lastBarHigh: Double,
        val lastBarLow: Double,
        val lastBarVolume: Double,
        val activeIdsKey: String,
        val customScriptsHash: Int,
    )

    data class IndicatorCacheStats(
        val size: Int,
        val hits: Long,
        val misses: Long,
    )

    private const val MAX_BUNDLE_CACHE_ENTRIES = 12
    private val bundleCache = mutableListOf<Pair<IndicatorCacheKey, ChartIndicatorBundle>>()
    private var bundleCacheHits: Long = 0L
    private var bundleCacheMisses: Long = 0L

    fun buildCacheKey(
        symbol: String,
        timeframe: String,
        bars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): IndicatorCacheKey {
        val first = bars.firstOrNull()
        val last = bars.lastOrNull()
        val sortedIds = if (activeIds.isEmpty()) "" else activeIds.sorted().joinToString(",")
        var scriptsHash = 1
        for (s in customPineScripts) {
            if (s.id in activeIds) {
                scriptsHash = 31 * scriptsHash + s.id.hashCode()
                scriptsHash = 31 * scriptsHash + s.source.hashCode()
                scriptsHash = 31 * scriptsHash + s.overlay.hashCode()
            }
        }
        return IndicatorCacheKey(
            symbol = symbol.trim().uppercase(),
            timeframe = timeframe.trim().lowercase(),
            barCount = bars.size,
            firstBarTime = first?.time ?: 0L,
            lastBarTime = last?.time ?: 0L,
            lastBarClose = last?.close ?: 0.0,
            lastBarHigh = last?.high ?: 0.0,
            lastBarLow = last?.low ?: 0.0,
            lastBarVolume = last?.volume ?: 0.0,
            activeIdsKey = sortedIds,
            customScriptsHash = scriptsHash,
        )
    }

    /**
     * Pure KMP LRU-memoized wrapper around `computeBundle`.
     * Prevents recomputing heavy overlays (SMC V15.6, Ichimoku, VPVR, Bollinger) across
     * pan/zoom/crosshair gestures, screen navigation, and recent symbol/timeframe switches.
     */
    fun computeBundleCached(
        symbol: String,
        timeframe: String,
        bars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): ChartIndicatorBundle {
        if (bars.size < 5 || activeIds.isEmpty()) return ChartIndicatorBundle()
        val key = buildCacheKey(symbol, timeframe, bars, activeIds, customPineScripts)
        val hitIdx = bundleCache.indexOfFirst { it.first == key }
        if (hitIdx >= 0) {
            bundleCacheHits += 1L
            val entry = bundleCache.removeAt(hitIdx)
            bundleCache.add(entry)
            return entry.second
        }
        bundleCacheMisses += 1L
        val computed = computeBundle(bars, activeIds, customPineScripts)
        bundleCache.add(key to computed)
        if (bundleCache.size > MAX_BUNDLE_CACHE_ENTRIES) {
            bundleCache.removeAt(0)
        }
        return computed
    }

    fun clearBundleCache() {
        bundleCache.clear()
        bundleCacheHits = 0L
        bundleCacheMisses = 0L
    }

    fun bundleCacheStats(): IndicatorCacheStats = IndicatorCacheStats(
        size = bundleCache.size,
        hits = bundleCacheHits,
        misses = bundleCacheMisses,
    )

    private fun sanitizeBarsForIndicators(rawBars: List<MarketBar>): List<MarketBar> {
        var needsClean = false
        for (i in rawBars.indices) {
            val b = rawBars[i]
            if (
                !b.open.isFinite() ||
                !b.high.isFinite() ||
                !b.low.isFinite() ||
                !b.close.isFinite() ||
                !b.volume.isFinite() ||
                b.high < b.low ||
                b.volume < 0.0
            ) {
                needsClean = true
                break
            }
        }
        if (!needsClean) return rawBars

        val firstFiniteClose = rawBars.firstOrNull { it.close.isFinite() }?.close
            ?: rawBars.firstOrNull { it.open.isFinite() }?.open
            ?: return emptyList()
        var lastClose = firstFiniteClose
        val out = ArrayList<MarketBar>(rawBars.size)
        for (i in rawBars.indices) {
            val b = rawBars[i]
            val c = if (b.close.isFinite()) b.close else lastClose
            val o = if (b.open.isFinite()) b.open else c
            val rawH = if (b.high.isFinite()) b.high else max(o, c)
            val rawL = if (b.low.isFinite()) b.low else min(o, c)
            val h = max(max(o, c), max(rawH, rawL))
            val l = min(min(o, c), min(rawH, rawL))
            val v = if (b.volume.isFinite() && b.volume >= 0.0) b.volume else 0.0
            lastClose = c
            out.add(MarketBar(time = b.time, open = o, high = h, low = l, close = c, volume = v))
        }
        return out
    }

    fun computeBundle(
        rawBars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): ChartIndicatorBundle {
        if (rawBars.size < 5 || activeIds.isEmpty()) return ChartIndicatorBundle()
        val bars = sanitizeBarsForIndicators(rawBars)
        if (bars.size < 5) return ChartIndicatorBundle()

        val n = bars.size
        val closes = ArrayList<Double>(n)
        val highs = ArrayList<Double>(n)
        val lows = ArrayList<Double>(n)
        for (i in 0 until n) {
            val b = bars[i]
            closes.add(b.close)
            highs.add(b.high)
            lows.add(b.low)
        }

        val lines = mutableListOf<OverlayLineSeries>()
        val bands = mutableListOf<OverlayBandFill>()
        val boxes = mutableListOf<OverlayBoxZone>()
        val hLines = mutableListOf<OverlayHLine>()
        val markers = mutableListOf<OverlayMarker>()
        var vpvrBuckets: List<VpvrBucket> = emptyList()
        val subPanes = mutableListOf<SubPaneModel>()
        val legend = mutableListOf<Pair<String, Long>>()

        if ("ema-20-50" in activeIds) {
            lines += OverlayLineSeries("ema20", "EMA 20", IndicatorMath.ema(closes, 20), 0xFF38BDF8, 1.6f)
            lines += OverlayLineSeries("ema50", "EMA 50", IndicatorMath.ema(closes, 50), 0xFFF59E0B, 1.5f)
            legend += "EMA 20/50" to 0xFF38BDF8
        }
        if ("ema-200" in activeIds) {
            lines += OverlayLineSeries("ema200", "EMA 200", IndicatorMath.ema(closes, min(200, max(20, bars.size - 1))), 0xFFEAB308, 1.9f)
            legend += "EMA 200" to 0xFFEAB308
        }
        if ("sma-50-200" in activeIds) {
            lines += OverlayLineSeries("sma50", "SMA 50", IndicatorMath.sma(closes, 50), 0xFFF97316, 1.5f)
            lines += OverlayLineSeries("sma200", "SMA 200", IndicatorMath.sma(closes, min(200, max(20, bars.size - 1))), 0xFFEC4899, 1.6f)
            legend += "SMA 50/200" to 0xFFF97316
        }
        if ("bollinger-bands" in activeIds) {
            val (basis, up, lo) = IndicatorMath.bollinger(closes, 20, 2.0)
            lines += OverlayLineSeries("bb-basis", "BB Basis", basis, 0xFFF59E0B, 1.2f, dashed = true)
            lines += OverlayLineSeries("bb-up", "BB Upper", up, 0xFF3B82F6, 1.3f)
            lines += OverlayLineSeries("bb-lo", "BB Lower", lo, 0xFF3B82F6, 1.3f)
            bands += OverlayBandFill("bb-fill", up, lo, 0x1F3B82F6L)
            legend += "BB(20,2)" to 0xFF3B82F6
        }
        if ("supertrend" in activeIds) {
            val (up, dn) = IndicatorMath.supertrend(bars, 10, 3.0)
            lines += OverlayLineSeries("st-up", "ST Bull", up, 0xFF00D69F, 2.0f)
            lines += OverlayLineSeries("st-dn", "ST Bear", dn, 0xFFFF5252, 2.0f)
            legend += "SuperTrend" to 0xFF00D69F
        }
        if ("vwap" in activeIds) {
            val (mid, up, lo) = IndicatorMath.vwap(bars)
            lines += OverlayLineSeries("vwap-mid", "VWAP", mid, 0xFF22D3EE, 1.8f)
            lines += OverlayLineSeries("vwap-up", "VWAP +1σ", up, 0x88FF5252, 1.0f, dashed = true)
            lines += OverlayLineSeries("vwap-lo", "VWAP -1σ", lo, 0x8800D69F, 1.0f, dashed = true)
            bands += OverlayBandFill("vwap-fill", up, lo, 0x1422D3EEL)
            legend += "VWAP" to 0xFF22D3EE
        }
        if ("parabolic-sar" in activeIds) {
            val sar = IndicatorMath.parabolicSar(bars, 0.02, 0.02, 0.2)
            val cols = sar.mapIndexed { i, v ->
                if (v == null) null else if (v < bars[i].close) 0xFF00D69F else 0xFFFF5252
            }
            lines += OverlayLineSeries("psar", "PSAR", sar, 0xFFF59E0B, isDots = true, perBarColors = cols)
            legend += "PSAR" to 0xFFF59E0B
        }
        if ("donchian" in activeIds) {
            val up = IndicatorMath.highest(highs, 20)
            val lo = IndicatorMath.lowest(lows, 20)
            val mid = List(bars.size) { i ->
                val u = up[i]; val l = lo[i]
                if (u != null && l != null) (u + l) / 2.0 else null
            }
            lines += OverlayLineSeries("dc-up", "DC Upper", up, 0xFFFF5252, 1.3f)
            lines += OverlayLineSeries("dc-mid", "DC Mid", mid, 0xFF94A3B8, 1.0f, dashed = true)
            lines += OverlayLineSeries("dc-lo", "DC Lower", lo, 0xFF00D69F, 1.3f)
            bands += OverlayBandFill("dc-fill", up, lo, 0x146366F1L)
            legend += "DC(20)" to 0xFF6366F1
        }
        if ("keltner" in activeIds) {
            val basis = IndicatorMath.ema(closes, 20)
            val a = IndicatorMath.atr(bars, 10)
            val up = List(bars.size) { i ->
                val b = basis[i]; val r = a[i]
                if (b != null && r != null) b + 2.0 * r else null
            }
            val lo = List(bars.size) { i ->
                val b = basis[i]; val r = a[i]
                if (b != null && r != null) b - 2.0 * r else null
            }
            lines += OverlayLineSeries("kc-basis", "KC Basis", basis, 0xFFA855F7, 1.2f, dashed = true)
            lines += OverlayLineSeries("kc-up", "KC Upper", up, 0xFFC084FC, 1.3f)
            lines += OverlayLineSeries("kc-lo", "KC Lower", lo, 0xFFC084FC, 1.3f)
            bands += OverlayBandFill("kc-fill", up, lo, 0x16A855F7L)
            legend += "KC(20,2)" to 0xFFA855F7
        }
        if ("ichimoku" in activeIds) {
            val h9 = IndicatorMath.highest(highs, 9)
            val l9 = IndicatorMath.lowest(lows, 9)
            val tenkan = List(bars.size) { i -> if (h9[i] != null && l9[i] != null) (h9[i]!! + l9[i]!!) / 2.0 else null }
            val h26 = IndicatorMath.highest(highs, 26)
            val l26 = IndicatorMath.lowest(lows, 26)
            val kijun = List(bars.size) { i -> if (h26[i] != null && l26[i] != null) (h26[i]!! + l26[i]!!) / 2.0 else null }
            val h52 = IndicatorMath.highest(highs, 52)
            val l52 = IndicatorMath.lowest(lows, 52)
            val spanA = List(bars.size) { i -> if (tenkan[i] != null && kijun[i] != null) (tenkan[i]!! + kijun[i]!!) / 2.0 else null }
            val spanB = List(bars.size) { i -> if (h52[i] != null && l52[i] != null) (h52[i]!! + l52[i]!!) / 2.0 else null }
            lines += OverlayLineSeries("ichi-tenkan", "Tenkan", tenkan, 0xFF38BDF8, 1.3f)
            lines += OverlayLineSeries("ichi-kijun", "Kijun", kijun, 0xFFF43F5E, 1.4f)
            lines += OverlayLineSeries("ichi-a", "Span A", spanA, 0x9910B981, 1.0f)
            lines += OverlayLineSeries("ichi-b", "Span B", spanB, 0x99F43F5E, 1.0f)
            bands += OverlayBandFill("ichi-kumo", spanA, spanB, 0x2410B981L, bearFillHex = 0x24F43F5EL)
            legend += "Ichimoku" to 0xFF14B8A6
        }
        if ("pivot-points" in activeIds) {
            computePivotPoints(bars, hLines)
            legend += "Pivots" to 0xFFFBBF24
        }
        if ("vpvr" in activeIds) {
            vpvrBuckets = computeVpvr(bars, 24)
            legend += "VPVR" to 0xFF06B6D4
        }

        // ── SMC & ICT OVERLAYS ──
        if ("smc-structure" in activeIds) {
            computeSmcStructure(bars, hLines, markers)
            legend += "BOS/CHoCH" to 0xFF00D69F
        }
        if ("smc-order-blocks" in activeIds) {
            computeSmcOrderBlocks(bars, boxes)
            legend += "Order Blocks" to 0xFF10B981
        }
        if ("smc-fvg" in activeIds) {
            computeSmcFvg(bars, boxes)
            legend += "FVG" to 0xFF8B5CF6
        }
        if ("smc-liquidity" in activeIds) {
            computeSmcLiquidity(bars, hLines, markers)
            legend += "EQH/EQL" to 0xFFF43F5E
        }
        if ("smc-pd-zones" in activeIds) {
            computeSmcPremiumDiscount(bars, boxes, hLines)
            legend += "P/D Zones" to 0xFFEC4899
        }
        if ("smc-mtf-ob-v156" in activeIds) {
            computeSmcMtfV156(bars, boxes, hLines, markers)
            legend += "SMC V15.6" to 0xFF00E5FF
        }
        if ("pa-patterns" in activeIds) {
            computePriceActionPatterns(bars, markers)
            legend += "PA/Sweep" to 0xFFF59E0B
        }

        // ── SUB-PANES (OSCILLATORS & VOLUME) ──
        if ("volume" in activeIds) {
            val volVals = bars.map { it.volume }
            val volSma = IndicatorMath.sma(volVals, 20)
            val volCols = bars.map { if (it.close >= it.open) 0xAA00D69F else 0xAAFF5252 }
            subPanes += SubPaneModel(
                indicatorId = "volume",
                title = "Volume (SMA 20)",
                series = listOf(
                    SubPaneSeries("vol-bars", "Vol", volVals, 0xFF2DD4BF, isHistogram = true, perBarColors = volCols),
                    SubPaneSeries("vol-ma", "MA 20", volSma, 0xFFF59E0B, strokeWidthDp = 1.2f),
                ),
                fixedMin = 0.0,
            )
            legend += "Vol" to 0xFF2DD4BF
        }
        if ("rsi-14" in activeIds) {
            val r = IndicatorMath.rsi(closes, 14)
            subPanes += SubPaneModel(
                indicatorId = "rsi-14",
                title = "RSI (14)",
                series = listOf(SubPaneSeries("rsi", "RSI", r, 0xFFA78BFA, strokeWidthDp = 1.7f)),
                refLevels = listOf(70.0, 50.0, 30.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "RSI(14)" to 0xFFA78BFA
        }
        if ("macd" in activeIds) {
            val (line, sig, hist) = IndicatorMath.macd(closes, 12, 26, 9)
            val histCols = hist.mapIndexed { i, v ->
                if (v == null) null
                else {
                    val prev = if (i > 0) hist[i - 1] ?: 0.0 else 0.0
                    when {
                        v >= 0.0 && v >= prev -> 0xDD00D69F
                        v >= 0.0 -> 0x7700D69FL
                        v < prev -> 0xDDFF5252L
                        else -> 0x77FF5252L
                    }
                }
            }
            subPanes += SubPaneModel(
                indicatorId = "macd",
                title = "MACD (12, 26, 9)",
                series = listOf(
                    SubPaneSeries("macd-hist", "Hist", hist, 0xFF00D69F, isHistogram = true, perBarColors = histCols),
                    SubPaneSeries("macd-line", "MACD", line, 0xFF38BDF8, strokeWidthDp = 1.5f),
                    SubPaneSeries("macd-sig", "Signal", sig, 0xFFF59E0B, strokeWidthDp = 1.3f),
                ),
                refLevels = listOf(0.0),
            )
            legend += "MACD" to 0xFF38BDF8
        }
        if ("stochastic" in activeIds) {
            val (k, d) = IndicatorMath.stochastic(bars, 14, 3, 3)
            subPanes += SubPaneModel(
                indicatorId = "stochastic",
                title = "Stoch (14, 3, 3)",
                series = listOf(
                    SubPaneSeries("stoch-k", "%K", k, 0xFF38BDF8, strokeWidthDp = 1.5f),
                    SubPaneSeries("stoch-d", "%D", d, 0xFFF59E0B, strokeWidthDp = 1.3f),
                ),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "Stoch" to 0xFFF59E0B
        }
        if ("atr-14" in activeIds) {
            val a = IndicatorMath.atr(bars, 14)
            subPanes += SubPaneModel(
                indicatorId = "atr-14",
                title = "ATR (14)",
                series = listOf(SubPaneSeries("atr", "ATR", a, 0xFFFB7185, strokeWidthDp = 1.6f)),
            )
            legend += "ATR(14)" to 0xFFFB7185
        }
        if ("adx-14" in activeIds) {
            val (adxLine, plusDi, minusDi) = IndicatorMath.adx(bars, 14, 14)
            subPanes += SubPaneModel(
                indicatorId = "adx-14",
                title = "ADX (14) +DI / −DI",
                series = listOf(
                    SubPaneSeries("adx-plus", "+DI", plusDi, 0xAA00D69F, strokeWidthDp = 1.2f),
                    SubPaneSeries("adx-minus", "-DI", minusDi, 0xAAFF5252, strokeWidthDp = 1.2f),
                    SubPaneSeries("adx-main", "ADX", adxLine, 0xFFE2E8F0, strokeWidthDp = 1.8f),
                ),
                refLevels = listOf(25.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "ADX(14)" to 0xFF34D399
        }
        if ("mfi-14" in activeIds) {
            val m = IndicatorMath.mfi(bars, 14)
            subPanes += SubPaneModel(
                indicatorId = "mfi-14",
                title = "MFI (14)",
                series = listOf(SubPaneSeries("mfi", "MFI", m, 0xFF60A5FA, strokeWidthDp = 1.6f)),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "MFI(14)" to 0xFF60A5FA
        }
        if ("obv" in activeIds) {
            val o = IndicatorMath.obv(bars)
            subPanes += SubPaneModel(
                indicatorId = "obv",
                title = "OBV",
                series = listOf(SubPaneSeries("obv", "OBV", o, 0xFF818CF8, strokeWidthDp = 1.6f)),
            )
            legend += "OBV" to 0xFF818CF8
        }

        // ── FULL VELA CLASSIC INDICATOR LIBRARY (+93 VERIFIED STUDIES -> 120 TOTAL) ──
        VelaClassicCatalog.computeInto(
            bars = bars,
            activeIds = activeIds,
            lines = lines,
            bands = bands,
            markers = markers,
            subPanes = subPanes,
            legend = legend,
        )

        // ── CUSTOM IMPORTED PINE SCRIPTS (.pine) ──
        for (script in customPineScripts) {
            if (script.id in activeIds) {
                val pineOut = OnDevicePineEngine.evaluate(script, bars)
                lines += pineOut.lines
                bands += pineOut.bands
                boxes += pineOut.boxes
                hLines += pineOut.hLines
                markers += pineOut.markers
                subPanes += pineOut.subPanes
                legend += (script.name.take(16) to 0xFF00E5FF)
            }
        }

        return ChartIndicatorBundle(
            lines = lines,
            bands = bands,
            boxes = boxes,
            hLines = hLines,
            markers = markers,
            vpvrBuckets = vpvrBuckets,
            subPanes = subPanes,
            legendChips = legend,
        )
    }

    private fun computePivotPoints(bars: List<MarketBar>, out: MutableList<OverlayHLine>) {
        if (bars.size < 20) return
        val split = max(1, bars.size - 24)
        val prevSlice = bars.subList(max(0, split - 24), split)
        val pHigh = prevSlice.maxOf { it.high }
        val pLow = prevSlice.minOf { it.low }
        val pClose = prevSlice.last().close
        val p = (pHigh + pLow + pClose) / 3.0
        val range = pHigh - pLow
        val r1 = 2.0 * p - pLow
        val s1 = 2.0 * p - pHigh
        val r2 = p + range
        val s2 = p - range

        out += OverlayHLine("piv-p", split, -1, p, 0xFFFBBF24, "P", dashed = false, strokeWidthDp = 1.3f)
        out += OverlayHLine("piv-r1", split, -1, r1, 0xCCFF5252, "R1", dashed = true)
        out += OverlayHLine("piv-r2", split, -1, r2, 0x99FF5252, "R2", dashed = true)
        out += OverlayHLine("piv-s1", split, -1, s1, 0xCC00D69F, "S1", dashed = true)
        out += OverlayHLine("piv-s2", split, -1, s2, 0x9900D69F, "S2", dashed = true)
    }

    private fun computeVpvr(bars: List<MarketBar>, rowCount: Int): List<VpvrBucket> {
        val window = bars.takeLast(min(80, bars.size))
        val hi = window.maxOfOrNull { it.high } ?: return emptyList()
        val lo = window.minOfOrNull { it.low } ?: return emptyList()
        if (hi <= lo) return emptyList()
        val step = (hi - lo) / rowCount
        val bullVols = DoubleArray(rowCount)
        val bearVols = DoubleArray(rowCount)
        for (b in window) {
            val mid = (b.high + b.low + b.close) / 3.0
            val idx = ((mid - lo) / step).toInt().coerceIn(0, rowCount - 1)
            val v = if (b.volume > 0.0) b.volume else 1.0
            if (b.close >= b.open) bullVols[idx] += v else bearVols[idx] += v
        }
        var pocIdx = 0
        var maxTotal = -1.0
        for (i in 0 until rowCount) {
            val tot = bullVols[i] + bearVols[i]
            if (tot > maxTotal) {
                maxTotal = tot
                pocIdx = i
            }
        }
        return List(rowCount) { i ->
            VpvrBucket(
                priceLow = lo + i * step,
                priceHigh = lo + (i + 1) * step,
                bullVolume = bullVols[i],
                bearVolume = bearVols[i],
                isPoc = i == pocIdx,
            )
        }
    }

    internal fun computeSmcStructure(
        bars: List<MarketBar>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 15) return
        val left = 3
        val right = 3
        var lastSwingHigh = bars[0].high
        var lastSwingHighIdx = 0
        var lastSwingLow = bars[0].low
        var lastSwingLowIdx = 0
        var highBroken = false
        var lowBroken = false
        var trend = 0 // 1 bull, -1 bear

        val events = mutableListOf<OverlayHLine>()
        for (i in left until n) {
            val pIdx = i - right
            if (pIdx >= left) {
                var isHigh = true
                var isLow = true
                for (k in (pIdx - left)..(pIdx + right)) {
                    if (k == pIdx || k < 0 || k >= n) continue
                    if (bars[k].high > bars[pIdx].high) isHigh = false
                    if (bars[k].low < bars[pIdx].low) isLow = false
                }
                if (isHigh) {
                    lastSwingHigh = bars[pIdx].high
                    lastSwingHighIdx = pIdx
                    highBroken = false
                }
                if (isLow) {
                    lastSwingLow = bars[pIdx].low
                    lastSwingLowIdx = pIdx
                    lowBroken = false
                }
            }
            if (!highBroken && bars[i].close > lastSwingHigh && i > lastSwingHighIdx + 1) {
                val label = if (trend == -1) "CHoCH" else "BOS"
                trend = 1
                highBroken = true
                events += OverlayHLine("smc-h-$i", lastSwingHighIdx, i, lastSwingHigh, 0xFF00D69F, label, dashed = label == "CHoCH", strokeWidthDp = 1.4f)
            } else if (!lowBroken && bars[i].close < lastSwingLow && i > lastSwingLowIdx + 1) {
                val label = if (trend == 1) "CHoCH" else "BOS"
                trend = -1
                lowBroken = true
                events += OverlayHLine("smc-l-$i", lastSwingLowIdx, i, lastSwingLow, 0xFFFF5252, label, dashed = label == "CHoCH", strokeWidthDp = 1.4f)
            }
        }
        hLines += events.takeLast(8)
        // Strong/Weak Swing extremes
        val recent = bars.takeLast(min(40, n))
        val offset = n - recent.size
        var maxIdx = 0
        var minIdx = 0
        for (j in recent.indices) {
            if (recent[j].high > recent[maxIdx].high) maxIdx = j
            if (recent[j].low < recent[minIdx].low) minIdx = j
        }
        markers += OverlayMarker(offset + maxIdx, recent[maxIdx].high, true, if (trend == -1) "Strong H" else "Weak H", 0xFFFF5252)
        markers += OverlayMarker(offset + minIdx, recent[minIdx].low, false, if (trend == 1) "Strong L" else "Weak L", 0xFF00D69F)
    }

    internal fun computeSmcOrderBlocks(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
    ) {
        val n = bars.size
        val atrVals = IndicatorMath.atr(bars, 14)
        val activeObs = mutableListOf<OverlayBoxZone>()
        for (i in 15 until n) {
            val a = atrVals[i] ?: continue
            val b = bars[i]
            val body = abs(b.close - b.open)
            if (body < a * 1.15) continue
            val isBullDisp = b.close > b.open
            // Look back up to 5 bars for last opposite-color candle
            var obIdx = -1
            for (k in (i - 1) downTo max(0, i - 5)) {
                val prev = bars[k]
                if (isBullDisp && prev.close < prev.open) { obIdx = k; break }
                if (!isBullDisp && prev.close > prev.open) { obIdx = k; break }
            }
            if (obIdx >= 0) {
                val obBar = bars[obIdx]
                val top = max(obBar.open, obBar.close)
                val bot = min(obBar.open, obBar.close)
                // Check if unmitigated by subsequent closes
                var mitigated = false
                for (m in (i + 1) until n) {
                    if (isBullDisp && bars[m].low < bot) { mitigated = true; break }
                    if (!isBullDisp && bars[m].high > top) { mitigated = true; break }
                }
                if (!mitigated) {
                    activeObs += OverlayBoxZone(
                        id = "ob-$obIdx",
                        startIndex = obIdx,
                        endIndex = -1,
                        topPrice = top,
                        bottomPrice = bot,
                        fillHex = if (isBullDisp) 0x2E00D69FL else 0x2EFF5252L,
                        borderHex = if (isBullDisp) 0xAA00D69F else 0xAAFF5252,
                        label = if (isBullDisp) "Bull OB" else "Bear OB",
                        labelColorHex = if (isBullDisp) 0xFF00E5A8 else 0xFFFF6B6B,
                    )
                }
            }
        }
        boxes += activeObs.takeLast(6)
    }

    internal fun computeSmcFvg(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
    ) {
        val n = bars.size
        val atrVals = IndicatorMath.atr(bars, 14)
        val fvgs = mutableListOf<OverlayBoxZone>()
        for (i in 2 until n) {
            val a = atrVals[i] ?: 0.0
            val minGap = a * 0.2
            // Bullish FVG: low[i] > high[i-2]
            if (bars[i].low - bars[i - 2].high > minGap) {
                val top = bars[i].low
                val bot = bars[i - 2].high
                var filled = false
                for (m in (i + 1) until n) {
                    if (bars[m].low <= bot) { filled = true; break }
                }
                if (!filled) {
                    fvgs += OverlayBoxZone("fvg-b-$i", i - 1, -1, top, bot, 0x228B5CF6L, 0x88A78BFA, "FVG+", 0xFFC4B5FD)
                }
            }
            // Bearish FVG: high[i] < low[i-2]
            if (bars[i - 2].low - bars[i].high > minGap) {
                val top = bars[i - 2].low
                val bot = bars[i].high
                var filled = false
                for (m in (i + 1) until n) {
                    if (bars[m].high >= top) { filled = true; break }
                }
                if (!filled) {
                    fvgs += OverlayBoxZone("fvg-s-$i", i - 1, -1, top, bot, 0x22EC4899L, 0x88F472B6, "FVG-", 0xFFF9A8D4)
                }
            }
        }
        boxes += fvgs.takeLast(6)
    }

    internal fun computeSmcLiquidity(
        bars: List<MarketBar>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 12) return
        val thresholdPct = 0.0018 // 0.18% tolerance for Equal Highs / Equal Lows
        val eqLines = mutableListOf<OverlayHLine>()
        val startScan = max(1, n - 55)
        for (i in startScan until (n - 2)) {
            val isPivotHigh = bars[i].high >= bars[i - 1].high && bars[i].high >= bars[i + 1].high
            val isPivotLow = bars[i].low <= bars[i - 1].low && bars[i].low <= bars[i + 1].low
            if (isPivotHigh) {
                for (j in (i + 2) until min(n - 1, i + 14)) {
                    val jPivot = bars[j].high >= bars[j - 1].high && bars[j].high >= bars[j + 1].high
                    if (jPivot && abs(bars[i].high - bars[j].high) / max(1e-6, bars[i].high) <= thresholdPct) {
                        val lvl = (bars[i].high + bars[j].high) / 2.0
                        val swept = (j + 1 until n).any { bars[it].high > lvl * 1.0005 }
                        if (!swept) {
                            eqLines += OverlayHLine("eqh-$j", i, -1, lvl, 0xCCFF5252, "EQH 🧲", dashed = true)
                        } else {
                            markers += OverlayMarker(j, lvl, true, "Sweep", 0xFFFF8A65)
                        }
                        break
                    }
                }
            }
            if (isPivotLow) {
                for (j in (i + 2) until min(n - 1, i + 14)) {
                    val jPivot = bars[j].low <= bars[j - 1].low && bars[j].low <= bars[j + 1].low
                    if (jPivot && abs(bars[i].low - bars[j].low) / max(1e-6, bars[i].low) <= thresholdPct) {
                        val lvl = (bars[i].low + bars[j].low) / 2.0
                        val swept = (j + 1 until n).any { bars[it].low < lvl * 0.9995 }
                        if (!swept) {
                            eqLines += OverlayHLine("eql-$j", i, -1, lvl, 0xCC00D69F, "EQL 🧲", dashed = true)
                        } else {
                            markers += OverlayMarker(j, lvl, false, "Sweep", 0xFF4ADE80)
                        }
                        break
                    }
                }
            }
        }
        hLines += eqLines.takeLast(6)
    }

    private fun computeSmcPremiumDiscount(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
        hLines: MutableList<OverlayHLine>,
    ) {
        val window = min(48, bars.size)
        val startIdx = bars.size - window
        val hi = bars.subList(startIdx, bars.size).maxOf { it.high }
        val lo = bars.subList(startIdx, bars.size).minOf { it.low }
        val eq = (hi + lo) / 2.0
        val premLow = hi - (hi - lo) * 0.25
        val discHigh = lo + (hi - lo) * 0.25
        boxes += OverlayBoxZone("pd-prem", startIdx, -1, hi, premLow, 0x18FF5252L, 0x55FF5252L, "PREMIUM", 0xFFFF8A80)
        boxes += OverlayBoxZone("pd-disc", startIdx, -1, discHigh, lo, 0x1800D69FL, 0x5500D69FL, "DISCOUNT", 0xFF69F0AE)
        hLines += OverlayHLine("pd-eq", startIdx, -1, eq, 0x9994A3B8, "EQ 50%", dashed = true, strokeWidthDp = 1.0f)
    }

    /**
     * Faithful On-Device Mobile Port of © skyliner_jojo's
     * **SMC & Multi-TF Order Blocks Sweeps V15.6**:
     *  - Synthesizes 3 higher-TF aggregations (1x Chart, 3x MTF, 6x HTF) on-device
     *  - Detects unmitigated 🧱 OB Walls (with WSS displacement score clamped 0.3..2.0)
     *  - Detects unswept 🧲 Liquidity Walls (1-bar fractal EQH/EQL + swing liquidity, merged via ATR tolerance 0.15x)
     *  - Scores Approach Pressure (APS) and NetBias = (weight / 2.7) / APS
     *  - Applies V15.0 validated rule: 🎯 Break Magnet requires NetBias > 4.4 AND weight >= 6.0 (⭐4+) on OB Walls ONLY;
     *    ⭐4+ carries ⚠ warning; Liquidity Walls withhold 🎯 per V14.3 measurement.
     */
    internal fun computeSmcMtfV156(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 24) return
        val atrList = IndicatorMath.atr(bars, 14)
        val currentAtr = atrList.lastOrNull() ?: max(1e-4, (bars.last().high - bars.last().low))

        // Approach Pressure Score (APS): 5-bar momentum relative to ATR
        val mom5 = abs(bars.last().close - bars[max(0, n - 6)].close)
        val lastRange = max(1e-6, bars.last().high - bars.last().low)
        val aps = ((mom5 / max(1e-6, currentAtr * 2.2)) * 0.65 + (lastRange / max(1e-6, currentAtr)) * 0.35)
            .coerceIn(0.35, 3.0)

        data class RawWall(
            val isBull: Boolean,
            val top: Double,
            val bottom: Double,
            val startIdx: Int,
            val tfLabel: String,
            val weight: Double,
            val isOb: Boolean,
        )

        val rawObs = mutableListOf<RawWall>()
        val rawLiqs = mutableListOf<RawWall>()

        // Aggregate helper (1x = Chart, 3x = MTF, 6x = HTF)
        val tfConfigs = listOf(
            Triple(1, "LTF", 1.2),
            Triple(3, "MTF", 2.2),
            Triple(6, "HTF", 3.4),
        )

        for ((factor, tfTag, baseWeight) in tfConfigs) {
            val aggBars = aggregateBars(bars, factor)
            val aggAtr = IndicatorMath.atr(aggBars, min(14, max(4, aggBars.size / 3)))
            val m = aggBars.size
            for (i in 4 until m) {
                val a = aggAtr[i] ?: currentAtr
                val b = aggBars[i]
                val disp = abs(b.close - b.open)
                // OB detection (last opposite candle before >= 1.2x ATR breakout)
                if (disp >= a * 1.2) {
                    val isBull = b.close > b.open
                    var k = i - 1
                    while (k >= max(0, i - 3)) {
                        val prev = aggBars[k]
                        val opposite = if (isBull) prev.close < prev.open else prev.close > prev.open
                        if (opposite) {
                            val top = max(prev.open, prev.close)
                            val bot = min(prev.open, prev.close)
                            val origStart = (k * factor).coerceIn(0, n - 1)
                            val mitigated = ((origStart + factor) until n).any { idx ->
                                if (isBull) bars[idx].low < bot else bars[idx].high > top
                            }
                            if (!mitigated) {
                                val wss = (disp / max(1e-6, a)).coerceIn(0.3, 2.0)
                                rawObs += RawWall(isBull, top, bot, origStart, tfTag, baseWeight * wss, isOb = true)
                            }
                            break
                        }
                        k--
                    }
                }
                // 1-bar fractal swing liquidity
                if (i in 2 until (m - 1)) {
                    val isPh = aggBars[i].high >= aggBars[i - 1].high && aggBars[i].high >= aggBars[i + 1].high
                    val isPl = aggBars[i].low <= aggBars[i - 1].low && aggBars[i].low <= aggBars[i + 1].low
                    val origIdx = (i * factor).coerceIn(0, n - 1)
                    if (isPh) {
                        val lvl = aggBars[i].high
                        val swept = ((origIdx + factor) until n).any { bars[it].high > lvl }
                        if (!swept) rawLiqs += RawWall(false, lvl, lvl, origIdx, tfTag, baseWeight, isOb = false)
                    }
                    if (isPl) {
                        val lvl = aggBars[i].low
                        val swept = ((origIdx + factor) until n).any { bars[it].low < lvl }
                        if (!swept) rawLiqs += RawWall(true, lvl, lvl, origIdx, tfTag, baseWeight, isOb = false)
                    }
                }
            }
        }

        // Cluster merge nearby walls within ATR tolerance (V15.3/V15.5)
        val mergeTol = max(currentAtr * 0.45, bars.last().close * 0.0008)

        fun mergeWalls(raw: List<RawWall>): List<RawWall> {
            val merged = mutableListOf<RawWall>()
            for (w in raw) {
                val midW = (w.top + w.bottom) / 2.0
                val matchIdx = merged.indexOfFirst { m ->
                    m.isBull == w.isBull && abs((m.top + m.bottom) / 2.0 - midW) <= mergeTol
                }
                if (matchIdx >= 0) {
                    val cur = merged[matchIdx]
                    val combinedTf = if (w.tfLabel in cur.tfLabel) cur.tfLabel else "${cur.tfLabel}+${w.tfLabel}"
                    merged[matchIdx] = cur.copy(
                        top = max(cur.top, w.top),
                        bottom = min(cur.bottom, w.bottom),
                        startIdx = min(cur.startIdx, w.startIdx),
                        tfLabel = combinedTf,
                        weight = cur.weight + w.weight,
                    )
                } else {
                    merged += w
                }
            }
            return merged.sortedByDescending { it.weight }
        }

        fun starsLabel(weight: Double): String = when {
            weight >= 9.0 -> "⭐5⚠"
            weight >= 6.0 -> "⭐4⚠"
            weight >= 4.0 -> "★★★"
            weight >= 2.0 -> "★★"
            else -> "★"
        }

        // Structure BOS/CHoCH first so 🧱 OB & 🧲 Liquidity Wall labels get right-edge priority
        computeSmcStructure(bars, hLines, markers)

        // Emit top 🧱 OB Walls with V15.0 🎯 Break Magnet gate (NetBias > 4.4 && weight >= 6.0)
        val mergedObs = mergeWalls(rawObs).take(5)
        for ((idx, ob) in mergedObs.withIndex()) {
            val netBias = (ob.weight / 2.7) / aps
            val isTarget = netBias >= 4.4 && ob.weight >= 6.0
            val stars = starsLabel(ob.weight)
            val tag = buildString {
                append("🧱 ")
                append(ob.tfLabel)
                append(" ")
                append(stars)
                if (isTarget) append(" 🎯")
            }
            val fillHex = when {
                isTarget -> 0x38F59E0BL
                ob.isBull -> 0x3000D69FL
                else -> 0x30FF5252L
            }
            val borderHex = when {
                isTarget -> 0xFFF59E0B
                ob.isBull -> 0xCC00D69F
                else -> 0xCCFF5252
            }
            boxes += OverlayBoxZone(
                id = "v156-ob-$idx",
                startIndex = max(ob.startIdx, n - 45),
                endIndex = -1,
                topPrice = ob.top,
                bottomPrice = ob.bottom,
                fillHex = fillHex,
                borderHex = borderHex,
                label = tag,
                labelColorHex = if (isTarget) 0xFFFDE047 else if (ob.isBull) 0xFF6EE7B7 else 0xFFFCA5A5,
            )
        }

        // Emit top 🧲 Liquidity Walls (verdict withheld on Liquidity per V14.3)
        val mergedLiqs = mergeWalls(rawLiqs).take(5)
        for ((idx, lq) in mergedLiqs.withIndex()) {
            val stars = starsLabel(lq.weight)
            hLines += OverlayHLine(
                id = "v156-lq-$idx",
                startIndex = max(lq.startIdx, n - 45),
                endIndex = -1,
                price = (lq.top + lq.bottom) / 2.0,
                colorHex = if (lq.isBull) 0xCC22D3EE else 0xCCF43F5E,
                label = "🧲 ${lq.tfLabel} $stars",
                dashed = true,
                strokeWidthDp = if (lq.weight >= 6.0) 1.6f else 1.1f,
            )
        }
    }

    internal fun computePriceActionPatterns(
        bars: List<MarketBar>,
        markers: MutableList<OverlayMarker>,
        lookbackSwing: Int = 10,
        maxMarkers: Int = 24,
    ) {
        val n = bars.size
        if (n < 2 || maxMarkers <= 0) return

        fun isValidBar(b: MarketBar): Boolean =
            b.open.isFinite() && b.high.isFinite() && b.low.isFinite() && b.close.isFinite() && b.high > b.low

        val found = mutableListOf<OverlayMarker>()
        for (i in 1 until n) {
            val cur = bars[i]
            if (!isValidBar(cur)) continue
            val range = cur.high - cur.low
            if (range <= 1e-8) continue

            val bodyTop = max(cur.open, cur.close)
            val bodyBot = min(cur.open, cur.close)
            val body = bodyTop - bodyBot
            val upperWick = cur.high - bodyTop
            val lowerWick = bodyBot - cur.low

            // Priority 1: Liquidity Sweep (wick pierces prior lookbackSwing extreme, closes back inside)
            if (lookbackSwing > 0 && i >= lookbackSwing) {
                var priorHigh = Double.NEGATIVE_INFINITY
                var priorLow = Double.POSITIVE_INFINITY
                var validPrior = 0
                for (k in (i - lookbackSwing) until i) {
                    val pk = bars[k]
                    if (!pk.high.isFinite() || !pk.low.isFinite()) continue
                    if (pk.high > priorHigh) priorHigh = pk.high
                    if (pk.low < priorLow) priorLow = pk.low
                    validPrior++
                }
                if (validPrior >= min(lookbackSwing, 3)) {
                    val bullSweep = cur.low < priorLow && cur.close > priorLow && lowerWick >= range * 0.30
                    val bearSweep = cur.high > priorHigh && cur.close < priorHigh && upperWick >= range * 0.30
                    if (bullSweep && (!bearSweep || lowerWick >= upperWick)) {
                        found += OverlayMarker(i, cur.low, isAbove = false, text = "SW↑", colorHex = 0xFF22D3EE)
                        continue
                    }
                    if (bearSweep) {
                        found += OverlayMarker(i, cur.high, isAbove = true, text = "SW↓", colorHex = 0xFFF59E0B)
                        continue
                    }
                }
            }

            // Priority 2: Bullish / Bearish Engulfing
            val prev = bars[i - 1]
            if (isValidBar(prev)) {
                val prevTop = max(prev.open, prev.close)
                val prevBot = min(prev.open, prev.close)
                val prevBody = prevTop - prevBot
                if (prevBody > 1e-8 && body >= range * 0.50 && body >= prevBody * 1.05) {
                    val bullEngulf = prev.close < prev.open && cur.close > cur.open && bodyBot <= prevBot && bodyTop >= prevTop
                    val bearEngulf = prev.close > prev.open && cur.close < cur.open && bodyBot <= prevBot && bodyTop >= prevTop
                    if (bullEngulf) {
                        found += OverlayMarker(i, cur.low, isAbove = false, text = "EG↑", colorHex = 0xFF00D69F)
                        continue
                    }
                    if (bearEngulf) {
                        found += OverlayMarker(i, cur.high, isAbove = true, text = "EG↓", colorHex = 0xFFFF5252)
                        continue
                    }
                }
            }

            // Priority 3: Pin-Bar (Hammer / Shooting Star)
            val effBody = max(body, range * 0.05)
            val bullPin = lowerWick >= effBody * 2.0 && upperWick <= range * 0.25 && bodyBot >= cur.low + range * 0.60
            val bearPin = upperWick >= effBody * 2.0 && lowerWick <= range * 0.25 && bodyTop <= cur.high - range * 0.60
            if (bullPin) {
                found += OverlayMarker(i, cur.low, isAbove = false, text = "PN↑", colorHex = 0xFF4ADE80)
            } else if (bearPin) {
                found += OverlayMarker(i, cur.high, isAbove = true, text = "PN↓", colorHex = 0xFFFB7185)
            }
        }
        markers += found.takeLast(maxMarkers)
    }

    private fun aggregateBars(bars: List<MarketBar>, factor: Int): List<MarketBar> {
        if (factor <= 1) return bars
        val out = mutableListOf<MarketBar>()
        var i = 0
        while (i < bars.size) {
            val end = min(bars.size, i + factor)
            val slice = bars.subList(i, end)
            out += MarketBar(
                time = slice.first().time,
                open = slice.first().open,
                high = slice.maxOf { it.high },
                low = slice.minOf { it.low },
                close = slice.last().close,
                volume = slice.sumOf { it.volume },
            )
            i = end
        }
        return out
    }
}
