package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartRangePositionHelperTest {
    private fun bar(idx: Int, high: Double, low: Double, close: Double = (high + low) / 2.0): MarketBar = MarketBar(
        time = idx * 60_000L,
        open = close,
        high = high,
        low = low,
        close = close,
        volume = 1_000.0,
    )

    @Test
    fun returnsNullForTooFewOrFlatOrInvalidBars() {
        val tooFew = (0 until 4).map { bar(it, 110.0, 90.0) }
        assertNull(ChartRangePositionHelper.evaluate(tooFew))

        val flat = (0 until 10).map { bar(it, 100.0, 100.0, 100.0) }
        assertNull(ChartRangePositionHelper.evaluate(flat))

        val invalid = (0 until 6).map { bar(it, Double.NaN, 90.0, 95.0) }
        assertNull(ChartRangePositionHelper.evaluate(invalid))
    }

    @Test
    fun classifiesPremiumEquilibriumDiscountAndRespectsLookback() {
        val bars = listOf(
            bar(0, 500.0, 50.0, 100.0), // outside lookback=5 -> ignored!
            bar(1, 200.0, 100.0, 150.0),
            bar(2, 180.0, 120.0, 150.0),
            bar(3, 190.0, 110.0, 150.0),
            bar(4, 175.0, 125.0, 150.0),
            bar(5, 160.0, 140.0, 150.0),
        )

        val eq = ChartRangePositionHelper.evaluate(bars, currentPrice = 150.0, lookbackBars = 5)
        assertNotNull(eq)
        assertEquals(200.0, eq.swingHigh)
        assertEquals(100.0, eq.swingLow)
        assertEquals(SmcRangeZone.EQUILIBRIUM, eq.zone)
        assertTrue(abs(eq.rangePct - 50.0) < 1e-6)
        assertTrue(abs(eq.distFromHighPct - (-25.0)) < 1e-6)
        assertTrue(abs(eq.distFromLowPct - 50.0) < 1e-6)

        val prem = ChartRangePositionHelper.evaluate(bars, currentPrice = 185.0, lookbackBars = 5)
        assertNotNull(prem)
        assertEquals(SmcRangeZone.PREMIUM, prem.zone)
        assertTrue(abs(prem.rangePct - 85.0) < 1e-6)

        val disc = ChartRangePositionHelper.evaluate(bars, currentPrice = 120.0, lookbackBars = 5)
        assertNotNull(disc)
        assertEquals(SmcRangeZone.DISCOUNT, disc.zone)
        assertTrue(abs(disc.rangePct - 20.0) < 1e-6)

        // Breakout above swing high clamps rangePct to 100%
        val breakout = ChartRangePositionHelper.evaluate(bars, currentPrice = 220.0, lookbackBars = 5)
        assertNotNull(breakout)
        assertEquals(100.0, breakout.rangePct)
        assertTrue(breakout.distFromHighPct > 0.0)
    }

    @Test
    fun allFiveLanguagesHaveDistinctZoneLabelsAndFormattedPill() {
        SmcRangeZone.entries.forEach { zone ->
            val set = AppLang.entries.map { ChartRangePositionHelper.zoneLabel(zone, it) }.toSet()
            assertEquals(5, set.size, "Expected 5 distinct labels for $zone, got $set")
        }
        val bars = (0 until 10).map { bar(it, 120.0, 80.0, 110.0) }
        val summary = ChartRangePositionHelper.evaluate(bars, currentPrice = 110.0)
        assertNotNull(summary)
        val enPill = ChartRangePositionHelper.pillText(summary, AppLang.EN)
        assertTrue(enPill.startsWith("PREM 75%"), "Unexpected pill: $enPill")
        assertTrue(enPill.contains("H-8.3%"))
        assertTrue(enPill.contains("L+37.5%"))
    }
}
