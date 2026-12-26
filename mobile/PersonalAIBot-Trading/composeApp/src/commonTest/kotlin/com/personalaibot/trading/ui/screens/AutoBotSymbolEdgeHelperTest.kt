package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotSymbolEdgeHelperTest {

    private fun trade(id: String, symbol: String, pnl: Double): ClosedTradeRecord =
        ClosedTradeRecord(
            id = id,
            symbol = symbol,
            side = "LONG",
            quantity = 0.1,
            entryPrice = 100.0,
            exitPrice = 101.0,
            netPnlUsd = pnl,
            returnPct = 1.0,
        )

    @Test
    fun ranksSymbolsWithWinRateProfitFactorAndBadges() {
        val summary = AutoBotSymbolEdgeHelper.summarize(
            listOf(
                trade("1", "btcusdt", 200.0),
                trade("2", "BTCUSDT", -100.0), // BTC: net +100, WR 50%, PF 2.00
                trade("3", "ETHUSDT", 150.0),  // ETH: net +150, WR 100%, PF ∞ (BEST!)
                trade("4", "SOLUSDT", -80.0),  // SOL: net -80, WR 0%, PF 0.00 (WEAK!)
            ),
        )
        assertEquals(4, summary.validTrades)
        assertEquals(3, summary.totalSymbols)
        assertEquals("ETHUSDT", summary.bestSymbol)
        assertEquals("SOLUSDT", summary.weakSymbol)
        assertEquals("ETHUSDT", summary.rows[0].symbol)
        assertEquals("∞", AutoBotSymbolEdgeHelper.formatPf(summary.rows[0]))
        assertEquals("BTCUSDT", summary.rows[1].symbol)
        assertTrue(abs((summary.rows[1].profitFactor ?: 0.0) - 2.0) < 1e-6)
        assertEquals("2.00", AutoBotSymbolEdgeHelper.formatPf(summary.rows[1]))
        assertTrue(abs(summary.rows[1].winRatePct - 50.0) < 1e-6)
        assertEquals("SOLUSDT", summary.rows[2].symbol)
        assertEquals("0.00", AutoBotSymbolEdgeHelper.formatPf(summary.rows[2]))
    }

    @Test
    fun skipsBlankSymbolsAndNonFinitePnlSafely() {
        val empty = AutoBotSymbolEdgeHelper.summarize(
            listOf(
                trade("1", "   ", 50.0),
                trade("2", "BTCUSDT", Double.NaN),
            ),
        )
        assertEquals(0, empty.validTrades)
        assertEquals(0, empty.totalSymbols)
        assertNull(empty.bestSymbol)
        assertNull(empty.weakSymbol)
        assertTrue(empty.rows.isEmpty())
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val groups = listOf(
            AppLang.entries.map { AutoBotSymbolEdgeHelper.cardTitle(it) },
            AppLang.entries.map { AutoBotSymbolEdgeHelper.bestTag(it) },
            AppLang.entries.map { AutoBotSymbolEdgeHelper.weakTag(it) },
            AppLang.entries.map { AutoBotSymbolEdgeHelper.emptyHint(it) },
        )
        for (group in groups) {
            assertTrue(group.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, group.toSet().size)
        }
    }
}
