package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Pure KMP computation engine for all 34 Vela Classic Overlay & Trend studies.
 */
internal object VelaClassicOverlays {

    private fun slopeColors(values: List<Double?>, bull: Long = 0xFF00D69F, bear: Long = 0xFFFF5252, flat: Long = 0xFF94A3B8): List<Long?> =
        values.mapIndexed { i, x ->
            if (x == null || !x.isFinite()) null
            else {
                val p = if (i > 0) values[i - 1] else null
                when {
                    p == null || !p.isFinite() -> flat
                    x > p -> bull
                    x < p -> bear
                    else -> flat
                }
            }
        }

    fun computeInto(
        bars: List<MarketBar>,
        activeIds: List<String>,
        lines: MutableList<OverlayLineSeries>,
        bands: MutableList<OverlayBandFill>,
        markers: MutableList<OverlayMarker>,
        legend: MutableList<Pair<String, Long>>,
    ) {
        val n = bars.size
        val closes = bars.map { it.close }
        val highs = bars.map { it.high }
        val lows = bars.map { it.low }
        val vols = bars.map { it.volume }
        val hl2 = bars.map { (it.high + it.low) / 2.0 }

        for (id in activeIds) {
            when (id) {
                "vela-sma" -> {
                    lines += OverlayLineSeries("vela-sma", "SMA 20", IndicatorMath.sma(closes, 20), 0xFF38BDF8, 1.6f)
                    legend += "SMA(20)" to 0xFF38BDF8
                }
                "vela-ema" -> {
                    lines += OverlayLineSeries("vela-ema", "EMA 20", IndicatorMath.ema(closes, 20), 0xFF22D3EE, 1.6f)
                    legend += "EMA(20)" to 0xFF22D3EE
                }
                "vela-wma" -> {
                    lines += OverlayLineSeries("vela-wma", "WMA 20", VelaClassicMath.wma(closes, 20), 0xFF60A5FA, 1.6f)
                    legend += "WMA(20)" to 0xFF60A5FA
                }
                "vela-rma" -> {
                    lines += OverlayLineSeries("vela-rma", "RMA 14", IndicatorMath.rma(closes, 14), 0xFFA78BFA, 1.6f)
                    legend += "RMA(14)" to 0xFFA78BFA
                }
                "vela-hma" -> {
                    val h = VelaClassicMath.hma(closes, 20)
                    lines += OverlayLineSeries("vela-hma", "HMA 20", h, 0xFF00D69F, 1.9f, perBarColors = slopeColors(h))
                    legend += "HMA(20)" to 0xFF00D69F
                }
                "vela-dema" -> {
                    lines += OverlayLineSeries("vela-dema", "DEMA 20", VelaClassicMath.dema(closes, 20), 0xFF2DD4BF, 1.7f)
                    legend += "DEMA(20)" to 0xFF2DD4BF
                }
                "vela-tema" -> {
                    lines += OverlayLineSeries("vela-tema", "TEMA 20", VelaClassicMath.tema(closes, 20), 0xFF14B8A6, 1.7f)
                    legend += "TEMA(20)" to 0xFF14B8A6
                }
                "vela-vwma" -> {
                    lines += OverlayLineSeries("vela-vwma", "VWMA 20", VelaClassicMath.vwma(closes, vols, 20), 0xFF06B6D4, 1.7f)
                    legend += "VWMA(20)" to 0xFF06B6D4
                }
                "vela-alma" -> {
                    lines += OverlayLineSeries("vela-alma", "ALMA 9", VelaClassicMath.alma(closes, 9, 0.85, 6.0), 0xFFF472B6, 1.7f)
                    legend += "ALMA(9)" to 0xFFF472B6
                }
                "vela-kama" -> {
                    val k = VelaClassicMath.kama(closes, 10, 2, 30)
                    lines += OverlayLineSeries("vela-kama", "KAMA 10", k, 0xFFF59E0B, 1.8f, perBarColors = slopeColors(k))
                    legend += "KAMA(10)" to 0xFFF59E0B
                }
                "vela-mcginley" -> {
                    lines += OverlayLineSeries("vela-mcginley", "McGinley", VelaClassicMath.mcginley(closes, 14), 0xFFEAB308, 1.7f)
                    legend += "McGinley" to 0xFFEAB308
                }
                "vela-zlema" -> {
                    val z = VelaClassicMath.zlema(closes, 20)
                    lines += OverlayLineSeries("vela-zlema", "ZLEMA", z, 0xFF34D399, 1.7f, perBarColors = slopeColors(z))
                    legend += "ZLEMA" to 0xFF34D399
                }
                "vela-vidya" -> {
                    val v = VelaClassicMath.vidya(closes, 14, 9)
                    lines += OverlayLineSeries("vela-vidya", "VIDYA", v, 0xFF818CF8, 1.7f, perBarColors = slopeColors(v))
                    legend += "VIDYA" to 0xFF818CF8
                }
                "vela-ma-envelope" -> {
                    val mid = IndicatorMath.sma(closes, 20)
                    val up = mid.map { it?.times(1.025) }
                    val lo = mid.map { it?.times(0.975) }
                    lines += OverlayLineSeries("vela-env-mid", "Env Mid", mid, 0xFFF59E0B, 1.1f, dashed = true)
                    lines += OverlayLineSeries("vela-env-up", "Env +2.5%", up, 0xFF3B82F6, 1.3f)
                    lines += OverlayLineSeries("vela-env-lo", "Env -2.5%", lo, 0xFF3B82F6, 1.3f)
                    bands += OverlayBandFill("vela-env-fill", up, lo, 0x183B82F6L)
                    legend += "MA Env" to 0xFF3B82F6
                }
                "vela-lsma" -> {
                    val lr = VelaClassicMath.linearRegression(closes, 25).value
                    lines += OverlayLineSeries("vela-lsma", "LSMA 25", lr, 0xFFC084FC, 1.7f, perBarColors = slopeColors(lr))
                    legend += "LSMA(25)" to 0xFFC084FC
                }
                "vela-ma-cross" -> {
                    val fast = IndicatorMath.sma(closes, 9)
                    val slow = IndicatorMath.sma(closes, 21)
                    lines += OverlayLineSeries("vela-mac-9", "SMA 9", fast, 0xFF00D69F, 1.5f)
                    lines += OverlayLineSeries("vela-mac-21", "SMA 21", slow, 0xFFFB923C, 1.5f)
                    legend += "MA 9/21" to 0xFFFB923C
                }
                "vela-ema-cross" -> {
                    val fast = IndicatorMath.ema(closes, 9)
                    val slow = IndicatorMath.ema(closes, 21)
                    lines += OverlayLineSeries("vela-emac-9", "EMA 9", fast, 0xFF38BDF8, 1.5f)
                    lines += OverlayLineSeries("vela-emac-21", "EMA 21", slow, 0xFFF59E0B, 1.5f)
                    legend += "EMA 9/21" to 0xFF38BDF8
                }
                "vela-ma-ema-cross" -> {
                    val e = IndicatorMath.ema(closes, 20)
                    val s = IndicatorMath.sma(closes, 20)
                    lines += OverlayLineSeries("vela-mec-e", "EMA 20", e, 0xFF22C55E, 1.5f)
                    lines += OverlayLineSeries("vela-mec-s", "SMA 20", s, 0xFFF43F5E, 1.5f)
                    legend += "SMA/EMA" to 0xFF22C55E
                }
                "vela-ma-double" -> {
                    val fast = IndicatorMath.ema(closes, 10)
                    val slow = IndicatorMath.ema(closes, 30)
                    lines += OverlayLineSeries("vela-dma-10", "EMA 10", fast, 0xFF0EA5E9, 1.5f)
                    lines += OverlayLineSeries("vela-dma-30", "EMA 30", slow, 0xFFF97316, 1.5f)
                    bands += OverlayBandFill("vela-dma-cloud", fast, slow, 0x2000D69FL, bearFillHex = 0x20FF5252L)
                    legend += "DMA 10/30" to 0xFF0EA5E9
                }
                "vela-ma-triple" -> {
                    lines += OverlayLineSeries("vela-tma-9", "EMA 9", IndicatorMath.ema(closes, 9), 0xFF10B981, 1.4f)
                    lines += OverlayLineSeries("vela-tma-21", "EMA 21", IndicatorMath.ema(closes, 21), 0xFFF59E0B, 1.5f)
                    lines += OverlayLineSeries("vela-tma-55", "EMA 55", IndicatorMath.ema(closes, 55), 0xFFEF4444, 1.6f)
                    legend += "TMA 9/21/55" to 0xFF10B981
                }
                "vela-ma-multiple" -> {
                    val lens = listOf(5 to 0xFF22D3EE, 10 to 0xFF38BDF8, 20 to 0xFF60A5FA, 50 to 0xFFA78BFA, 100 to 0xFFF472B6)
                    for ((len, col) in lens) {
                        lines += OverlayLineSeries("vela-rib-$len", "EMA $len", IndicatorMath.ema(closes, min(len, max(5, n - 1))), col, 1.2f)
                    }
                    legend += "MA Ribbon" to 0xFF06B6D4
                }
                "vela-gmma" -> {
                    val shortLens = listOf(3, 5, 8, 10, 12, 15)
                    val longLens = listOf(30, 35, 40, 45, 50, 60)
                    for (l in shortLens) {
                        lines += OverlayLineSeries("vela-gmma-s$l", "S$l", IndicatorMath.ema(closes, l), 0xAA00D69FL, 1.0f)
                    }
                    for (l in longLens) {
                        lines += OverlayLineSeries("vela-gmma-l$l", "L$l", IndicatorMath.ema(closes, min(l, max(10, n - 1))), 0xAAFF5252L, 1.0f)
                    }
                    legend += "GMMA" to 0xFF38BDF8
                }
                "vela-ma-channel" -> {
                    val hi = IndicatorMath.ema(highs, 20)
                    val lo = IndicatorMath.ema(lows, 20)
                    lines += OverlayLineSeries("vela-mach-hi", "MA High", hi, 0xFF8B5CF6, 1.3f)
                    lines += OverlayLineSeries("vela-mach-lo", "MA Low", lo, 0xFF8B5CF6, 1.3f)
                    bands += OverlayBandFill("vela-mach-fill", hi, lo, 0x1A8B5CF6L)
                    legend += "MA Chan" to 0xFF8B5CF6
                }
                "vela-std-error-bands" -> {
                    val lr = VelaClassicMath.linearRegression(closes, 21)
                    val basis = IndicatorMath.sma(lr.value, 3)
                    val err = IndicatorMath.sma(lr.stdErr, 3)
                    val up = List(n) { i -> val b = basis[i]; val e = err[i]; if (b != null && e != null) b + 2.0 * e else null }
                    val lo = List(n) { i -> val b = basis[i]; val e = err[i]; if (b != null && e != null) b - 2.0 * e else null }
                    lines += OverlayLineSeries("vela-seb-mid", "SE Mid", basis, 0xFFC084FC, 1.2f, dashed = true)
                    lines += OverlayLineSeries("vela-seb-up", "SE Upper", up, 0xFFA855F7, 1.3f)
                    lines += OverlayLineSeries("vela-seb-lo", "SE Lower", lo, 0xFFA855F7, 1.3f)
                    bands += OverlayBandFill("vela-seb-fill", up, lo, 0x18A855F7L)
                    legend += "SE Bands" to 0xFFA855F7
                }
                "vela-volatility-index" -> {
                    val a = IndicatorMath.atr(bars, 14)
                    val stop = MutableList<Double?>(n) { null }
                    val cols = MutableList<Long?>(n) { null }
                    var bull = true
                    var curStop = Double.NaN
                    for (i in 0 until n) {
                        val r = a[i] ?: continue
                        val c = closes[i]
                        if (!curStop.isFinite()) {
                            curStop = c - 2.5 * r
                        } else if (bull) {
                            curStop = max(curStop, c - 2.5 * r)
                            if (c < curStop) {
                                bull = false
                                curStop = c + 2.5 * r
                            }
                        } else {
                            curStop = min(curStop, c + 2.5 * r)
                            if (c > curStop) {
                                bull = true
                                curStop = c - 2.5 * r
                            }
                        }
                        stop[i] = VelaClassicMath.clean(curStop)
                        cols[i] = if (bull) 0xFF00D69F else 0xFFFF5252
                    }
                    lines += OverlayLineSeries("vela-vstop", "Vol Stop", stop, 0xFFEC4899, isDots = true, perBarColors = cols)
                    legend += "Vol Stop" to 0xFFEC4899
                }
                "vela-chandelier-exit" -> {
                    val hh = IndicatorMath.highest(highs, 22)
                    val ll = IndicatorMath.lowest(lows, 22)
                    val a = IndicatorMath.atr(bars, 22)
                    val longExit = List(n) { i -> val h = hh[i]; val r = a[i]; if (h != null && r != null) h - 3.0 * r else null }
                    val shortExit = List(n) { i -> val l = ll[i]; val r = a[i]; if (l != null && r != null) l + 3.0 * r else null }
                    lines += OverlayLineSeries("vela-ce-l", "CE Long", longExit, 0xFF00D69F, 1.4f)
                    lines += OverlayLineSeries("vela-ce-s", "CE Short", shortExit, 0xFFFF5252, 1.4f)
                    legend += "Chandelier" to 0xFF14B8A6
                }
                "vela-chande-kroll-stop" -> {
                    val hh = IndicatorMath.highest(highs, 10)
                    val ll = IndicatorMath.lowest(lows, 10)
                    val a = IndicatorMath.atr(bars, 10)
                    val firstHigh = List(n) { i -> val h = hh[i]; val r = a[i]; if (h != null && r != null) h - r else null }
                    val firstLow = List(n) { i -> val l = ll[i]; val r = a[i]; if (l != null && r != null) l + r else null }
                    val stopShort = IndicatorMath.highest(firstHigh, 9)
                    val stopLong = IndicatorMath.lowest(firstLow, 9)
                    lines += OverlayLineSeries("vela-ck-s", "CK Short", stopShort, 0xFFFF5252, 1.4f)
                    lines += OverlayLineSeries("vela-ck-l", "CK Long", stopLong, 0xFF00D69F, 1.4f)
                    legend += "CK Stop" to 0xFFF97316
                }
                "vela-williams-alligator" -> {
                    val jaw = VelaClassicMath.shift(IndicatorMath.rma(hl2, 13), 8)
                    val teeth = VelaClassicMath.shift(IndicatorMath.rma(hl2, 8), 5)
                    val lips = VelaClassicMath.shift(IndicatorMath.rma(hl2, 5), 3)
                    lines += OverlayLineSeries("vela-ali-jaw", "Jaw", jaw, 0xFF3B82F6, 1.5f)
                    lines += OverlayLineSeries("vela-ali-teeth", "Teeth", teeth, 0xFFFF5252, 1.5f)
                    lines += OverlayLineSeries("vela-ali-lips", "Lips", lips, 0xFF00D69F, 1.5f)
                    legend += "Alligator" to 0xFF22C55E
                }
                "vela-52w-high-low" -> {
                    val win = min(252, max(20, n))
                    val hi = IndicatorMath.highest(highs, win)
                    val lo = IndicatorMath.lowest(lows, win)
                    lines += OverlayLineSeries("vela-52w-hi", "52W High", hi, 0xFF00D69F, 1.4f, dashed = true)
                    lines += OverlayLineSeries("vela-52w-lo", "52W Low", lo, 0xFFFF5252, 1.4f, dashed = true)
                    legend += "52W H/L" to 0xFFEAB308
                }
                "vela-zigzag" -> {
                    val zz = computeZigZag(bars, thresholdPct = 0.03)
                    lines += OverlayLineSeries("vela-zz", "ZigZag", zz, 0xFFFACC15, 1.8f)
                    legend += "ZigZag" to 0xFFFACC15
                }
                "vela-williams-fractal" -> {
                    val found = mutableListOf<OverlayMarker>()
                    for (i in 2 until (n - 2)) {
                        val h = bars[i].high
                        if (h > bars[i - 2].high && h > bars[i - 1].high && h > bars[i + 1].high && h > bars[i + 2].high) {
                            found += OverlayMarker(i, h, isAbove = true, text = "▼", colorHex = 0xFFFF5252)
                        }
                        val l = bars[i].low
                        if (l < bars[i - 2].low && l < bars[i - 1].low && l < bars[i + 1].low && l < bars[i + 2].low) {
                            found += OverlayMarker(i, l, isAbove = false, text = "▲", colorHex = 0xFF00D69F)
                        }
                    }
                    markers += found.takeLast(32)
                    legend += "Fractals" to 0xFF38BDF8
                }
                "vela-median-price" -> {
                    lines += OverlayLineSeries("vela-hl2", "HL/2", hl2, 0xFF94A3B8, 1.3f)
                    legend += "HL/2" to 0xFF94A3B8
                }
                "vela-typical-price" -> {
                    val tp = bars.map { (it.high + it.low + it.close) / 3.0 }
                    lines += OverlayLineSeries("vela-hlc3", "HLC/3", tp, 0xFFCBD5E1, 1.3f)
                    legend += "HLC/3" to 0xFFCBD5E1
                }
                "vela-average-price" -> {
                    val ap = bars.map { (it.open + it.high + it.low + it.close) / 4.0 }
                    lines += OverlayLineSeries("vela-ohlc4", "OHLC/4", ap, 0xFF64748B, 1.3f)
                    legend += "OHLC/4" to 0xFF64748B
                }
            }
        }
    }

