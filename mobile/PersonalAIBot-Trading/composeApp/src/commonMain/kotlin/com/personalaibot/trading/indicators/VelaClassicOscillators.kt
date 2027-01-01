package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Pure KMP computation engine for all 59 Vela Classic Momentum, Oscillator,
 * Volatility, and Volume Flow Sub-Pane studies.
 */
internal object VelaClassicOscillators {

    internal fun fourColorHist(values: List<Double?>): List<Long?> =
        values.mapIndexed { i, v ->
            if (v == null || !v.isFinite()) null
            else {
                val p = if (i > 0) (values[i - 1] ?: 0.0) else 0.0
                when {
                    v >= 0.0 && v >= p -> 0xFF00D69F
                    v >= 0.0 -> 0x8800D69FL
                    v < 0.0 && v <= p -> 0xFFFF5252
                    else -> 0x88FF5252L
                }
            }
        }

    internal fun twoColorHist(values: List<Double?>): List<Long?> =
        values.map { v ->
            when {
                v == null || !v.isFinite() -> null
                v >= 0.0 -> 0xCC00D69FL
                else -> 0xCCFF5252L
            }
        }

    fun computeInto(
        bars: List<MarketBar>,
        activeIds: List<String>,
        subPanes: MutableList<SubPaneModel>,
        legend: MutableList<Pair<String, Long>>,
    ) {
        val n = bars.size
        val closes = bars.map { it.close }
        val highs = bars.map { it.high }
        val lows = bars.map { it.low }
        val vols = bars.map { it.volume }
        val hl2 = bars.map { (it.high + it.low) / 2.0 }
        val hlc3 = bars.map { (it.high + it.low + it.close) / 3.0 }

        for (id in activeIds) {
            if (VelaMomentumOscillators.tryCompute(id, bars, closes, highs, lows, hl2, hlc3, subPanes, legend)) {
                continue
            }
            if (VelaVolumeFlowOscillators.tryCompute(id, bars, closes, vols, hlc3, subPanes, legend)) {
                continue
            }
            when (id) {
                "vela-uo" -> {
                    val bp = List(n) { i ->
                        if (i == 0) null
                        else VelaClassicMath.clean(bars[i].close - min(bars[i].low, bars[i - 1].close))
                    }
                    val tr = VelaClassicMath.trueRange(bars)
                    val bp7 = VelaClassicMath.rollingSum(bp, 7); val tr7 = VelaClassicMath.rollingSum(tr, 7)
                    val bp14 = VelaClassicMath.rollingSum(bp, 14); val tr14 = VelaClassicMath.rollingSum(tr, 14)
                    val bp28 = VelaClassicMath.rollingSum(bp, 28); val tr28 = VelaClassicMath.rollingSum(tr, 28)
                    val uo = List(n) { i ->
                        val a1 = bp7[i]; val b1 = tr7[i]; val a2 = bp14[i]; val b2 = tr14[i]; val a3 = bp28[i]; val b3 = tr28[i]
                        if (a1 != null && b1 != null && b1 > 1e-12 && a2 != null && b2 != null && b2 > 1e-12 && a3 != null && b3 != null && b3 > 1e-12) {
                            VelaClassicMath.clean(100.0 * (4.0 * (a1 / b1) + 2.0 * (a2 / b2) + (a3 / b3)) / 7.0)
                        } else null
                    }
                    subPanes += SubPaneModel(id, "Ultimate Osc (7/14/28)", listOf(SubPaneSeries("uo", "UO", uo, 0xFF2DD4BF, strokeWidthDp = 1.6f)), refLevels = listOf(70.0, 50.0, 30.0), fixedMin = 0.0, fixedMax = 100.0)
                    legend += "UO" to 0xFF2DD4BF
                }
                "vela-rvi" -> {
                    val num = MutableList<Double?>(n) { null }
                    val den = MutableList<Double?>(n) { null }
                    for (i in 3 until n) {
                        val co0 = bars[i].close - bars[i].open
                        val co1 = bars[i - 1].close - bars[i - 1].open
                        val co2 = bars[i - 2].close - bars[i - 2].open
                        val co3 = bars[i - 3].close - bars[i - 3].open
                        val hl0 = bars[i].high - bars[i].low
                        val hl1 = bars[i - 1].high - bars[i - 1].low
                        val hl2v = bars[i - 2].high - bars[i - 2].low
                        val hl3 = bars[i - 3].high - bars[i - 3].low
                        num[i] = (co0 + 2.0 * co1 + 2.0 * co2 + co3) / 6.0
                        den[i] = (hl0 + 2.0 * hl1 + 2.0 * hl2v + hl3) / 6.0
                    }
                    val sn = VelaClassicMath.rollingSum(num, 10)
                    val sd = VelaClassicMath.rollingSum(den, 10)
                    val rvi = List(n) { i -> val a = sn[i]; val b = sd[i]; if (a != null && b != null && abs(b) > 1e-12) VelaClassicMath.clean(a / b) else null }
                    val sig = List(n) { i ->
                        if (i < 3) null
                        else {
                            val r0 = rvi[i]; val r1 = rvi[i - 1]; val r2 = rvi[i - 2]; val r3 = rvi[i - 3]
                            if (r0 != null && r1 != null && r2 != null && r3 != null) VelaClassicMath.clean((r0 + 2.0 * r1 + 2.0 * r2 + r3) / 6.0) else null
                        }
                    }
                    subPanes += SubPaneModel(
                        id, "RVI (10)",
                        listOf(
                            SubPaneSeries("rvi", "RVI", rvi, 0xFF34D399, strokeWidthDp = 1.5f),
                            SubPaneSeries("rvi-s", "Sig", sig, 0xFFFF5252, strokeWidthDp = 1.2f),
                        ),
                        refLevels = listOf(0.0),
                    )
                    legend += "RVI(10)" to 0xFF34D399
                }
                "vela-rvoli" -> {
                    val sd = IndicatorMath.stdev(closes, 10)
                    val up = List(n) { i -> if (i == 0 || sd[i] == null) null else if (closes[i] > closes[i - 1]) sd[i] else 0.0 }
                    val dn = List(n) { i -> if (i == 0 || sd[i] == null) null else if (closes[i] < closes[i - 1]) sd[i] else 0.0 }
                    val uR = IndicatorMath.rma(up, 14)
                    val dR = IndicatorMath.rma(dn, 14)
                    val rvoli = List(n) { i ->
                        val a = uR[i]; val b = dR[i]
                        if (a != null && b != null && a + b > 1e-12) VelaClassicMath.clean(100.0 * a / (a + b)) else null
                    }
                    subPanes += SubPaneModel(id, "Relative Volatility (RVolI)", listOf(SubPaneSeries("rvoli", "RVolI", rvoli, 0xFFA78BFA, strokeWidthDp = 1.5f)), refLevels = listOf(60.0, 50.0, 40.0), fixedMin = 0.0, fixedMax = 100.0)
                    legend += "RVolI" to 0xFFA78BFA
                }
                "vela-bop" -> {
                    val bop = List(n) { i ->
                        val rng = bars[i].high - bars[i].low
                        if (rng > 1e-12) VelaClassicMath.clean((bars[i].close - bars[i].open) / rng) else 0.0
                    }
                    subPanes += SubPaneModel(
                        id, "Balance of Power",
                        listOf(SubPaneSeries("bop", "BOP", bop, 0xFF00D69F, isHistogram = true, perBarColors = twoColorHist(bop))),
                        refLevels = listOf(0.0),
                        fixedMin = -1.0,
                        fixedMax = 1.0,
                    )
                    legend += "BOP" to 0xFF00D69F
                }
                "vela-elder-ray" -> {
                    val e13 = IndicatorMath.ema(closes, 13)
                    val bull = List(n) { i -> e13[i]?.let { VelaClassicMath.clean(bars[i].high - it) } }
                    val bear = List(n) { i -> e13[i]?.let { VelaClassicMath.clean(bars[i].low - it) } }
                    subPanes += SubPaneModel(
                        id, "Elder Ray (13)",
                        listOf(
                            SubPaneSeries("er-bull", "Bull", bull, 0xFF00D69F, isHistogram = true),
                            SubPaneSeries("er-bear", "Bear", bear, 0xFFFF5252, isHistogram = true),
                        ),
                        refLevels = listOf(0.0),
                    )
                    legend += "Elder Ray" to 0xFF22C55E
                }
                "vela-ttm-squeeze" -> {
                    val (_, bbUp, bbLo) = IndicatorMath.bollinger(closes, 20, 2.0)
                    val kcMid = IndicatorMath.ema(closes, 20)
                    val kcAtr = IndicatorMath.atr(bars, 20)
                    val hh = IndicatorMath.highest(highs, 20)
                    val ll = IndicatorMath.lowest(lows, 20)
                    val sma20 = IndicatorMath.sma(closes, 20)
                    val delta = List(n) { i ->
                        val h = hh[i]; val l = ll[i]; val s = sma20[i]
                        if (h != null && l != null && s != null) closes[i] - (((h + l) / 2.0 + s) / 2.0) else null
                    }
                    val mom = VelaClassicMath.linearRegression(delta, 20).value
                    val sqzDots = List(n) { i ->
                        val bu = bbUp[i]; val bl = bbLo[i]; val km = kcMid[i]; val ka = kcAtr[i]
                        if (bu != null && bl != null && km != null && ka != null) 0.0 else null
                    }
                    val sqzCols = List(n) { i ->
                        val bu = bbUp[i]; val bl = bbLo[i]; val km = kcMid[i]; val ka = kcAtr[i]
                        if (bu == null || bl == null || km == null || ka == null) null
                        else if (bu < km + 1.5 * ka && bl > km - 1.5 * ka) 0xFFFF5252 else 0xFF00D69F
                    }
                    subPanes += SubPaneModel(
                        id, "TTM Squeeze (20)",
                        listOf(
                            SubPaneSeries("ttm-m", "Mom", mom, 0xFF00E5FF, isHistogram = true, perBarColors = fourColorHist(mom)),
                            SubPaneSeries("ttm-sq", "Sqz", sqzDots, 0xFFFF5252, perBarColors = sqzCols, strokeWidthDp = 2.0f),
                        ),
                        refLevels = listOf(0.0),
                    )
                    legend += "TTM Sqz" to 0xFF00E5FF
                }
                "vela-asi" -> {
                    val asi = MutableList<Double?>(n) { 0.0 }
                    var acc = 0.0
                    for (i in 1 until n) {
                        val c = bars[i].close; val o = bars[i].open; val h = bars[i].high; val l = bars[i].low
                        val pc = bars[i - 1].close; val po = bars[i - 1].open
                        val a = abs(h - pc); val b = abs(l - pc); val cc = abs(h - l); val d = abs(pc - po)
                        val r = when {
                            a >= b && a >= cc -> a - 0.5 * b + 0.25 * d
                            b >= a && b >= cc -> b - 0.5 * a + 0.25 * d
                            else -> cc + 0.25 * d
                        }
                        val k = max(a, b)
                        val limitMove = max(abs(h - l), 1e-6)
                        if (r > 1e-12) {
                            val si = 50.0 * (((c - pc) + 0.5 * (c - o) + 0.25 * (pc - po)) / r) * (k / limitMove)
                            if (si.isFinite()) acc += si
                        }
                        asi[i] = VelaClassicMath.clean(acc)
                    }
                    subPanes += SubPaneModel(id, "Accumulative Swing (ASI)", listOf(SubPaneSeries("asi", "ASI", asi, 0xFFF59E0B, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                    legend += "ASI" to 0xFFF59E0B
                }
                "vela-rci" -> {
                    val len = 10
                    val rci = MutableList<Double?>(n) { null }
                    val denom = len * (len * len - 1).toDouble()
                    for (i in (len - 1) until n) {
                        val window = (0 until len).map { k -> k to closes[i - len + 1 + k] }
                        if (window.any { !it.second.isFinite() }) continue
                        val sorted = window.sortedByDescending { it.second }
                        val priceRank = DoubleArray(len)
                        var idx = 0
                        while (idx < len) {
                            var end = idx
                            while (end + 1 < len && sorted[end + 1].second == sorted[idx].second) end++
                            val avgRank = (idx + end) / 2.0 + 1.0
                            for (p in idx..end) priceRank[sorted[p].first] = avgRank
                            idx = end + 1
                        }
                        var dSq = 0.0
                        for (k in 0 until len) {
                            val timeRank = (len - k).toDouble()
                            val diff = timeRank - priceRank[k]
                            dSq += diff * diff
                        }
                        rci[i] = VelaClassicMath.clean((1.0 - (6.0 * dSq) / denom) * 100.0)
                    }
                    subPanes += SubPaneModel(id, "RCI (10)", listOf(SubPaneSeries("rci", "RCI", rci, 0xFFF472B6, strokeWidthDp = 1.5f)), refLevels = listOf(80.0, 0.0, -80.0), fixedMin = -100.0, fixedMax = 100.0)
                    legend += "RCI(10)" to 0xFFF472B6
                }
                "vela-majority-rule" -> {
                    val mr = MutableList<Double?>(n) { null }
                    for (i in 14 until n) {
                        var ups = 0
                        for (k in (i - 13)..i) if (closes[k] > closes[k - 1]) ups++
                        mr[i] = VelaClassicMath.clean((ups / 14.0) * 100.0)
                    }
                    subPanes += SubPaneModel(id, "Majority Rule (14)", listOf(SubPaneSeries("mr", "MR%", mr, 0xFF38BDF8, strokeWidthDp = 1.5f)), refLevels = listOf(70.0, 50.0, 30.0), fixedMin = 0.0, fixedMax = 100.0)
                    legend += "Maj Rule" to 0xFF38BDF8
                }
                "vela-aroon" -> {
                    val len = 14
                    val up = MutableList<Double?>(n) { null }
                    val dn = MutableList<Double?>(n) { null }
                    for (i in len until n) {
                        var hiIdx = i - len; var loIdx = i - len
                        var valid = true
                        for (k in (i - len)..i) {
                            val hk = highs[k]; val lk = lows[k]
                            if (!hk.isFinite() || !lk.isFinite()) { valid = false; break }
                            if (hk >= highs[hiIdx]) hiIdx = k
                            if (lk <= lows[loIdx]) loIdx = k
                        }
                        if (!valid) continue
                        up[i] = VelaClassicMath.clean(((len - (i - hiIdx)) / len.toDouble()) * 100.0)
                        dn[i] = VelaClassicMath.clean(((len - (i - loIdx)) / len.toDouble()) * 100.0)
                    }
                    subPanes += SubPaneModel(
                        id, "Aroon (14)",
                        listOf(
                            SubPaneSeries("ar-u", "Up", up, 0xFF00D69F, strokeWidthDp = 1.5f),
                            SubPaneSeries("ar-d", "Dn", dn, 0xFFFF5252, strokeWidthDp = 1.5f),
                        ),
                        refLevels = listOf(70.0, 30.0),
                        fixedMin = 0.0,
                        fixedMax = 100.0,
                    )
                    legend += "Aroon" to 0xFF00D69F
                }
                "vela-vortex" -> {
                    val vmPlus = List(n) { i -> if (i == 0) null else abs(bars[i].high - bars[i - 1].low) }
                    val vmMinus = List(n) { i -> if (i == 0) null else abs(bars[i].low - bars[i - 1].high) }
                    val tr = VelaClassicMath.trueRange(bars)
                    val sP = VelaClassicMath.rollingSum(vmPlus, 14)
                    val sM = VelaClassicMath.rollingSum(vmMinus, 14)
                    val sT = VelaClassicMath.rollingSum(tr, 14)
                    val viP = List(n) { i -> val a = sP[i]; val t = sT[i]; if (a != null && t != null && t > 1e-12) VelaClassicMath.clean(a / t) else null }
                    val viM = List(n) { i -> val a = sM[i]; val t = sT[i]; if (a != null && t != null && t > 1e-12) VelaClassicMath.clean(a / t) else null }
                    subPanes += SubPaneModel(
                        id, "Vortex (14)",
                        listOf(
                            SubPaneSeries("vi-p", "VI+", viP, 0xFF00D69F, strokeWidthDp = 1.5f),
                            SubPaneSeries("vi-m", "VI-", viM, 0xFFFF5252, strokeWidthDp = 1.5f),
                        ),
                        refLevels = listOf(1.0),
                    )
                    legend += "Vortex" to 0xFF3B82F6
                }
                "vela-trend-strength" -> {
                    val len = 14
                    val ts = MutableList<Double?>(n) { null }
                    val meanX = (len - 1) / 2.0
                    var sumXX = 0.0
                    for (k in 0 until len) sumXX += (k - meanX) * (k - meanX)
                    for (i in (len - 1) until n) {
                        var sumY = 0.0
                        for (k in 0 until len) sumY += closes[i - len + 1 + k]
                        val meanY = sumY / len
                        var sXY = 0.0; var sYY = 0.0
                        for (k in 0 until len) {
                            val dy = closes[i - len + 1 + k] - meanY
                            sXY += (k - meanX) * dy
                            sYY += dy * dy
                        }
                        val denom = sqrt(sumXX * sYY)
                        ts[i] = if (denom > 1e-12) VelaClassicMath.clean(sXY / denom) else 0.0
                    }
                    subPanes += SubPaneModel(id, "Trend Strength (14)", listOf(SubPaneSeries("tsi-r", "Corr", ts, 0xFF22D3EE, strokeWidthDp = 1.6f)), refLevels = listOf(0.5, 0.0, -0.5), fixedMin = -1.0, fixedMax = 1.0)
                    legend += "TrendStr" to 0xFF22D3EE
                }
                "vela-chop-zone" -> {
                    val e34 = IndicatorMath.ema(closes, 34)
                    val hh = IndicatorMath.highest(highs, 30)
                    val ll = IndicatorMath.lowest(lows, 30)
                    val cz = List(n) { i ->
                        val cur = e34[i]; val prev = if (i > 0) e34[i - 1] else null
                        val h = hh[i]; val l = ll[i]
                        if (cur != null && prev != null && h != null && l != null && h - l > 1e-12) {
                            VelaClassicMath.clean(((cur - prev) / (h - l)) * 100.0)
                        } else null
                    }
                    subPanes += SubPaneModel(
                        id, "Chop Zone (30)",
                        listOf(SubPaneSeries("cz", "CZ", cz, 0xFF06B6D4, isHistogram = true, perBarColors = fourColorHist(cz))),
                        refLevels = listOf(0.0),
                    )
                    legend += "ChopZone" to 0xFF06B6D4
                }
                "vela-hist-vol" -> {
                    val lr = VelaClassicMath.logReturns(closes)
                    val sd = IndicatorMath.stdev(lr, 10)
                    val hv = sd.map { it?.let { v -> VelaClassicMath.clean(v * sqrt(252.0) * 100.0) } }
                    subPanes += SubPaneModel(id, "Historical Volatility (%)", listOf(SubPaneSeries("hv", "HV%", hv, 0xFFFB7185, strokeWidthDp = 1.5f)))
                    legend += "HV(10)" to 0xFFFB7185
                }
                "vela-vol-c2c" -> {
                    val lr = VelaClassicMath.logReturns(closes)
                    val sd = IndicatorMath.stdev(lr, 10)
                    val v = sd.map { it?.let { x -> VelaClassicMath.clean(x * sqrt(365.0) * 100.0) } }
                    subPanes += SubPaneModel(id, "Vol Close-to-Close (%)", listOf(SubPaneSeries("vc2c", "C2C%", v, 0xFFF43F5E, strokeWidthDp = 1.5f)))
                    legend += "Vol C2C" to 0xFFF43F5E
                }
                "vela-vol-ohlc" -> {
                    val gk = List(n) { i ->
                        val b = bars[i]
                        if (b.high.isFinite() && b.low.isFinite() && b.open.isFinite() && b.close.isFinite() && b.high > 0.0 && b.low > 0.0 && b.open > 0.0 && b.close > 0.0) {
                            val hl = ln(b.high / b.low)
                            val co = ln(b.close / b.open)
                            VelaClassicMath.clean(max(0.0, 0.5 * hl * hl - (2.0 * ln(2.0) - 1.0) * co * co))
                        } else null
                    }
                    val avg = IndicatorMath.sma(gk, 10)
                    val v = avg.map { it?.let { x -> VelaClassicMath.clean(sqrt(max(0.0, x) * 252.0) * 100.0) } }
                    subPanes += SubPaneModel(id, "Vol OHLC (Garman-Klass)", listOf(SubPaneSeries("vohlc", "GK%", v, 0xFFF97316, strokeWidthDp = 1.5f)))
                    legend += "Vol OHLC" to 0xFFF97316
                }
                "vela-vol-zero-trend" -> {
                    val factor = 1.0 / (4.0 * ln(2.0))
                    val pk = List(n) { i ->
                        val b = bars[i]
                        if (b.high.isFinite() && b.low.isFinite() && b.high > 0.0 && b.low > 0.0) {
                            val hl = ln(b.high / b.low)
                            VelaClassicMath.clean(factor * hl * hl)
                        } else null
                    }
                    val avg = IndicatorMath.sma(pk, 10)
                    val v = avg.map { it?.let { x -> VelaClassicMath.clean(sqrt(max(0.0, x) * 252.0) * 100.0) } }
                    subPanes += SubPaneModel(id, "Vol Zero-Trend (Parkinson)", listOf(SubPaneSeries("vzt", "ZT%", v, 0xFFF59E0B, strokeWidthDp = 1.5f)))
                    legend += "Vol ZT" to 0xFFF59E0B
                }
                "vela-chaikin-vol" -> {
                    val hl = bars.map { it.high - it.low }
                    val e = IndicatorMath.ema(hl, 10)
                    val cv = VelaClassicMath.roc(e, 10)
                    subPanes += SubPaneModel(id, "Chaikin Volatility (%)", listOf(SubPaneSeries("chv", "ChVol", cv, 0xFFEC4899, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                    legend += "Ch Vol" to 0xFFEC4899
                }
                "vela-mass-index" -> {
                    val hl = bars.map { it.high - it.low }
                    val e1 = IndicatorMath.ema(hl, 9)
                    val e2 = IndicatorMath.ema(e1, 9)
                    val ratio = List(n) { i -> val a = e1[i]; val b = e2[i]; if (a != null && b != null && b > 1e-12) a / b else null }
                    val mi = VelaClassicMath.rollingSum(ratio, 25)
                    subPanes += SubPaneModel(id, "Mass Index (9/25)", listOf(SubPaneSeries("mi", "Mass", mi, 0xFFA855F7, strokeWidthDp = 1.5f)), refLevels = listOf(27.0, 26.5))
                    legend += "MassIdx" to 0xFFA855F7
                }
                "vela-std-dev" -> {
                    val sd = IndicatorMath.stdev(closes, 20)
                    subPanes += SubPaneModel(id, "Std Deviation (20)", listOf(SubPaneSeries("sd", "StdDev", sd, 0xFF60A5FA, strokeWidthDp = 1.5f)))
                    legend += "StdDev" to 0xFF60A5FA
                }
                "vela-std-err" -> {
                    val se = VelaClassicMath.linearRegression(closes, 21).stdErr
                    subPanes += SubPaneModel(id, "Standard Error (21)", listOf(SubPaneSeries("se", "StdErr", se, 0xFF818CF8, strokeWidthDp = 1.5f)))
                    legend += "StdErr" to 0xFF818CF8
                }
                "vela-ulcer-index" -> {
                    val hh = IndicatorMath.highest(closes, 14)
                    val ddSq = List(n) { i ->
                        val h = hh[i]
                        if (h != null && h.isFinite() && h > 1e-12 && closes[i].isFinite()) {
                            val pctDd = ((closes[i] - h) / h) * 100.0
                            VelaClassicMath.clean(pctDd * pctDd)
                        } else null
                    }
                    val ui = IndicatorMath.sma(ddSq, 14).map { it?.let { x -> VelaClassicMath.clean(sqrt(max(0.0, x))) } }
                    subPanes += SubPaneModel(id, "Ulcer Index (14)", listOf(SubPaneSeries("ui", "Ulcer", ui, 0xFFFF5252, strokeWidthDp = 1.5f)))
                    legend += "Ulcer" to 0xFFFF5252
                }
                "vela-choppiness" -> {
                    val tr = VelaClassicMath.trueRange(bars)
                    val sumTr = VelaClassicMath.rollingSum(tr, 14)
                    val hh = IndicatorMath.highest(highs, 14)
                    val ll = IndicatorMath.lowest(lows, 14)
                    val log14 = log10(14.0)
                    val chop = List(n) { i ->
                        val s = sumTr[i]; val h = hh[i]; val l = ll[i]
                        if (s != null && h != null && l != null && h - l > 1e-12 && s > 0.0) {
                            VelaClassicMath.clean((100.0 * log10(s / (h - l)) / log14).coerceIn(0.0, 100.0))
                        } else null
                    }
                    subPanes += SubPaneModel(id, "Choppiness (14)", listOf(SubPaneSeries("chop", "CHOP", chop, 0xFFEAB308, strokeWidthDp = 1.6f)), refLevels = listOf(61.8, 38.2), fixedMin = 0.0, fixedMax = 100.0)
                    legend += "CHOP(14)" to 0xFFEAB308
                }

            }
        }
    }
}
