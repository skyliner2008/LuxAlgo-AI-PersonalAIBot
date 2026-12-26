package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartBreakoutProxHelperTest {

    private fun bars24(): List<MarketBar> = List(24) { i ->
        MarketBar(
            time = i.toLong() * 60_000L,
            open = 100.0,
            high = 100.0 + if (i == 10) 10.0 else 2.0, // sessionHigh = 110
            low = 100.0 - if (i == 5) 10.0 else 2.0, // sessionLow = 90
            close = 100.0,
        )
    }

    @Test
    fun detectsAtHighBreakoutAtLowAndMidRange() {
        val bars = bars24()

        val atHigh = ChartBreakoutProxHelper.evaluate(bars, currentPrice = 109.8) // -0.18% from 110
        assertNotNull(atHigh)
        assertEquals(ChartBreakoutZone.AT_HIGH, atHigh.zone)
        assertFalse(atHigh.isBreakout)

        val brkHigh = ChartBreakoutProxHelper.evaluate(bars, currentPrice = 110.5) // +0.45% above 110
        assertNotNull(brkHigh)
        assertEquals(ChartBreakoutZone.AT_HIGH, brkHigh.zone)
        assertTrue(brkHigh.isBreakout)

        val atLow = ChartBreakoutProxHelper.evaluate(bars, currentPrice = 90.2) // +0.22% from 90
        assertNotNull(atLow)
        assertEquals(ChartBreakoutZone.AT_LOW, atLow.zone)
        assertFalse(atLow.isBreakout)

        val mid = ChartBreakoutProxHelper.evaluate(bars, currentPrice = 100.0)
        assertNotNull(mid)
        assertEquals(ChartBreakoutZone.MID_RANGE, mid.zone)
        assertFalse(mid.isBreakout)
    }

    @Test
    fun returnsNullOnTooFewBars() {
        assertNull(ChartBreakoutProxHelper.evaluate(bars24().take(4), currentPrice = 100.0))
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val hi = ChartBreakoutProxEval(ChartBreakoutZone.AT_HIGH, 110.0, 90.0, -0.18, 22.0, false, 24)
        val lo = ChartBreakoutProxEval(ChartBreakoutZone.AT_LOW, 110.0, 90.0, -18.0, 0.22, false, 24)
        val mid = ChartBreakoutProxEval(ChartBreakoutZone.MID_RANGE, 110.0, 90.0, -9.1, 11.1, false, 24)
        assertEquals(5, AppLang.entries.map { ChartBreakoutProxHelper.pillText(hi, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartBreakoutProxHelper.pillText(lo, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartBreakoutProxHelper.pillText(mid, it) }.toSet().size)
    }
}
