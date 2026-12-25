package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class JournalAnalyticsHelperTest {

    private fun trade(
        id: String,
        symbol: String,
        netPnlUsd: Double,
        reason: String = "MANUAL",
        fees: Double = 2.0,
    ) = ClosedTradeRecord(
        id = id,
        symbol = symbol,
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + netPnlUsd,
        netPnlUsd = netPnlUsd,
        returnPct = netPnlUsd,
        closeReason = reason,
        feesUsd = fees,
    )

    @Test
    fun symbolBreakdownHandlesBreakevenInfinitePfSortingAndNan() {
        val rows = JournalAnalyticsHelper.computeSymbolBreakdown(
            listOf(
                trade("1", "btcusdt", 300.0, "TP HIT"),
                trade("2", "BTCUSDT", -100.0, "SL HIT"),
                trade("3", "BTCUSDT", 0.0, "MANUAL"),
                trade("4", "XAUUSD", 250.0, "TP HIT"),
                trade("5", "BAD", Double.NaN, "MANUAL"),
            ),
        )
        assertEquals(2, rows.size)
        // Sorted by abs(netPnl) desc: XAUUSD (250) before BTCUSDT (200)
        assertEquals("XAUUSD", rows[0].symbol)
        assertTrue(rows[0].profitFactorInfinite)
        assertNull(rows[0].profitFactor)

        val btc = rows[1]
        assertEquals("BTCUSDT", btc.symbol)
        assertEquals(3, btc.trades)
        assertEquals(1, btc.wins)
        assertEquals(1, btc.losses)
        assertEquals(1, btc.breakevens)
        assertTrue(abs(btc.winRatePct - (100.0 / 3.0)) < 1e-4)
        assertTrue(abs((btc.profitFactor ?: 0.0) - 3.0) < 1e-4)
        assertTrue(abs(btc.feesUsd - 6.0) < 1e-6)
    }

    @Test
    fun filterTradesBySymbolMatchesCaseInsensitively() {
        val sample = listOf(trade("1", "btcusdt", 10.0), trade("2", "XAUUSD", -5.0))
        assertEquals(2, JournalAnalyticsHelper.filterTradesBySymbol(sample, null).size)
        assertEquals(1, JournalAnalyticsHelper.filterTradesBySymbol(sample, " BTCUSDT ").size)
        assertEquals("XAUUSD", JournalAnalyticsHelper.filterTradesBySymbol(sample, "xauusd")[0].symbol)
    }

    @Test
    fun detailSummaryComputesExpectancyFeesAndCloseReasons() {
        val empty = JournalAnalyticsHelper.computeDetailSummary(emptyList())
        assertEquals(0.0, empty.expectancyUsd)
        assertEquals(0, empty.tpHits)

        val summary = JournalAnalyticsHelper.computeDetailSummary(
            listOf(
                trade("1", "BTCUSDT", 200.0, "TP HIT", fees = 4.0),
                trade("2", "BTCUSDT", 100.0, "MANUAL", fees = 3.0),
                trade("3", "XAUUSD", -100.0, "SL HIT", fees = 2.0),
                trade("4", "EURUSD", 0.0, "MANUAL", fees = 1.0),
            ),
        )
        assertTrue(abs(summary.avgWinUsd - 150.0) < 1e-4)
        assertTrue(abs(summary.avgLossUsd - 100.0) < 1e-4)
        assertTrue(abs(summary.expectancyUsd - 50.0) < 1e-4)
        assertTrue(abs(summary.totalFeesUsd - 10.0) < 1e-4)
        assertEquals(1, summary.tpHits)
        assertEquals(1, summary.slHits)
        assertEquals(2, summary.manualExits)
    }
}
