package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.PositionItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotConcentrationHelperTest {

    private fun pos(symbol: String, marketValue: Double) = PositionItem(
        id = symbol,
        symbol = symbol,
        quantity = 1.0,
        marketValue = marketValue,
        averageEntryPrice = 100.0,
        currentPrice = 100.0,
    )

    private fun closed(id: String, symbol: String) = ClosedTradeRecord(
        id = id,
        symbol = symbol,
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 105.0,
        netPnlUsd = 5.0,
        returnPct = 5.0,
    )

    @Test
    fun prioritizesOpenBookNotionalAndNormalizesExchanges() {
        val balanced = AutoBotConcentrationHelper.analyze(
            positions = listOf(
                pos("BINANCE:BTCUSDT", 400.0),
                pos("ETHUSDT", 300.0),
                pos("SOLUSDT", 300.0),
            ),
            closedTrades = listOf(closed("1", "BTCUSDT"), closed("2", "BTCUSDT")),
        )
        assertEquals(ConcentrationBasis.OPEN_BOOK, balanced.basis)
        assertEquals(ConcentrationTier.BALANCED, balanced.tier)
        assertEquals("BTCUSDT", balanced.topSymbol)
        assertEquals(40.0, balanced.topSharePct, 1e-6)
        assertEquals(3, balanced.uniqueSymbols)

        val singleBet = AutoBotConcentrationHelper.analyze(
            positions = listOf(
                pos("BTCUSDT", 800.0),
                pos("ETHUSDT", 200.0),
            ),
            closedTrades = emptyList(),
        )
        assertEquals(ConcentrationTier.SINGLE_BET, singleBet.tier)
        assertEquals(80.0, singleBet.topSharePct, 1e-6)
    }

    @Test
    fun fallsBackToClosedHistoryWithSingleTradeNoiseSuppression() {
        val singleClosed = AutoBotConcentrationHelper.analyze(
            positions = emptyList(),
            closedTrades = listOf(closed("1", "BTCUSDT")),
        )
        assertEquals(ConcentrationBasis.CLOSED_HISTORY, singleClosed.basis)
        assertEquals(ConcentrationTier.BALANCED, singleClosed.tier)
        assertEquals(100.0, singleClosed.topSharePct, 1e-6)

        val concentrated = AutoBotConcentrationHelper.analyze(
            positions = emptyList(),
            closedTrades = listOf(
                closed("1", "BINANCE:BTCUSDT"),
                closed("2", "BTCUSDT"),
                closed("3", "BTCUSDT"),
                closed("4", "ETHUSDT"),
                closed("5", "SOLUSDT"),
            ),
        )
        assertEquals(ConcentrationBasis.CLOSED_HISTORY, concentrated.basis)
        assertEquals(ConcentrationTier.CONCENTRATED, concentrated.tier)
        assertEquals("BTCUSDT", concentrated.topSymbol)
        assertEquals(60.0, concentrated.topSharePct, 1e-6)
        assertEquals(3, concentrated.uniqueSymbols)
    }

    @Test
    fun handlesEmptyStateAndDistinctFiveLanguageLabels() {
        val empty = AutoBotConcentrationHelper.analyze(emptyList(), emptyList())
        assertEquals(ConcentrationBasis.NONE, empty.basis)
        assertEquals(ConcentrationTier.EMPTY, empty.tier)
        assertNull(empty.topSymbol)

        val titles = AppLang.entries.map { AutoBotConcentrationHelper.titleLabel(it) }.toSet()
        val badges = AppLang.entries.map { AutoBotConcentrationHelper.tierBadge(ConcentrationTier.SINGLE_BET, it) }.toSet()
        val concBadges = AppLang.entries.map { AutoBotConcentrationHelper.tierBadge(ConcentrationTier.CONCENTRATED, it) }.toSet()
        assertEquals(5, titles.size)
        assertEquals(5, badges.size)
        assertEquals(5, concBadges.size)
        assertTrue(AutoBotConcentrationHelper.formatPct(60.0) == "60%")
    }
}
