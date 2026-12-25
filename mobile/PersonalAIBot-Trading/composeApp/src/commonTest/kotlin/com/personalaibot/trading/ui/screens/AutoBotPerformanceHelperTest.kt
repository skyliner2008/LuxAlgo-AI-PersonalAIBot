package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotPerformanceHelperTest {

    @Test
    fun splitsLongVsShortWithStrictBreakevenAndExitMix() {
        val trades = listOf(
            ClosedTradeRecord(
                id = "t1", symbol = "BTCUSDT", side = "long", quantity = 0.1,
                entryPrice = 50000.0, exitPrice = 51000.0, netPnlUsd = 300.0, returnPct = 2.0,
                closeReason = "TP HIT", feesUsd = 4.0,
            ),
            ClosedTradeRecord(
                id = "t2", symbol = "BTCUSDT", side = "long", quantity = 0.1,
                entryPrice = 50000.0, exitPrice = 49500.0, netPnlUsd = -100.0, returnPct = -1.0,
                closeReason = "SL HIT", feesUsd = 4.0,
            ),
            ClosedTradeRecord(
                id = "t3", symbol = "ETHUSDT", side = "LONG", quantity = 1.0,
                entryPrice = 3000.0, exitPrice = 3000.0, netPnlUsd = 0.0, returnPct = 0.0,
                closeReason = "MANUAL", feesUsd = 2.4,
            ),
            ClosedTradeRecord(
                id = "t4", symbol = "SOLUSDT", side = "short", quantity = 10.0,
                entryPrice = 150.0, exitPrice = 140.0, netPnlUsd = 100.0, returnPct = 6.67,
                closeReason = "TP HIT", feesUsd = 1.2,
            ),
            ClosedTradeRecord(
                id = "bad", symbol = "XRPUSDT", side = "short", quantity = 100.0,
                entryPrice = 1.0, exitPrice = 1.0, netPnlUsd = Double.NaN, returnPct = 0.0,
            ),
        )
        val summary = AutoBotPerformanceHelper.summarize(trades)
        assertEquals(4, summary.totalClosed)
        assertEquals(3, summary.longStats.trades)
        assertEquals(1, summary.longStats.wins)
        assertEquals(1, summary.longStats.losses)
        assertEquals(1, summary.longStats.breakevens)
        assertEquals(3.0, summary.longStats.profitFactor)
        assertEquals("3.0", AutoBotPerformanceHelper.formatPf(summary.longStats))
        assertEquals(1, summary.shortStats.trades)
        assertTrue(summary.shortStats.profitFactorInfinite)
        assertEquals("∞", AutoBotPerformanceHelper.formatPf(summary.shortStats))
        assertEquals(2, summary.exitMix.tpHits)
        assertEquals(1, summary.exitMix.slHits)
        assertEquals(1, summary.exitMix.manualCloses)
        assertEquals(50.0f, summary.exitMix.tpSharePct)
        assertEquals(11.6, summary.totalFeesUsd, 1e-6)
        assertEquals("long", summary.bestDirection)
    }

    @Test
    fun handlesEmptyTradeListSafely() {
        val summary = AutoBotPerformanceHelper.summarize(emptyList())
        assertEquals(0, summary.totalClosed)
        assertEquals(0, summary.longStats.trades)
        assertEquals(0, summary.shortStats.trades)
        assertNull(summary.longStats.winRatePct)
        assertNull(summary.shortStats.profitFactor)
        assertNull(summary.bestDirection)
        assertEquals(0f, summary.exitMix.tpSharePct)
        assertEquals("—", AutoBotPerformanceHelper.formatPf(summary.longStats))
    }

    @Test
    fun formatsSignedPctAndHandlesNonFinite() {
        assertEquals("+2.35%", AutoBotPerformanceHelper.formatSignedPct(2.346))
        assertEquals("-1.2%", AutoBotPerformanceHelper.formatSignedPct(-1.2))
        assertEquals("0.0%", AutoBotPerformanceHelper.formatSignedPct(0.0))
        assertEquals("—", AutoBotPerformanceHelper.formatSignedPct(Double.NaN))
    }
}
