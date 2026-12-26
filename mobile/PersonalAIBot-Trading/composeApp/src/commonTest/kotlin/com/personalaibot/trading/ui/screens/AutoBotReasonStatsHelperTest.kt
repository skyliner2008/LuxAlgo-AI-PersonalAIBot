package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class AutoBotReasonStatsHelperTest {

    private fun tr(id: String, sym: String, pnl: Double, reason: String) = ClosedTradeRecord(
        id = id,
        symbol = sym,
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
        closeReason = reason,
    )

    @Test
    fun groupsExitReasonsAndPrefersMultiTradeSymbolLeader() {
        val summary = AutoBotReasonStatsHelper.summarize(
            listOf(
                tr("1", "BTCUSDT", 200.0, "TP HIT"),
                tr("2", "BINANCE:BTCUSDT", 150.0, "AUTO-BOT SIGNAL"),
                tr("3", "ETHUSDT", -100.0, "SL HIT"),
                tr("4", "ETHUSDT", 50.0, "MANUAL"),
                tr("5", "SOLUSDT", 30.0, "TP HIT"), // single-trade 100% -> BTCUSDT (2t 100%) should still win!
            ),
        )
        assertEquals(5, summary.totalTrades)
        val tp = summary.rows.first { it.bucket == ExitReasonBucket.TP }
        val sl = summary.rows.first { it.bucket == ExitReasonBucket.SL }
        val auto = summary.rows.first { it.bucket == ExitReasonBucket.AUTOBOT }
        val manual = summary.rows.first { it.bucket == ExitReasonBucket.MANUAL }
        assertEquals(2, tp.count)
        assertEquals(100.0, tp.winRatePct, 1e-6)
        assertEquals(1, sl.count)
        assertEquals(0.0, sl.winRatePct, 1e-6)
        assertEquals(1, auto.count)
        assertEquals(1, manual.count)

        assertNotNull(summary.topSymbol)
        assertEquals("BTCUSDT", summary.topSymbol!!.symbol)
        assertEquals(2, summary.topSymbol!!.count)
        assertEquals(100.0, summary.topSymbol!!.winRatePct, 1e-6)
    }

    @Test
    fun handlesEmptyAndBreakevenTradesWithParityEpsilon() {
        val empty = AutoBotReasonStatsHelper.summarize(emptyList())
        assertEquals(0, empty.totalTrades)
        assertNull(empty.topSymbol)

        val be = AutoBotReasonStatsHelper.summarize(listOf(tr("1", "AAPL", 0.0, "MANUAL")))
        assertEquals(1, be.totalTrades)
        assertEquals(0.0, be.rows.first { it.bucket == ExitReasonBucket.MANUAL }.winRatePct, 1e-9)
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        val leader = SymbolHitRateLeader("BTCUSDT", 3, 2, 66.7, 250.0)
        assertEquals(5, AppLang.entries.map { AutoBotReasonStatsHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotReasonStatsHelper.leaderPillText(leader, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotReasonStatsHelper.leaderPillText(null, it) }.toSet().size)
    }
}