    private fun computeZigZag(bars: List<MarketBar>, thresholdPct: Double): List<Double?> {
        val n = bars.size
        val out = MutableList<Double?>(n) { null }
        if (n < 3) return out
        val pivots = mutableListOf<Pair<Int, Double>>()
        var dir = 0 // 1 = up leg, -1 = down leg
        var lastIdx = 0
        var lastPrice = bars[0].close
        pivots += 0 to lastPrice

        for (i in 1 until n) {
            val h = bars[i].high
            val l = bars[i].low
            if (dir >= 0) {
                if (h >= lastPrice) {
                    lastPrice = h
                    lastIdx = i
                    if (pivots.isNotEmpty()) pivots[pivots.lastIndex] = lastIdx to lastPrice
                } else if (lastPrice > 0.0 && (lastPrice - l) / lastPrice >= thresholdPct) {
                    dir = -1
                    lastPrice = l
                    lastIdx = i
                    pivots += lastIdx to lastPrice
                }
            } else {
                if (l <= lastPrice) {
                    lastPrice = l
                    lastIdx = i
                    if (pivots.isNotEmpty()) pivots[pivots.lastIndex] = lastIdx to lastPrice
                } else if (lastPrice > 0.0 && (h - lastPrice) / lastPrice >= thresholdPct) {
                    dir = 1
                    lastPrice = h
                    lastIdx = i
                    pivots += lastIdx to lastPrice
                }
            }
        }
        // Linearly interpolate between pivots so Canvas renders a clean continuous ZigZag polyline
        for (p in 0 until pivots.size - 1) {
            val (i0, v0) = pivots[p]
            val (i1, v1) = pivots[p + 1]
            val span = max(1, i1 - i0)
            for (k in i0..i1) {
                val t = (k - i0).toDouble() / span.toDouble()
                out[k] = VelaClassicMath.clean(v0 + (v1 - v0) * t)
            }
        }
        if (pivots.size == 1) out[pivots[0].first] = VelaClassicMath.clean(pivots[0].second)
        return out
    }
}
