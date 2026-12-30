package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Pure verified composite indicator studies (SuperTrend, Parabolic SAR, VWAP, ADX, MFI, OBV)
 * extracted from [IndicatorMath] (Wave 90, Cycle 514) — exact mathematical parity.
 */
internal object IndicatorMathStudies {

    fun supertrend(
        bars: List<MarketBar>,
        atrLen: Int = 10,
        mult: Double = 3.0,
    ): Pair<List<Double?>, List<Double?>> {
        val n = bars.size
        val range = IndicatorMath.atr(bars, atrLen)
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
        val atrLine = IndicatorMath.atr(bars, diLen)
        val rmaPlus = IndicatorMath.rma(plusDm, diLen)
        val rmaMinus = IndicatorMath.rma(minusDm, diLen)
        val plusDi = List(n) { i ->
            val d = rmaPlus[i]; val a = atrLine[i]
            if (d == null || a == null || !d.isFinite() || !a.isFinite()) null else if (a == 0.0) 0.0 else 100.0 * d / a
        }
        val minusDi = List(n) { i ->
            val d = rmaMinus[i]; val a = atrLine[i]
            if (d == null || a == null || !d.isFinite() || !a.isFinite()) null else if (a == 0.0) 0.0 else 100.0 * d / a
        }
        val dx = List(n) { i ->
            val p = plusDi[i]; val m = minusDi[i]
            if (p == null || m == null) null else if (p + m == 0.0) 0.0 else 100.0 * abs(p - m) / (p + m)
        }
        return Triple(IndicatorMath.rma(dx, adxLen), plusDi, minusDi)
    }

    fun mfi(bars: List<MarketBar>, len: Int = 14): List<Double?> {
        val n = bars.size
        val tp = bars.map { (it.high + it.low + it.close) / 3.0 }
        val pos = MutableList<Double?>(n) { null }
        val neg = MutableList<Double?>(n) { null }
        for (i in 1 until n) {
            val v = if (bars[i].volume.isFinite() && bars[i].volume > 0.0) bars[i].volume else 1.0
            val rawFlow = tp[i] * v
            val flow = if (rawFlow.isFinite()) rawFlow else 0.0
            val d = tp[i] - tp[i - 1]
            pos[i] = if (d > 0.0) flow else 0.0
            neg[i] = if (d < 0.0) flow else 0.0
        }
        val posSum = IndicatorMath.rollingSum(pos, len)
        val negSum = IndicatorMath.rollingSum(neg, len)
        return List(n) { i ->
            val p = posSum[i]; val w = negSum[i]
            if (p == null || w == null || !p.isFinite() || !w.isFinite() || p + w <= 0.0) null else 100.0 * p / (p + w)
        }
    }

    fun obv(bars: List<MarketBar>): List<Double?> {
        val n = bars.size
        val out = MutableList<Double?>(n) { null }
        var acc = 0.0
        for (i in 0 until n) {
            if (i > 0) {
                val d = bars[i].close - bars[i - 1].close
                val v = if (bars[i].volume.isFinite() && bars[i].volume > 0.0) bars[i].volume else 0.0
                val next = if (d > 0.0) acc + v else if (d < 0.0) acc - v else acc
                if (next.isFinite()) acc = next
            }
            out[i] = acc
        }
        return out
    }
}
