package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min

/**
 * Pure KMP computation helper for classic Vela momentum & oscillator sub-pane studies.
 * Extracted from `VelaClassicOscillators.kt` (Cycle 365) so every non-i18n/non-test Mobile
 * Kotlin file sits `<= 900` lines with zero duplicate histogram color helpers.
 */
internal object VelaMomentumOscillators {

    fun tryCompute(
        id: String,
        bars: List<MarketBar>,
        closes: List<Double>,
        highs: List<Double>,
        lows: List<Double>,
        hl2: List<Double>,
        hlc3: List<Double>,
        subPanes: MutableList<SubPaneModel>,
        legend: MutableList<Pair<String, Long>>,
    ): Boolean {
        val n = bars.size
        when (id) {
            "vela-linreg-slope" -> {
                val sl = VelaClassicMath.linearRegression(closes, 14).slope
                subPanes += SubPaneModel(
                    id, "LinReg Slope (14)",
                    listOf(SubPaneSeries("lrs", "Slope", sl, 0xFF38BDF8, isHistogram = true, perBarColors = VelaClassicOscillators.twoColorHist(sl))),
                    refLevels = listOf(0.0),
                )
                legend += "LR Slope" to 0xFF38BDF8
            }
            "vela-percent-b" -> {
                val (_, up, lo) = IndicatorMath.bollinger(closes, 20, 2.0)
                val pb = List(n) { i ->
                    val u = up[i]; val l = lo[i]
                    if (u != null && l != null && u - l > 1e-12) VelaClassicMath.clean((closes[i] - l) / (u - l)) else null
                }
                subPanes += SubPaneModel(id, "Bollinger %B", listOf(SubPaneSeries("bbpb", "%B", pb, 0xFF60A5FA, strokeWidthDp = 1.6f)), refLevels = listOf(1.0, 0.5, 0.0))
                legend += "BB %B" to 0xFF60A5FA
            }
            "vela-bandwidth" -> {
                val (mid, up, lo) = IndicatorMath.bollinger(closes, 20, 2.0)
                val bw = List(n) { i ->
                    val m = mid[i]; val u = up[i]; val l = lo[i]
                    if (m != null && u != null && l != null && abs(m) > 1e-12) VelaClassicMath.clean(((u - l) / m) * 100.0) else null
                }
                subPanes += SubPaneModel(id, "Bollinger Width (%)", listOf(SubPaneSeries("bbw", "Width%", bw, 0xFFA78BFA, strokeWidthDp = 1.6f)))
                legend += "BB Width" to 0xFFA78BFA
            }
            "vela-gator-osc" -> {
                val jaw = VelaClassicMath.shift(IndicatorMath.rma(hl2, 13), 8)
                val teeth = VelaClassicMath.shift(IndicatorMath.rma(hl2, 8), 5)
                val lips = VelaClassicMath.shift(IndicatorMath.rma(hl2, 5), 3)
                val upper = List(n) { i -> val j = jaw[i]; val t = teeth[i]; if (j != null && t != null) VelaClassicMath.clean(abs(j - t)) else null }
                val lower = List(n) { i -> val t = teeth[i]; val l = lips[i]; if (t != null && l != null) VelaClassicMath.clean(-abs(t - l)) else null }
                subPanes += SubPaneModel(
                    id, "Gator Oscillator",
                    listOf(
                        SubPaneSeries("gat-u", "Upper", upper, 0xFF00D69F, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(upper)),
                        SubPaneSeries("gat-l", "Lower", lower, 0xFFFF5252, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(lower)),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "Gator" to 0xFF00D69F
            }
            "vela-stoch-rsi" -> {
                val r = IndicatorMath.rsi(closes, 14)
                val raw = VelaClassicMath.stochNormalize(r, 14)
                val k = IndicatorMath.sma(raw, 3)
                val d = IndicatorMath.sma(k, 3)
                subPanes += SubPaneModel(
                    id, "Stochastic RSI (14)",
                    listOf(
                        SubPaneSeries("srsi-k", "%K", k, 0xFF38BDF8, strokeWidthDp = 1.5f),
                        SubPaneSeries("srsi-d", "%D", d, 0xFFF59E0B, strokeWidthDp = 1.3f),
                    ),
                    refLevels = listOf(80.0, 20.0),
                    fixedMin = 0.0,
                    fixedMax = 100.0,
                )
                legend += "StochRSI" to 0xFF38BDF8
            }
            "vela-ppo" -> {
                val fast = IndicatorMath.ema(closes, 12)
                val slow = IndicatorMath.ema(closes, 26)
                val ppo = List(n) { i ->
                    val f = fast[i]; val s = slow[i]
                    if (f != null && s != null && abs(s) > 1e-12) VelaClassicMath.clean(((f - s) / s) * 100.0) else null
                }
                val sig = IndicatorMath.ema(ppo, 9)
                val hist = List(n) { i -> val a = ppo[i]; val b = sig[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(
                    id, "PPO (12, 26, 9)",
                    listOf(
                        SubPaneSeries("ppo-h", "Hist", hist, 0xFF00D69F, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(hist)),
                        SubPaneSeries("ppo-m", "PPO", ppo, 0xFF22D3EE, strokeWidthDp = 1.5f),
                        SubPaneSeries("ppo-s", "Sig", sig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "PPO" to 0xFF22D3EE
            }
            "vela-ao" -> {
                val s5 = IndicatorMath.sma(hl2, 5)
                val s34 = IndicatorMath.sma(hl2, 34)
                val ao = List(n) { i -> val a = s5[i]; val b = s34[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(
                    id, "Awesome Oscillator",
                    listOf(SubPaneSeries("ao", "AO", ao, 0xFF00D69F, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(ao))),
                    refLevels = listOf(0.0),
                )
                legend += "AO" to 0xFF00D69F
            }
            "vela-ac" -> {
                val s5 = IndicatorMath.sma(hl2, 5)
                val s34 = IndicatorMath.sma(hl2, 34)
                val ao = List(n) { i -> val a = s5[i]; val b = s34[i]; if (a != null && b != null) a - b else null }
                val aoSma = IndicatorMath.sma(ao, 5)
                val ac = List(n) { i -> val a = ao[i]; val b = aoSma[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(
                    id, "Accelerator Osc (AC)",
                    listOf(SubPaneSeries("ac", "AC", ac, 0xFF34D399, isHistogram = true, perBarColors = VelaClassicOscillators.fourColorHist(ac))),
                    refLevels = listOf(0.0),
                )
                legend += "AC" to 0xFF34D399
            }
            "vela-cci" -> {
                val ma = IndicatorMath.sma(hlc3, 20)
                val cci = MutableList<Double?>(n) { null }
                for (i in 19 until n) {
                    val m = ma[i] ?: continue
                    var mad = 0.0
                    for (k in (i - 19)..i) mad += abs(hlc3[k] - m)
                    mad /= 20.0
                    if (mad > 1e-12) cci[i] = VelaClassicMath.clean((hlc3[i] - m) / (0.015 * mad))
                }
                subPanes += SubPaneModel(id, "CCI (20)", listOf(SubPaneSeries("cci", "CCI", cci, 0xFFF59E0B, strokeWidthDp = 1.5f)), refLevels = listOf(100.0, 0.0, -100.0))
                legend += "CCI(20)" to 0xFFF59E0B
            }
            "vela-williams-r" -> {
                val hh = IndicatorMath.highest(highs, 14)
                val ll = IndicatorMath.lowest(lows, 14)
                val wr = List(n) { i ->
                    val h = hh[i]; val l = ll[i]
                    if (h != null && l != null && h - l > 1e-12) VelaClassicMath.clean(((h - closes[i]) / (h - l)) * -100.0) else null
                }
                subPanes += SubPaneModel(id, "Williams %R (14)", listOf(SubPaneSeries("wr", "%R", wr, 0xFFFB7185, strokeWidthDp = 1.5f)), refLevels = listOf(-20.0, -80.0), fixedMin = -100.0, fixedMax = 0.0)
                legend += "Will %R" to 0xFFFB7185
            }
            "vela-cmo" -> {
                val c = VelaClassicMath.cmo(closes, 9)
                subPanes += SubPaneModel(id, "CMO (9)", listOf(SubPaneSeries("cmo", "CMO", c, 0xFFC084FC, strokeWidthDp = 1.5f)), refLevels = listOf(50.0, 0.0, -50.0), fixedMin = -100.0, fixedMax = 100.0)
                legend += "CMO(9)" to 0xFFC084FC
            }
            "vela-connors-rsi" -> {
                val rsi3 = IndicatorMath.rsi(closes, 3)
                val streaks = MutableList<Double?>(n) { 0.0 }
                for (i in 1 until n) {
                    val prev = streaks[i - 1] ?: 0.0
                    streaks[i] = when {
                        closes[i] > closes[i - 1] -> if (prev > 0.0) prev + 1.0 else 1.0
                        closes[i] < closes[i - 1] -> if (prev < 0.0) prev - 1.0 else -1.0
                        else -> 0.0
                    }
                }
                val streakRsi = IndicatorMath.rsi(streaks.map { it ?: 0.0 }, 2)
                val roc1 = VelaClassicMath.roc(closes, 1)
                val crsi = MutableList<Double?>(n) { null }
                val lookback = min(100, max(10, n - 1))
                for (i in lookback until n) {
                    val a = rsi3[i]; val b = streakRsi[i]; val curR = roc1[i]
                    if (a == null || b == null || curR == null) continue
                    var less = 0
                    for (k in (i - lookback) until i) {
                        val v = roc1[k] ?: continue
                        if (v < curR) less++
                    }
                    val pctRank = (less.toDouble() / lookback.toDouble()) * 100.0
                    crsi[i] = VelaClassicMath.clean((a + b + pctRank) / 3.0)
                }
                subPanes += SubPaneModel(id, "Connors RSI", listOf(SubPaneSeries("crsi", "CRSI", crsi, 0xFF818CF8, strokeWidthDp = 1.5f)), refLevels = listOf(80.0, 50.0, 20.0), fixedMin = 0.0, fixedMax = 100.0)
                legend += "CRSI" to 0xFF818CF8
            }
            "vela-fisher" -> {
                val hh = IndicatorMath.highest(hl2, 9)
                val ll = IndicatorMath.lowest(hl2, 9)
                val fish = MutableList<Double?>(n) { null }
                val trig = MutableList<Double?>(n) { null }
                var valPrev = 0.0
                var fishPrev = 0.0
                for (i in 0 until n) {
                    val h = hh[i]; val l = ll[i]; val mid = hl2[i]
                    if (h == null || l == null || !h.isFinite() || !l.isFinite() || !mid.isFinite() || h - l <= 1e-12) continue
                    val raw = 0.66 * ((mid - l) / (h - l) - 0.5) + 0.67 * valPrev
                    if (!raw.isFinite()) continue
                    val clamped = raw.coerceIn(-0.999, 0.999)
                    val f = 0.5 * ln((1.0 + clamped) / (1.0 - clamped)) + 0.5 * fishPrev
                    if (!f.isFinite()) continue
                    valPrev = clamped
                    trig[i] = VelaClassicMath.clean(fishPrev)
                    fish[i] = VelaClassicMath.clean(f)
                    fishPrev = f
                }
                subPanes += SubPaneModel(
                    id, "Fisher Transform (9)",
                    listOf(
                        SubPaneSeries("fish", "Fisher", fish, 0xFF2DD4BF, strokeWidthDp = 1.6f),
                        SubPaneSeries("ftrig", "Trigger", trig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "Fisher" to 0xFF2DD4BF
            }
            "vela-trix" -> {
                val e1 = IndicatorMath.ema(closes, 18)
                val e2 = IndicatorMath.ema(e1, 18)
                val e3 = IndicatorMath.ema(e2, 18)
                val trix = List(n) { i ->
                    if (i == 0) null
                    else {
                        val a = e3[i]; val b = e3[i - 1]
                        if (a != null && b != null && abs(b) > 1e-12) VelaClassicMath.clean(((a - b) / b) * 100.0) else null
                    }
                }
                subPanes += SubPaneModel(id, "TRIX (18)", listOf(SubPaneSeries("trix", "TRIX", trix, 0xFFFB923C, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "TRIX(18)" to 0xFFFB923C
            }
            "vela-tsi" -> {
                val pc = List(n) { i -> if (i == 0) null else closes[i] - closes[i - 1] }
                val apc = pc.map { it?.let(::abs) }
                val num = IndicatorMath.ema(IndicatorMath.ema(pc, 25), 13)
                val den = IndicatorMath.ema(IndicatorMath.ema(apc, 25), 13)
                val tsi = List(n) { i ->
                    val a = num[i]; val b = den[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean(100.0 * a / b) else null
                }
                val sig = IndicatorMath.ema(tsi, 7)
                subPanes += SubPaneModel(
                    id, "TSI (25, 13)",
                    listOf(
                        SubPaneSeries("tsi", "TSI", tsi, 0xFF38BDF8, strokeWidthDp = 1.5f),
                        SubPaneSeries("tsi-s", "Sig", sig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "TSI" to 0xFF38BDF8
            }
            "vela-smi-ergodic" -> {
                val pc = List(n) { i -> if (i == 0) null else closes[i] - closes[i - 1] }
                val apc = pc.map { it?.let(::abs) }
                val num = IndicatorMath.ema(IndicatorMath.ema(pc, 20), 5)
                val den = IndicatorMath.ema(IndicatorMath.ema(apc, 20), 5)
                val smi = List(n) { i ->
                    val a = num[i]; val b = den[i]
                    if (a != null && b != null && b > 1e-12) VelaClassicMath.clean(a / b) else null
                }
                val sig = IndicatorMath.ema(smi, 5)
                val osc = List(n) { i -> val a = smi[i]; val b = sig[i]; if (a != null && b != null) VelaClassicMath.clean(a - b) else null }
                subPanes += SubPaneModel(
                    id, "SMI Ergodic",
                    listOf(
                        SubPaneSeries("smi-o", "Osc", osc, 0xFF06B6D4, isHistogram = true, perBarColors = VelaClassicOscillators.twoColorHist(osc)),
                        SubPaneSeries("smi", "SMI", smi, 0xFF38BDF8, strokeWidthDp = 1.4f),
                        SubPaneSeries("smi-s", "Sig", sig, 0xFFF59E0B, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "SMI Erg" to 0xFF06B6D4
            }
            "vela-stc" -> {
                val fast = IndicatorMath.ema(closes, 23)
                val slow = IndicatorMath.ema(closes, 50)
                val macdLine = List(n) { i -> val a = fast[i]; val b = slow[i]; if (a != null && b != null) a - b else null }
                val k1 = VelaClassicMath.stochNormalize(macdLine, 10)
                val d1 = IndicatorMath.ema(k1, 3)
                val k2 = VelaClassicMath.stochNormalize(d1, 10)
                val stc = IndicatorMath.ema(k2, 3)
                subPanes += SubPaneModel(id, "Schaff Trend Cycle", listOf(SubPaneSeries("stc", "STC", stc, 0xFFA855F7, strokeWidthDp = 1.6f)), refLevels = listOf(75.0, 25.0), fixedMin = 0.0, fixedMax = 100.0)
                legend += "STC" to 0xFFA855F7
            }
            "vela-kst" -> {
                val r1 = IndicatorMath.sma(VelaClassicMath.roc(closes, 10), 10)
                val r2 = IndicatorMath.sma(VelaClassicMath.roc(closes, 15), 10)
                val r3 = IndicatorMath.sma(VelaClassicMath.roc(closes, 20), 10)
                val r4 = IndicatorMath.sma(VelaClassicMath.roc(closes, 30), 15)
                val kst = List(n) { i ->
                    val a = r1[i]; val b = r2[i]; val c = r3[i]; val d = r4[i]
                    if (a != null && b != null && c != null && d != null) VelaClassicMath.clean(a + 2.0 * b + 3.0 * c + 4.0 * d) else null
                }
                val sig = IndicatorMath.sma(kst, 9)
                subPanes += SubPaneModel(
                    id, "Know Sure Thing (KST)",
                    listOf(
                        SubPaneSeries("kst", "KST", kst, 0xFF3B82F6, strokeWidthDp = 1.5f),
                        SubPaneSeries("kst-s", "Sig", sig, 0xFFFF5252, strokeWidthDp = 1.2f),
                    ),
                    refLevels = listOf(0.0),
                )
                legend += "KST" to 0xFF3B82F6
            }
            "vela-coppock" -> {
                val r14 = VelaClassicMath.roc(closes, 14)
                val r11 = VelaClassicMath.roc(closes, 11)
                val sum = List(n) { i -> val a = r14[i]; val b = r11[i]; if (a != null && b != null) a + b else null }
                val cop = VelaClassicMath.wma(sum, 10)
                subPanes += SubPaneModel(id, "Coppock Curve", listOf(SubPaneSeries("cop", "Coppock", cop, 0xFF10B981, strokeWidthDp = 1.6f)), refLevels = listOf(0.0))
                legend += "Coppock" to 0xFF10B981
            }
            "vela-dpo" -> {
                val len = 21
                val shiftBars = len / 2 + 1
                val ma = IndicatorMath.sma(closes, len)
                val dpo = List(n) { i ->
                    val prevIdx = i - shiftBars
                    val m = if (prevIdx in 0 until n) ma[prevIdx] else null
                    if (m != null) VelaClassicMath.clean(closes[i] - m) else null
                }
                subPanes += SubPaneModel(id, "DPO (21)", listOf(SubPaneSeries("dpo", "DPO", dpo, 0xFFEAB308, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "DPO(21)" to 0xFFEAB308
            }
            "vela-roc" -> {
                val r = VelaClassicMath.roc(closes, 9)
                subPanes += SubPaneModel(id, "ROC (9) %", listOf(SubPaneSeries("roc", "ROC", r, 0xFF38BDF8, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "ROC(9)" to 0xFF38BDF8
            }
            "vela-momentum" -> {
                val mom = List(n) { i -> if (i < 10) null else VelaClassicMath.clean(closes[i] - closes[i - 10]) }
                subPanes += SubPaneModel(id, "Momentum (10)", listOf(SubPaneSeries("mom", "MOM", mom, 0xFF60A5FA, strokeWidthDp = 1.5f)), refLevels = listOf(0.0))
                legend += "MOM(10)" to 0xFF60A5FA
            }
            else -> return false
        }
        return true
    }
}
