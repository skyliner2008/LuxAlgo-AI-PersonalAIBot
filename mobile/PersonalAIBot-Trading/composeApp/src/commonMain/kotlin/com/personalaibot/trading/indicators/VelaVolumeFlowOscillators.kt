package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min

/**
 * Pure KMP computation engine for the 14 Vela Classic Volume & Money Flow Sub-Pane studies
 * extracted from [VelaClassicOscillators] (Wave 90, Cycle 514).
 */
internal object VelaVolumeFlowOscillators {

    fun tryCompute(
        id: String,
        bars: List<MarketBar>,
        closes: List<Double>,
        vols: List<Double>,
        hlc3: List<Double>,
        subPanes: MutableList<SubPaneModel>,
        legend: MutableList<Pair<String, Long>>,
    ): Boolean {
        val n = bars.size
        when (id) {
            "vela-net-volume" -> {
                val nv = List(n) { i ->
                    val v = vols[i].takeIf { it.isFinite() } ?: 0.0
                    when {
                        bars[i].close > bars[i].open -> v
                        bars[i].close < bars[i].open -> -v
                        else -> 0.0
                    }
                }
                subPanes += SubPaneModel(
                    id, "Net Volume",
                    listOf(SubPaneSeries("nv", "NetVol", nv, 0xFF2DD4BF, isHistogram = true, perBarColors = VelaClassicOscillators.twoColorHist(nv))),
                    refLevels = listOf(0.0),
                )
                legend += "NetVol" to 0xFF2DD4BF
            }
            "vela-ad" -> {
                val ad = computeAccumDist(bars)
                subPanes += SubPaneModel(id, "Accumulation / Dist (A/D)", listOf(SubPaneSeries("ad", "A/D", ad, 0xFF38BDF8, strokeWidthDp = 1.6f)))
                legend += "A/D Line" to 0xFF38BDF8
            }
            "vela-cmf" -> {
                val mfv = List(n) { i ->
                    val b = bars[i]; val rng = b.high - b.low
                    val mfm = if (rng > 1e-12) ((b.close - b.low) - (b.high - b.close)) / rng else 0.0
                    VelaClassicMath.clean(mfm * b.volume)
                }
                val sumMfv = VelaClassicMath.rollingSum(mfv, 20)
                val sumVol = VelaClassicMath.rollingSum(vols, 20)
                val cmf = List(n) { i ->
                    val a = sumMfv[i]; val b = sumVol[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean((a / b).coerceIn(-1.0, 1.0)) else null
                }
                subPanes += SubPaneModel(id, "Chaikin Money Flow (20)", listOf(SubPaneSeries("cmf", "CMF", cmf, 0xFF00D69F, strokeWidthDp = 1.6f)), refLevels = listOf(0.0), fixedMin = -1.0, fixedMax = 1.0)
                legend += "CMF(20)" to 0xFF00D69F
            }
            "vela-chaikin-osc" -> {
                val ad = computeAccumDist(bars)
                val e3 = IndicatorMath.ema(ad, 3)
                val e10 = IndicatorMath.ema(ad, 10)
                val co = List(n) { i -> val a = e3[i]; val b = e10[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(id, "Chaikin Oscillator", listOf(SubPaneSeries("cho", "ChOsc", co, 0xFF22D3EE, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "Ch Osc" to 0xFF22D3EE
            }
            "vela-eom" -> {
                val raw = List(n) { i ->
                    if (i == 0) null
                    else {
                        val dm = ((bars[i].high + bars[i].low) / 2.0) - ((bars[i - 1].high + bars[i - 1].low) / 2.0)
                        val rng = bars[i].high - bars[i].low
                        val vol = vols[i]
                        if (rng > 1e-12 && vol > 1e-12) VelaClassicMath.clean(dm / ((vol / 10_000.0) / rng)) else 0.0
                    }
                }
                val eom = IndicatorMath.sma(raw, 14)
                subPanes += SubPaneModel(id, "Ease of Movement (14)", listOf(SubPaneSeries("eom", "EOM", eom, 0xFFA78BFA, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "EOM(14)" to 0xFFA78BFA
            }
            "vela-force-index" -> {
                val raw = List(n) { i -> if (i == 0) null else VelaClassicMath.clean((closes[i] - closes[i - 1]) * vols[i]) }
                val efi = IndicatorMath.ema(raw, 13)
                subPanes += SubPaneModel(id, "Elder's Force Index (13)", listOf(SubPaneSeries("efi", "EFI", efi, 0xFFF59E0B, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "ForceIdx" to 0xFFF59E0B
            }
            "vela-klinger" -> {
                val vf = MutableList<Double?>(n) { null }
                var trend = 1.0; var cm = 0.0; var prevDm = 0.0
                for (i in 1 until n) {
                    val newTrend = if (hlc3[i] > hlc3[i - 1]) 1.0 else -1.0
                    val dm = bars[i].high - bars[i].low
                    if (dm.isFinite()) {
                        cm = if (newTrend == trend) cm + dm else prevDm + dm
                        trend = newTrend; prevDm = dm
                    }
                    val temp = if (cm.isFinite() && cm > 1e-12) abs(2.0 * (dm / cm - 1.0)) else 0.0
                    val safeVol = if (vols[i].isFinite()) vols[i] else 0.0
                    vf[i] = VelaClassicMath.clean(safeVol * temp * trend * 100.0)
                }
                val e34 = IndicatorMath.ema(vf, 34)
                val e55 = IndicatorMath.ema(vf, 55)
                val kvo = List(n) { i -> val a = e34[i]; val b = e55[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                val sig = IndicatorMath.ema(kvo, 13)
                subPanes += SubPaneModel(
                    id, "Klinger Volume Osc",
                    listOf(
                        SubPaneSeries("kvo", "KVO", kvo, 0xFF06B6D4, strokeWidthDp = 1.5f),
                        SubPaneSeries("kvo-s", "Sig", sig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "Klinger" to 0xFF06B6D4
            }
            "vela-nvi" -> {
                val nvi = MutableList<Double?>(n) { 1000.0 }
                var acc = 1000.0
                for (i in 1 until n) {
                    if (vols[i].isFinite() && vols[i - 1].isFinite() && closes[i].isFinite() && closes[i - 1].isFinite() && vols[i] < vols[i - 1] && closes[i - 1] > 1e-12) {
                        val next = acc * (1.0 + (closes[i] - closes[i - 1]) / closes[i - 1])
                        if (next.isFinite()) acc = next
                    }
                    nvi[i] = VelaClassicMath.clean(acc)
                }
                subPanes += SubPaneModel(id, "Negative Volume Index", listOf(SubPaneSeries("nvi", "NVI", nvi, 0xFF818CF8, strokeWidthDp = 1.5f)))
                legend += "NVI" to 0xFF818CF8
            }
            "vela-pvi" -> {
                val pvi = MutableList<Double?>(n) { 1000.0 }
                var acc = 1000.0
                for (i in 1 until n) {
                    if (vols[i].isFinite() && vols[i - 1].isFinite() && closes[i].isFinite() && closes[i - 1].isFinite() && vols[i] > vols[i - 1] && closes[i - 1] > 1e-12) {
                        val next = acc * (1.0 + (closes[i] - closes[i - 1]) / closes[i - 1])
                        if (next.isFinite()) acc = next
                    }
                    pvi[i] = VelaClassicMath.clean(acc)
                }
                subPanes += SubPaneModel(id, "Positive Volume Index", listOf(SubPaneSeries("pvi", "PVI", pvi, 0xFF34D399, strokeWidthDp = 1.5f)))
                legend += "PVI" to 0xFF34D399
            }
            "vela-pvt" -> {
                val pvt = MutableList<Double?>(n) { 0.0 }
                var acc = 0.0
                for (i in 1 until n) {
                    if (closes[i].isFinite() && closes[i - 1].isFinite() && vols[i].isFinite() && closes[i - 1] > 1e-12) {
                        val delta = ((closes[i] - closes[i - 1]) / closes[i - 1]) * vols[i]
                        if (delta.isFinite()) acc += delta
                    }
                    pvt[i] = VelaClassicMath.clean(acc)
                }
                subPanes += SubPaneModel(id, "Price Volume Trend", listOf(SubPaneSeries("pvt", "PVT", pvt, 0xFF60A5FA, strokeWidthDp = 1.5f)))
                legend += "PVT" to 0xFF60A5FA
            }
            "vela-vol-osc" -> {
                val e5 = IndicatorMath.ema(vols, 5)
                val e10 = IndicatorMath.ema(vols, 10)
                val vo = List(n) { i ->
                    val a = e5[i]; val b = e10[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean(((a - b) / b) * 100.0) else null
                }
                subPanes += SubPaneModel(id, "Volume Oscillator (5/10)", listOf(SubPaneSeries("vosc", "VolOsc%", vo, 0xFF2DD4BF, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "Vol Osc" to 0xFF2DD4BF
            }
            "vela-pvo" -> {
                val e12 = IndicatorMath.ema(vols, 12)
                val e26 = IndicatorMath.ema(vols, 26)
                val pvo = List(n) { i ->
                    val a = e12[i]; val b = e26[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean(((a - b) / b) * 100.0) else null
                }
                val sig = IndicatorMath.ema(pvo, 9)
                val hist = List(n) { i -> val a = pvo[i]; val b = sig[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(
                    id, "PVO (12, 26, 9)",
                    listOf(
                        SubPaneSeries("pvo-h", "Hist", hist, 0xFF38BDF8, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(hist)),
                        SubPaneSeries("pvo-m", "PVO", pvo, 0xFF38BDF8, strokeWidthDp = 1.5f),
                        SubPaneSeries("pvo-s", "Sig", sig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "PVO" to 0xFF38BDF8
            }
            "vela-vfi" -> {
                val len = min(130, max(20, n - 2))
                val inter = List(n) { i ->
                    if (i == 0 || !hlc3[i].isFinite() || !hlc3[i - 1].isFinite() || hlc3[i] <= 0.0 || hlc3[i - 1] <= 0.0) null
                    else VelaClassicMath.clean(ln(hlc3[i]) - ln(hlc3[i - 1]))
                }
                val vinter = IndicatorMath.stdev(inter, min(30, max(10, n - 1)))
                val vave = IndicatorMath.sma(vols, len)
                val vcp = List(n) { i ->
                    val dt = inter[i]; val vi = vinter[i]; val va = vave[i]
                    if (dt == null || vi == null || va == null || va <= 1e-12) null
                    else {
                        val cutoff = 0.2 * vi
                        val vc = min(vols[i], va * 2.5)
                        when { dt > cutoff -> vc; dt < -cutoff -> -vc; else -> 0.0 }
                    }
                }
                val sumVcp = VelaClassicMath.rollingSum(vcp, len)
                val rawVfi = List(n) { i -> val s = sumVcp[i]; val va = vave[i]; if (s != null && va != null && va > 1e-12) VelaClassicMath.clean(s / va) else null }
                val vfi = IndicatorMath.ema(rawVfi, 3)
                subPanes += SubPaneModel(id, "Volume Flow (VFI)", listOf(SubPaneSeries("vfi", "VFI", vfi, 0xFF10B981, strokeWidthDp = 1.6f)), refLevels = listOf(0.0))
                legend += "VFI" to 0xFF10B981
            }
            "vela-intraday-intensity" -> {
                val ii = List(n) { i ->
                    val b = bars[i]; val rng = b.high - b.low
                    if (rng > 1e-12) VelaClassicMath.clean(((2.0 * b.close - b.high - b.low) / rng) * b.volume) else 0.0
                }
                val sumIi = VelaClassicMath.rollingSum(ii, 21)
                val sumV = VelaClassicMath.rollingSum(vols, 21)
                val iii = List(n) { i ->
                    val a = sumIi[i]; val b = sumV[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean((a / b) * 100.0) else null
                }
                subPanes += SubPaneModel(id, "Intraday Intensity (21)", listOf(SubPaneSeries("iii", "III%", iii, 0xFFC084FC, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "III(21)" to 0xFFC084FC
            }
            else -> return false
        }
        return true
    }

    private fun computeAccumDist(bars: List<MarketBar>): List<Double?> {
        val out = MutableList<Double?>(bars.size) { 0.0 }
        var acc = 0.0
        for (i in bars.indices) {
            val b = bars[i]
            val rng = b.high - b.low
            val mfm = if (rng > 1e-12) ((b.close - b.low) - (b.high - b.close)) / rng else 0.0
            val delta = mfm * b.volume
            if (delta.isFinite()) acc += delta
            out[i] = VelaClassicMath.clean(acc)
        }
        return out
    }
}
