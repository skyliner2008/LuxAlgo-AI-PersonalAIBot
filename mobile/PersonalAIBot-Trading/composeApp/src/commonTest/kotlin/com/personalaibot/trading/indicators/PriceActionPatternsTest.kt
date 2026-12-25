package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PriceActionPatternsTest {

    private fun bar(idx: Int, open: Double, high: Double, low: Double, close: Double, vol: Double = 100.0): MarketBar =
        MarketBar(time = 1_704_067_200_000L + idx * 900_000L, open = open, high = high, low = low, close = close, volume = vol)

    @Test
    fun detectsBullishAndBearishEngulfing() {
        val bars = listOf(
            bar(0, 100.0, 101.0, 99.0, 100.2),
            // Bearish candle followed by decisive Bullish Engulfing
            bar(1, 102.0, 102.5, 99.5, 100.0),
            bar(2, 99.5, 103.5, 99.0, 103.2),
            // Small doji pause
            bar(3, 103.2, 103.8, 102.8, 103.3),
            // Bullish candle followed by decisive Bearish Engulfing
            bar(4, 102.0, 104.5, 101.8, 104.0),
            bar(5, 104.4, 104.8, 100.8, 101.0),
        )
        val out = mutableListOf<OverlayMarker>()
        IndicatorEngine.computePriceActionPatterns(bars, out, lookbackSwing = 10)

        val bull = out.firstOrNull { it.barIndex == 2 }
        val bear = out.firstOrNull { it.barIndex == 5 }
        assertTrue(bull != null, "Expected bullish engulfing at bar 2, got $out")
        assertEquals("EG↑", bull.text)
        assertFalse(bull.isAbove)
        assertTrue(bear != null, "Expected bearish engulfing at bar 5, got $out")
        assertEquals("EG↓", bear.text)
        assertTrue(bear.isAbove)
    }

    @Test
    fun detectsHammerAndShootingStarPinBars() {
        val bars = listOf(
            bar(0, 100.0, 101.0, 99.0, 100.1),
            // Bullish Pin-Bar (Hammer): range=12, body=1 in top third, lowerWick=10, upperWick=1
            bar(1, 100.0, 102.0, 90.0, 101.0),
            // Neutral connector bar
            bar(2, 101.0, 102.0, 100.0, 100.8),
            // Bearish Pin-Bar (Shooting Star): range=14, body=1 in bottom third, upperWick=12, lowerWick=1
            bar(3, 100.0, 112.0, 98.0, 99.0),
        )
        val out = mutableListOf<OverlayMarker>()
        IndicatorEngine.computePriceActionPatterns(bars, out, lookbackSwing = 10)

        val hammer = out.firstOrNull { it.barIndex == 1 }
        val star = out.firstOrNull { it.barIndex == 3 }
        assertTrue(hammer != null, "Expected bullish pin-bar at bar 1, got $out")
        assertEquals("PN↑", hammer.text)
        assertFalse(hammer.isAbove)
        assertTrue(star != null, "Expected bearish pin-bar at bar 3, got $out")
        assertEquals("PN↓", star.text)
        assertTrue(star.isAbove)
    }

    @Test
    fun detectsBullishAndBearishLiquiditySweepsWithoutLookahead() {
        val bars = mutableListOf<MarketBar>()
        // 10-bar range [98..105]
        for (i in 0 until 10) {
            bars += bar(i, 101.0, 105.0, 98.0, 101.2)
        }
        // Bar 10: Bullish Sweep below 98 (low=94, close=99.2, lowerWick=5.2 vs range=6.0)
        // Also engulfs? No, bar 9 is green. Priority sweep verified separately below.
        bars += bar(10, 99.0, 100.0, 94.0, 99.2)
        // Bar 11: Bearish Sweep above 105 (high=109, close=103.8, upperWick=5.2 vs range=6.0)
        bars += bar(11, 103.9, 109.0, 103.0, 103.8)
        // Bar 12: Genuine breakout below range (closes at 92 < 94) -> NOT a sweep
        bars += bar(12, 99.0, 99.5, 91.5, 92.0)

        val out = mutableListOf<OverlayMarker>()
        IndicatorEngine.computePriceActionPatterns(bars, out, lookbackSwing = 10)

        val bullSweep = out.firstOrNull { it.barIndex == 10 }
        val bearSweep = out.firstOrNull { it.barIndex == 11 }
        assertTrue(bullSweep != null, "Expected bull sweep at bar 10, got $out")
        assertEquals("SW↑", bullSweep.text)
        assertFalse(bullSweep.isAbove)
        assertTrue(bearSweep != null, "Expected bear sweep at bar 11, got $out")
        assertEquals("SW↓", bearSweep.text)
        assertTrue(bearSweep.isAbove)
        assertTrue(out.none { it.barIndex == 12 && it.text.startsWith("SW") }, "Breakout close outside range must not emit sweep")
    }

    @Test
    fun ignoresFlatNoiseCapsMarkersAndWiresIntoBundle() {
        // Flat identical bars + NaN bar emit zero markers
        val flat = (0 until 15).map { i -> bar(i, 100.0, 100.0, 100.0, 100.0) } +
            bar(15, Double.NaN, 102.0, 98.0, 100.0)
        val flatOut = mutableListOf<OverlayMarker>()
        IndicatorEngine.computePriceActionPatterns(flat, flatOut)
        assertTrue(flatOut.isEmpty(), "Flat & NaN bars must emit 0 markers, got $flatOut")

        // Sweep wins over Engulfing on the same bar
        val combo = mutableListOf<MarketBar>()
        for (i in 0 until 10) combo += bar(i, 101.0, 105.0, 98.0, 100.0)
        // Bearish prev bar 9 (101->100); bar 10 sweeps low=95, closes=102 (engulfs prev body & sweeps priorLow=98)
        combo += bar(10, 99.5, 102.2, 95.0, 102.0)
        val comboOut = mutableListOf<OverlayMarker>()
        IndicatorEngine.computePriceActionPatterns(combo, comboOut, lookbackSwing = 10)
        assertEquals("SW↑", comboOut.firstOrNull { it.barIndex == 10 }?.text)

        // Generate 64 alternating engulfing bars (~32 raw signals) and assert exact maxMarkers cap == 24 + bundle wiring
        val many = mutableListOf<MarketBar>()
        for (i in 0 until 64) {
            if (i % 2 == 0) many += bar(i, 101.0, 101.5, 99.5, 100.0)
            else many += bar(i, 99.4, 102.8, 99.0, 102.5)
        }
        val bundle = IndicatorEngine.computeBundle(many, setOf("pa-patterns"))
        assertEquals(24, bundle.markers.size, "Expected marker cap == 24, got ${bundle.markers.size}")
        assertTrue(bundle.legendChips.any { it.first == "PA/Sweep" }, "Expected PA/Sweep legend chip")
    }
}
