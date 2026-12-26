package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MenuJournalSummaryHelperTest {

    // 2026-12-01T10:00:00Z = 1_796_119_200_000L
    private val dec1Ms = 1_796_119_200_000L
    private val dayMs = 86_400_000L

    private fun closedTrade(
        id: String,
        dayOffset: Long,
        side: String,
        pnl: Double,
        reason: String = "TP HIT",
        closedAtMs: Long = dec1Ms + dayOffset * dayMs,
    ) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = side,
        quantity = 0.1,
        entryPrice = 50000.0,
        exitPrice = 50000.0,
        netPnlUsd = pnl,
        returnPct = if (pnl >= 0.0) 1.0 else -0.5,
        closeReason = reason,
        closedAtMs = closedAtMs,
    )

    @Test
    fun reusesConsistencyAndPerformanceHelpersForPassState() {
        val trades = listOf(
            closedTrade("1", 0, "long", 250.0, "TP HIT"),
            closedTrade("2", 1, "long", 250.0, "TP HIT"),
            closedTrade("3", 2, "short", 250.0, "TP HIT"),
            closedTrade("4", 3, "long", 250.0, "MANUAL"),
        )
        val snap = JournalSnapshot(
            closedTrades = 4,
            wins = 4,
            netPnl = 1000.0,
            winRate = 1.0,
            recentClosedTrades = trades,
        )

        val status = MenuJournalSummaryHelper.summarize(snap)
        assertTrue(status.hasTrades)
        assertEquals(4, status.closedTrades)
        assertTrue(abs((status.winRatePct ?: 0.0) - 100.0) < 1e-6)
        assertTrue(abs((status.tpHitSharePct ?: 0.0) - 75.0) < 1e-6)
        assertEquals("long", status.bestDirection)
        assertEquals(ConsistencyGateStatus.PASS, status.consistency.status)
        assertTrue(status.consistency.payoutEligible)
        assertEquals("WR 100.0%", MenuJournalSummaryHelper.winRateLabel(status.winRatePct))
        assertEquals("PASS 25.0%", MenuJournalSummaryHelper.consistencyPillText(status.consistency, AppLang.EN))
    }

    @Test
    fun handlesEmptyLifetimeFallbackAndNonFiniteWinRate() {
        val empty = MenuJournalSummaryHelper.summarize(JournalSnapshot())
        assertFalse(empty.hasTrades)
        assertEquals(0, empty.closedTrades)
        assertNull(empty.winRatePct)
        assertNull(empty.tpHitSharePct)
        assertNull(empty.bestDirection)
        assertEquals(ConsistencyGateStatus.NO_PROFIT, empty.consistency.status)
        assertEquals("WR —", MenuJournalSummaryHelper.winRateLabel(empty.winRatePct))

        // Lifetime count > capped ledger + NaN winRate falls back to recentClosedTrades win rate (1/2 = 50%).
        val fallback = MenuJournalSummaryHelper.summarize(
            JournalSnapshot(
                closedTrades = 55,
                winRate = Double.NaN,
                recentClosedTrades = listOf(
                    closedTrade("1", 0, "short", 600.0, "TP HIT"),
                    closedTrade("2", 1, "long", -200.0, "SL HIT"),
                ),
            ),
        )
        assertEquals(55, fallback.closedTrades)
        assertTrue(abs((fallback.winRatePct ?: 0.0) - 50.0) < 1e-6)
        assertEquals("short", fallback.bestDirection)
        assertEquals(ConsistencyGateStatus.BREACH, fallback.consistency.status)
        assertEquals("BREACH 150.0%", MenuJournalSummaryHelper.consistencyPillText(fallback.consistency, AppLang.EN))
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { MenuJournalSummaryHelper.tradesLabel(12, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuJournalSummaryHelper.bestDirectionLabel("long", it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuJournalSummaryHelper.bestDirectionLabel("short", it) }.toSet().size)
        assertNull(MenuJournalSummaryHelper.bestDirectionLabel(null, AppLang.EN))

        val breach = AutoBotConsistencyHelper.evaluate(
            listOf(closedTrade("1", 0, "long", 600.0), closedTrade("2", 1, "long", 400.0)),
        )
        assertEquals(5, AppLang.entries.map { MenuJournalSummaryHelper.consistencyPillText(breach, it) }.toSet().size)
    }
}
