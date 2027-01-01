package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Extended canonical mathematical primitives aligned with LuxAlgo Vela's
 * `repos/Vela/src/core/native-indicators/classics/math.ts`.
 * Every output is sanitized so non-finite values (`NaN` / `Infinity`) become `null`.
 */
object VelaClassicMath {

    fun clean(v: Double?): Double? = if (v != null && v.isFinite()) v else null

    fun sanitize(values: List<Double?>): List<Double?> = values.map(::clean)

    fun shift(values: List<Double?>, offset: Int): List<Double?> {
        val n = values.size
        if (offset == 0 || n == 0) return values
        return List(n) { i ->
            val src = i - offset
            if (src in 0 until n) clean(values[src]) else null
        }
    }

    fun rollingSum(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        var run = 0
        for (i in 0 until n) {
            val v = clean(values[i])
            if (v != null) run++ else run = 0
            if (run >= len) {
                var sum = 0.0
                for (k in (i - len + 1)..i) sum += values[k]!!
                out[i] = clean(sum)
            }
        }
        return out
    }

    /** Linearly weighted moving average (weights 1..len). */
    fun wma(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        val denom = (len * (len + 1)) / 2.0
        var run = 0
        for (i in 0 until n) {
            if (clean(values[i]) != null) run++ else run = 0
            if (run >= len) {
                var acc = 0.0
                for (k in 0 until len) {
                    acc += values[i - len + 1 + k]!! * (k + 1)
                }
                out[i] = clean(acc / denom)
            }
        }
        return out
    }

    /** Volume-weighted moving average: `sma(src * vol, len) / sma(vol, len)`. */
    fun vwma(values: List<Double?>, volumes: List<Double>, len: Int): List<Double?> {
        val n = min(values.size, volumes.size)
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        for (i in (len - 1) until n) {
            var pv = 0.0
            var vSum = 0.0
            var ok = true
            for (k in (i - len + 1)..i) {
                val p = clean(values[k])
                val vol = volumes[k].takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
                if (p == null) {
                    ok = false
                    break
                }
                pv += p * vol
                vSum += vol
            }
            if (ok && vSum > 0.0) out[i] = clean(pv / vSum)
        }
        return out
    }

    /** Hull Moving Average: `wma(2 * wma(src, len/2) - wma(src, len), sqrt(len))`. */
    fun hma(values: List<Double?>, len: Int): List<Double?> {
        if (len <= 1 || values.isEmpty()) return sanitize(values)
        val half = max(1, len / 2)
        val sqrtLen = max(1, sqrt(len.toDouble()).roundToInt())
        val wHalf = wma(values, half)
        val wFull = wma(values, len)
        val diff = List(values.size) { i ->
            val a = wHalf[i]; val b = wFull[i]
            if (a != null && b != null) 2.0 * a - b else null
        }
        return wma(diff, sqrtLen)
    }

    /** Double Exponential Moving Average: `2 * ema(src) - ema(ema(src))`. */
    fun dema(values: List<Double?>, len: Int): List<Double?> {
        val e1 = IndicatorMath.ema(values, len)
        val e2 = IndicatorMath.ema(e1, len)
        return List(values.size) { i ->
            val a = e1[i]; val b = e2[i]
            if (a != null && b != null) clean(2.0 * a - b) else null
        }
    }

    /** Triple Exponential Moving Average: `3*e1 - 3*e2 + e3`. */
    fun tema(values: List<Double?>, len: Int): List<Double?> {
        val e1 = IndicatorMath.ema(values, len)
        val e2 = IndicatorMath.ema(e1, len)
        val e3 = IndicatorMath.ema(e2, len)
        return List(values.size) { i ->
            val a = e1[i]; val b = e2[i]; val c = e3[i]
            if (a != null && b != null && c != null) clean(3.0 * a - 3.0 * b + c) else null
        }
    }

