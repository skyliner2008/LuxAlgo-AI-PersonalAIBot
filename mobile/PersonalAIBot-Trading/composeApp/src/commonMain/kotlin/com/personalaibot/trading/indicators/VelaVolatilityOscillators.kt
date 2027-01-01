package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Pure KMP volatility & dispersion sub-pane studies extracted from
 * [VelaClassicOscillators] (Wave 157, Cycle 851) — zero API/behavior drift.
 */
internal object VelaVolatilityOscillators {
    fun tryCompute(
        id: String,
        bars: List<MarketBar>,
        closes: List<Double>,
        highs: List<Double>,
        lows: List<Double>,
        subPanes: MutableList<SubPaneModel>,
        legend: MutableList<Pair<String, Long>>,
    ): Boolean {
        val n = bars.size
        when (id) {
            "vela-hist-vol" -> {
                val lr = VelaClassicMath.logReturns(closes)
                val sd = IndicatorMath.stdev(lr, 10)
                val hv = sd.map { it?.let { v -> VelaClassicMath.clean(v * sqrt(252.0) * 100.0) } }
                subPanes += SubPaneModel(id, "Historical Volatility (%)", listOf(SubPaneSeries("hv", "HV%", hv, 0xFFFB7185, strokeWidthDp = 1.5f)))
                legend += "HV(10)" to 0xFFFB7185
                return true
            }
            "vela-vol-c2c" -> {
                val lr = VelaClassicMath.logReturns(closes)
                val sd = IndicatorMath.stdev(lr, 10)
                val v = sd.map { it?.let { x -> VelaClassicMath.clean(x * sqrt(365.0) * 100.0) } }
                subPanes += SubPaneModel(id, "Vol Close-to-Close (%)", listOf(SubPaneSeries("vc2c", "C2C%", v, 0xFFF43F5E, strokeWidthDp = 1.5f)))
                legend += "Vol C2C" to 0xFFF43F5E
                return true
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
                return true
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
                return true
            }
            "vela-chaikin-vol" -> {
                val hl = bars.map { it.high - it.low }
                val e = IndicatorMath.ema(hl, 10)
                val cv = VelaClassicMath.roc(e, 10)
                subPanes += SubPaneModel(id, "Chaikin Volatility (%)", listOf(SubPaneSeries("chv", "ChVol", cv, 0xFFEC4899, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "Ch Vol" to 0xFFEC4899
                return true
            }
            "vela-mass-index" -> {
                val hl = bars.map { it.high - it.low }
                val e1 = IndicatorMath.ema(hl, 9)
                val e2 = IndicatorMath.ema(e1, 9)
                val ratio = List(n) { i -> val a = e1[i]; val b = e2[i]; if (a != null && b != null && b > 1e-12) a / b else null }
                val mi = VelaClassicMath.rollingSum(ratio, 25)
                subPanes += SubPaneModel(id, "Mass Index (9/25)", listOf(SubPaneSeries("mi", "Mass", mi, 0xFFA855F7, strokeWidthDp = 1.5f)), refLevels = listOf(27.0, 26.5))
                legend += "MassIdx" to 0xFFA855F7
                return true
            }
            "vela-std-dev" -> {
                val sd = IndicatorMath.stdev(closes, 20)
                subPanes += SubPaneModel(id, "Std Deviation (20)", listOf(SubPaneSeries("sd", "StdDev", sd, 0xFF60A5FA, strokeWidthDp = 1.5f)))
                legend += "StdDev" to 0xFF60A5FA
                return true
            }
            "vela-std-err" -> {
                val se = VelaClassicMath.linearRegression(closes, 21).stdErr
                subPanes += SubPaneModel(id, "Standard Error (21)", listOf(SubPaneSeries("se", "StdErr", se, 0xFF818CF8, strokeWidthDp = 1.5f)))
                legend += "StdErr" to 0xFF818CF8
                return true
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
                return true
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
                return true
            }
            else -> return false
        }
    }
}
