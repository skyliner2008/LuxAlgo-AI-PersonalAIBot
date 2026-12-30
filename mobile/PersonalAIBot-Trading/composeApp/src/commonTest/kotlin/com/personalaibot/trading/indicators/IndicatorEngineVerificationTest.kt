package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Cross-language Mathematical Verification Suite:
 * Compares Kotlin `IndicatorMath` & `IndicatorEngine` directly against exact
 * 16-digit double-precision golden values computed by LuxAlgo Vela's canonical
 * TypeScript implementations (`repos/Vela/src/core/native-indicators/classics/`).
 */
class IndicatorEngineVerificationTest {

    private fun deterministic60Bars(): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var px = 100.0
        val baseTime = 1704067200000L // 2024-01-01T00:00:00Z
        for (i in 0 until 60) {
            val delta = sin(i * 0.45) * 3.2 + cos(i * 0.17) * 1.4
            val open = px
            val close = px + delta
            val high = max(open, close) + 1.1 + (i % 4) * 0.35
            val low = min(open, close) - 1.0 - (i % 3) * 0.30
            val volume = 1000.0 + (i % 7) * 250.0
            px = close
            out += MarketBar(time = baseTime + i * 900_000L, open = open, high = high, low = low, close = close, volume = volume)
        }
        return out
    }

    private fun assertNear(expected: Double, actual: Double?, tol: Double = 1e-6, label: String) {
        assertNotNull(actual, "$label must not be null")
        assertTrue(abs(expected - actual) <= tol, "$label mismatch: expected=$expected actual=$actual diff=${abs(expected - actual)}")
    }

    @Test
    fun verifyClassicFormulasMatchVelaReferenceTo1e6() {
        val bars = deterministic60Bars()
        val closes = bars.map { it.close }
        val last = bars.lastIndex

        assertNear(110.16379293462356, IndicatorMath.sma(closes, 20)[last], label = "SMA(20)")
        assertNear(107.4512962788234, IndicatorMath.ema(closes, 20)[last], label = "EMA(20)")
        assertNear(107.97810144881532, IndicatorMath.rma(closes, 14)[last], label = "Wilder RMA(14)")
        assertNear(7.760773324385453, IndicatorMath.stdev(closes, 20)[last], label = "Pop StdDev(20)")

        val (_, bbUp, bbLo) = IndicatorMath.bollinger(closes, 20, 2.0)
        assertNear(125.68533958339447, bbUp[last], label = "BB Upper(20,2)")
        assertNear(94.64224628585265, bbLo[last], label = "BB Lower(20,2)")

        assertNear(5.1662787074612195, IndicatorMath.atr(bars, 14)[last], label = "Wilder ATR(14)")
        assertNear(41.91937903698005, IndicatorMath.rsi(closes, 14)[last], label = "Wilder RSI(14)")

        val (mLine, mSig, mHist) = IndicatorMath.macd(closes, 12, 26, 9)
        assertNear(-2.2178317523607376, mLine[last], label = "MACD Line")
        assertNear(-0.49577103279302415, mSig[last], label = "MACD Signal")
        assertNear(-1.7220607195677133, mHist[last], label = "MACD Hist")

        val (stK, stD) = IndicatorMath.stochastic(bars, 14, 3, 3)
        assertNear(13.076639420896788, stK[last], label = "Stochastic %K(14,3)")
        assertNear(9.22959820987195, stD[last], label = "Stochastic %D(3)")

        val (adxLine, plusDi, minusDi) = IndicatorMath.adx(bars, 14, 14)
        assertNear(23.322311191030636, adxLine[last], label = "Wilder ADX(14)")
        assertNear(18.76483082434117, plusDi[last], label = "+DI(14)")
        assertNear(24.63312192349529, minusDi[last], label = "-DI(14)")

        assertNear(46.68020872588675, IndicatorMath.mfi(bars, 14)[last], label = "MFI(14)")
        assertNear(113.81845244046453, IndicatorMath.parabolicSar(bars, 0.02, 0.02, 0.2)[last], label = "Parabolic SAR")

        val (stUp, stDn) = IndicatorMath.supertrend(bars, 10, 3.0)
        assertEquals(null, stUp[last], "SuperTrend last bar should be downtrend")
        assertNear(115.19286435992623, stDn[last], label = "SuperTrend(10,3)")

        val (vwapMid, vwapUp, _) = IndicatorMath.vwap(bars)
        assertNear(109.04732332065159, vwapMid[last], label = "VWAP Mid")
        assertNear(116.71603806955761, vwapUp[last], label = "VWAP +1σ")
    }

    @Test
    fun verifySmcV156AndPineImporterProduceValidOutputs() {
        val bars = deterministic60Bars()
        val allIds = IndicatorEngine.catalog.map { it.id }.toSet()
        val bundle = IndicatorEngine.computeBundle(bars, allIds)

        assertTrue(bundle.lines.isNotEmpty(), "Overlay lines must be computed")
        assertTrue(bundle.bands.isNotEmpty(), "Overlay bands (BB/KC/DC/Ichimoku) must be computed")
        assertTrue(bundle.boxes.isNotEmpty(), "SMC/OB/FVG/V15.6 boxes must be computed")
        assertTrue(bundle.hLines.isNotEmpty(), "BOS/CHoCH/Liquidity/Pivot hLines must be computed")
        assertTrue(bundle.vpvrBuckets.size == 24, "VPVR must compute 24 price buckets with 1 POC")
        assertEquals(1, bundle.vpvrBuckets.count { it.isPoc })
        assertTrue(bundle.subPanes.size >= 7, "Sub-panes must include Volume, RSI, MACD, Stoch, ATR, ADX, MFI, OBV")

        // Verify OnDevicePineEngine detects user's V15.6 script & custom Pine scripts
        val sampleV156 = """
            //@version=6
            indicator("SMC & Multi-TF Order Blocks Sweeps V15.6", overlay=true)
            showMTFOBWall = input.bool(true, 'Show MTF OB Wall')
            netBiasOverThresh = input.float(4.4, 'Overextended')
        """.trimIndent()
        val meta = OnDevicePineEngine.parseMetadata(sampleV156, "SMC_V15_6.pine")
        assertEquals("SMC & Multi-TF Order Blocks Sweeps V15.6", meta.title)
        assertTrue(meta.detectedFeatures.any { "V15.6" in it })

        val pineRes = OnDevicePineEngine.evaluate(
            CustomPineScript("pine-v156", meta.title, "SMC_V15_6.pine", sampleV156, true),
            bars,
        )
        assertTrue(pineRes.boxes.isNotEmpty() || pineRes.hLines.isNotEmpty(), "V15.6 Pine evaluation must produce walls/structure")
    }

    @Test
    fun sparseBarsAndZeroVolumeProduceZeroNaNOutputs() {
        val allIds = IndicatorEngine.catalog.map { it.id }.toSet()
        val sparseBars = listOf(
            MarketBar(time = 1_000L, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 0.0),
            MarketBar(time = 2_000L, open = 101.0, high = 103.0, low = 100.0, close = 102.0, volume = 0.0),
            MarketBar(time = 3_000L, open = 102.0, high = 102.5, low = 101.0, close = 101.5, volume = 0.0),
            MarketBar(time = 4_000L, open = 101.5, high = 104.0, low = 101.0, close = 103.0, volume = 0.0),
        )
        val sparseBundle = IndicatorEngine.computeBundle(sparseBars, allIds)
        assertTrue(sparseBundle.lines.isEmpty() && sparseBundle.subPanes.isEmpty(), "<5 bars must return empty bundle safely")

        val zeroAndNanVolBars = deterministic60Bars().mapIndexed { i, b ->
            when {
                i % 5 == 0 -> b.copy(volume = Double.NaN)
                i % 7 == 0 -> b.copy(volume = -10.0)
                else -> b.copy(volume = 0.0)
            }
        }
        val mfi = IndicatorMath.mfi(zeroAndNanVolBars, 14)
        val obv = IndicatorMath.obv(zeroAndNanVolBars)
        assertTrue(mfi.all { it == null || it.isFinite() }, "MFI must never emit NaN/Infinity on zero/NaN volume")
        assertTrue(obv.all { it == null || it.isFinite() }, "OBV must never emit NaN/Infinity on zero/NaN volume")

        val bundle = IndicatorEngine.computeBundle(zeroAndNanVolBars, setOf("volume", "mfi-14", "obv", "vwap"))
        assertTrue(bundle.subPanes.all { p -> p.series.all { s -> s.values.all { it == null || it.isFinite() } } })
        assertTrue(bundle.lines.all { l -> l.values.all { it == null || it.isFinite() } })
    }
}
