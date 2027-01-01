package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar

/**
 * Built-in oscillator & volume sub-pane computations extracted from `IndicatorEngine.kt`
 * (Wave 107, Cycle 601) so both files stay comfortably below 380 lines with strict acyclic DAG.
 */
internal object IndicatorSubPaneBuilder {
    fun appendBuiltInSubPanes(
        bars: List<MarketBar>,
        closes: List<Double>,
        activeIds: Set<String>,
        subPanes: MutableList<SubPaneModel>,
        legend: MutableList<Pair<String, Long>>,
    ) {
        if ("volume" in activeIds) {
            val volVals = bars.map { if (it.volume.isFinite() && it.volume >= 0.0) it.volume else 0.0 }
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
                if (v == null || !v.isFinite()) null
                else {
                    val prev = if (i > 0) hist[i - 1]?.takeIf { it.isFinite() } ?: 0.0 else 0.0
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
    }
}