    /** Arnaud Legoux Moving Average (Gaussian-weighted window). */
    fun alma(values: List<Double?>, len: Int, offset: Double = 0.85, sigma: Double = 6.0): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n < len || !sigma.isFinite() || sigma <= 0.0 || !offset.isFinite()) return out
        val m = offset * (len - 1)
        val s = len / sigma
        val weights = DoubleArray(len) { k ->
            val d = k - m
            exp(-(d * d) / (2.0 * s * s))
        }
        val wSum = weights.sum().takeIf { it.isFinite() && it > 0.0 } ?: return out
        for (i in (len - 1) until n) {
            var acc = 0.0
            var ok = true
            for (k in 0 until len) {
                val v = clean(values[i - len + 1 + k])
                if (v == null) {
                    ok = false
                    break
                }
                acc += v * weights[k]
            }
            if (ok) out[i] = clean(acc / wSum)
        }
        return out
    }

    /** Kaufman Adaptive Moving Average (KAMA). */
    fun kama(values: List<Double?>, len: Int = 10, fastLen: Int = 2, slowLen: Int = 30): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || fastLen <= 0 || slowLen <= 0 || n <= len) return out
        val fastSc = 2.0 / (fastLen + 1.0)
        val slowSc = 2.0 / (slowLen + 1.0)
        var prev = Double.NaN
        for (i in len until n) {
            val cur = clean(values[i]) ?: continue
            val past = clean(values[i - len]) ?: continue
            var vol = 0.0
            var ok = true
            for (k in (i - len + 1)..i) {
                val a = clean(values[k]); val b = clean(values[k - 1])
                if (a == null || b == null) { ok = false; break }
                vol += abs(a - b)
            }
            if (!ok) continue
            val er = if (vol > 0.0) abs(cur - past) / vol else 0.0
            val sc = (er * (fastSc - slowSc) + slowSc).pow(2.0)
            prev = if (prev.isFinite()) prev + sc * (cur - prev) else cur
            out[i] = clean(prev)
        }
        return out
    }

    /** McGinley Dynamic Moving Average. */
    fun mcginley(values: List<Double?>, len: Int = 14): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        var prev = Double.NaN
        for (i in 0 until n) {
            val x = clean(values[i]) ?: continue
            if (!prev.isFinite()) {
                prev = x
            } else if (prev > 0.0) {
                val ratio = (x / prev).coerceIn(0.25, 4.0)
                val denom = len * 0.6 * ratio.pow(4.0)
                if (denom > 1e-9) prev += (x - prev) / denom
            } else {
                prev = x
            }
            out[i] = clean(prev)
        }
        return out
    }

    /** Zero-Lag EMA: `ema(2 * src - shift(src, (len-1)/2), len)`. */
    fun zlema(values: List<Double?>, len: Int = 20): List<Double?> {
        if (len <= 0 || values.isEmpty()) return List(values.size) { null }
        val lag = max(1, (len - 1) / 2)
        val adjusted = List(values.size) { i ->
            val cur = clean(values[i])
            val prev = if (i >= lag) clean(values[i - lag]) else null
            if (cur != null && prev != null) cur + (cur - prev) else null
        }
        return IndicatorMath.ema(adjusted, len)
    }

    /** Chande Momentum Oscillator (CMO) in `[-100, +100]`. */
    fun cmo(values: List<Double?>, len: Int = 9): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n <= len) return out
        for (i in len until n) {
            var up = 0.0
            var dn = 0.0
            var ok = true
            for (k in (i - len + 1)..i) {
                val a = clean(values[k]); val b = clean(values[k - 1])
                if (a == null || b == null) { ok = false; break }
                val d = a - b
                if (d > 0.0) up += d else dn += -d
            }
            if (!ok) continue
            val denom = up + dn
            out[i] = if (denom > 0.0) clean(100.0 * (up - dn) / denom) else 0.0
        }
        return out
    }

    /** Variable Index Dynamic Average (VIDYA) scaled by `|CMO|/100`. */
    fun vidya(values: List<Double?>, len: Int = 14, cmoLen: Int = 9): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 0 || n == 0) return out
        val cmoVals = cmo(values, cmoLen)
        val alphaBase = 2.0 / (len + 1.0)
        var prev = Double.NaN
        for (i in 0 until n) {
            val x = clean(values[i]) ?: continue
            val c = cmoVals[i]
            if (!prev.isFinite()) {
                prev = x
                out[i] = prev
            } else if (c != null) {
                val k = (abs(c) / 100.0).coerceIn(0.0, 1.0)
                val a = alphaBase * k
                prev = a * x + (1.0 - a) * prev
                out[i] = clean(prev)
            } else {
                out[i] = clean(prev)
            }
        }
        return out
    }

    /** Linear regression end-point (`linreg`), slope, and residual standard error per bar. */
    data class LinRegResult(
        val value: List<Double?>,
        val slope: List<Double?>,
        val stdErr: List<Double?>,
    )

    fun linearRegression(values: List<Double?>, len: Int = 25): LinRegResult {
        val n = values.size
        val vals = MutableList<Double?>(n) { null }
        val slopes = MutableList<Double?>(n) { null }
        val errs = MutableList<Double?>(n) { null }
        if (len < 2 || n < len) return LinRegResult(vals, slopes, errs)
        val meanX = (len - 1) / 2.0
        var sumXX = 0.0
        for (k in 0 until len) {
            val dx = k - meanX
            sumXX += dx * dx
        }
        for (i in (len - 1) until n) {
            var sumY = 0.0
            var ok = true
            for (k in 0 until len) {
                val y = clean(values[i - len + 1 + k])
                if (y == null) { ok = false; break }
                sumY += y
            }
            if (!ok) continue
            val meanY = sumY / len
            var sumXY = 0.0
            for (k in 0 until len) {
                sumXY += (k - meanX) * (values[i - len + 1 + k]!! - meanY)
            }
            if (!sumXX.isFinite() || sumXX <= 0.0) continue
            val m = sumXY / sumXX
            val b = meanY - m * meanX
            val yHat = b + m * (len - 1)
            var rss = 0.0
            for (k in 0 until len) {
                val e = values[i - len + 1 + k]!! - (b + m * k)
                rss += e * e
            }
            val se = if (len > 2) sqrt(rss / (len - 2)) else 0.0
            vals[i] = clean(yHat)
            slopes[i] = clean(m)
            errs[i] = clean(se)
        }
        return LinRegResult(vals, slopes, errs)
    }

    /** Rate of Change (%) over `len` bars. */
    fun roc(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        if (len <= 0 || n == 0) return List(n) { null }
        return List(n) { i ->
            if (i < len) null
            else {
                val cur = clean(values[i]); val prev = clean(values[i - len])
                if (cur != null && prev != null && abs(prev) > 1e-12) clean(((cur - prev) / prev) * 100.0) else null
            }
        }
    }

    /** True Range series for every bar. */
    fun trueRange(bars: List<MarketBar>): List<Double?> = List(bars.size) { i ->
        val b = bars[i]
        if (!b.high.isFinite() || !b.low.isFinite()) null
        else if (i == 0) clean(b.high - b.low)
        else {
            val pc = bars[i - 1].close
            if (pc.isFinite()) clean(maxOf(b.high - b.low, abs(b.high - pc), abs(b.low - pc)))
            else clean(b.high - b.low)
        }
    }

    /** Natural log returns `ln(c[i] / c[i-1])`. */
    fun logReturns(closes: List<Double>): List<Double?> = List(closes.size) { i ->
        if (i == 0) null
        else {
            val c = closes[i]; val p = closes[i - 1]
            if (c.isFinite() && p.isFinite() && c > 0.0 && p > 0.0) clean(ln(c / p)) else null
        }
    }

    /** Helper for 0..100 stochastic normalization of an arbitrary series over `len`. */
    fun stochNormalize(values: List<Double?>, len: Int): List<Double?> {
        val hi = IndicatorMath.highest(values, len)
        val lo = IndicatorMath.lowest(values, len)
        return List(values.size) { i ->
            val v = clean(values[i]); val h = hi[i]; val l = lo[i]
            if (v == null || h == null || l == null) null
            else if (h - l > 1e-12) clean(((v - l) / (h - l)) * 100.0) else 50.0
        }
    }

    /** Cosine helper used by Hamming / windowing if needed. */
    fun hamming(values: List<Double?>, len: Int): List<Double?> {
        val n = values.size
        val out = MutableList<Double?>(n) { null }
        if (len <= 1 || n < len) return sanitize(values)
        val w = DoubleArray(len) { k -> 0.54 - 0.46 * cos(2.0 * PI * k / (len - 1)) }
        val wSum = w.sum()
        for (i in (len - 1) until n) {
            var acc = 0.0
            var ok = true
            for (k in 0 until len) {
                val v = clean(values[i - len + 1 + k])
                if (v == null) { ok = false; break }
                acc += v * w[k]
            }
            if (ok && wSum > 0.0) out[i] = clean(acc / wSum)
        }
        return out
    }
}
