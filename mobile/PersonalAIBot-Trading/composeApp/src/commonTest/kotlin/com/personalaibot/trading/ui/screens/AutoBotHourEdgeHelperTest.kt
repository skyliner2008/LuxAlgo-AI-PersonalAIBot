package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotHourEdgeHelperTest {

    private val baseDayMs = 1_700_006_400_000L // 2023-11-15T00:00:00Z exact UTC midnight

    private fun tradeAtUtcHour(id: String, hour: Int, pnl: Double): ClosedTradeRecord =
        ClosedTradeRecord(
            id = id,
            symbol = "BTCUSDT",
            side = "LONG",
            quantity = 0.1,
            entryPrice = 50_000.0,
            exitPrice = 50_100.0,
            netPnlUsd = pnl,
            returnPct = 0.2,
            closedAtMs = baseDayMs + hour * 3_600_000L,
        )

    @Test
    fun groupsTradesIntoFourUtcBlocksAndFlagsBestAndWorst() {
        val trades = listOf(
            tradeAtUtcHour("1", 1, -120.0),
            tradeAtUtcHour("2", 5, 20.0),   // H00_05 net = -100 (WORST)
            tradeAtUtcHour("3", 8, 90.0),   // H06_11 net = +90
            tradeAtUtcHour("4", 13, 200.0),
            tradeAtUtcHour("5", 17, 50.0),  // H12_17 net = +250 (BEST)
            tradeAtUtcHour("6", 20, 0.0),   // H18_23 breakeven
        )
        val summary = AutoBotHourEdgeHelper.summarize(trades)
        assertEquals(6, summary.validTrades)
        assertEquals(4, summary.buckets.size)
        assertEquals(UtcHourBlock.H12_17, summary.bestBlock)
        assertEquals(UtcHourBlock.H00_05, summary.worstBlock)
        assertTrue(abs(summary.maxAbsPnlUsd - 250.0) < 1e-6)

        val h00 = summary.buckets[0]
        assertEquals(2, h00.trades)
        assertEquals(1, h00.wins)
        assertEquals(1, h00.losses)
        assertTrue(abs(h00.netPnlUsd - (-100.0)) < 1e-6)
        assertNotNullRate(h00.winRatePct, 50.0)

        val h18 = summary.buckets[3]
        assertEquals(0, h18.wins)
        assertEquals(0, h18.losses)
        assertTrue(abs(h18.netPnlUsd) < 1e-6)
    }

    private fun assertNotNullRate(actual: Double?, expected: Double) {
        assertTrue(actual != null && abs(actual - expected) < 1e-6)
    }

    @Test
    fun skipsZeroTimestampAndNonFinitePnl() {
        val summary = AutoBotHourEdgeHelper.summarize(
            listOf(
                ClosedTradeRecord("a", "BTCUSDT", "LONG", 1.0, 10.0, 11.0, 50.0, 1.0, closedAtMs = 0L),
                tradeAtUtcHour("b", 10, Double.NaN),
            ),
        )
        assertEquals(0, summary.validTrades)
        assertNull(summary.bestBlock)
        assertNull(summary.worstBlock)
        assertTrue(summary.buckets.all { it.trades == 0 && it.winRatePct == null })
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val titles = AppLang.entries.map { AutoBotHourEdgeHelper.cardTitle(it) }
        val bests = AppLang.entries.map { AutoBotHourEdgeHelper.bestTag(it) }
        val worsts = AppLang.entries.map { AutoBotHourEdgeHelper.worstTag(it) }
        val hints = AppLang.entries.map { AutoBotHourEdgeHelper.emptyHint(it) }
        for (group in listOf(titles, bests, worsts, hints)) {
            assertTrue(group.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, group.toSet().size)
        }
    }
}
