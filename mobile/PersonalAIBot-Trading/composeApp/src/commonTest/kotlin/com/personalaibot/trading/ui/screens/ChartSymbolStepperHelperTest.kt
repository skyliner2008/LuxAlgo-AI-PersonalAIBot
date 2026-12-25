package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ChartSymbolStepperHelperTest {

    private fun item(symbol: String, pinned: Boolean = false) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol.substringAfter(':'),
        subtitle = symbol,
        exchange = "EX",
        assetClass = "crypto",
        feedMode = "crypto",
        price = 100.0,
        changePct = 0.0,
        decimals = 2,
        pinned = pinned,
    )

    @Test
    fun ordersPinnedFirstAndDeduplicatesCaseInsensitively() {
        val list = listOf(
            item("BTCUSDT", pinned = false),
            item("OANDA:XAUUSD", pinned = true),
            item("btcusdt", pinned = false),
            item("FX:EURUSD", pinned = false),
            item("ETHUSDT", pinned = true),
        )
        val ordered = ChartSymbolStepperHelper.orderedWatchlist(list)
        assertEquals(
            listOf("OANDA:XAUUSD", "ETHUSDT", "BTCUSDT", "FX:EURUSD"),
            ordered.map { it.symbol },
        )
    }

    @Test
    fun wrapsForwardAndBackwardWithBareTickerMatching() {
        val list = listOf(
            item("BTCUSDT", pinned = false),
            item("OANDA:XAUUSD", pinned = true),
            item("FX:EURUSD", pinned = false),
        )
        // Order: XAUUSD (0), BTCUSDT (1), EURUSD (2)
        assertEquals("BTCUSDT", ChartSymbolStepperHelper.stepSymbol(list, "OANDA:XAUUSD", +1)?.symbol)
        assertEquals("FX:EURUSD", ChartSymbolStepperHelper.stepSymbol(list, "OANDA:XAUUSD", -1)?.symbol)
        assertEquals("OANDA:XAUUSD", ChartSymbolStepperHelper.stepSymbol(list, "EURUSD", +1)?.symbol)
        assertEquals("BTCUSDT", ChartSymbolStepperHelper.stepSymbol(list, "eurusd", -1)?.symbol)
        assertEquals("OANDA:XAUUSD", ChartSymbolStepperHelper.stepSymbol(list, "UNKNOWN", +1)?.symbol)
        assertEquals("FX:EURUSD", ChartSymbolStepperHelper.stepSymbol(list, "UNKNOWN", -1)?.symbol)
        assertEquals("3/3", ChartSymbolStepperHelper.positionLabel(list, "EURUSD"))
    }

    @Test
    fun returnsNullForEmptySingleOrZeroDelta() {
        val single = listOf(item("BTCUSDT"))
        assertNull(ChartSymbolStepperHelper.stepSymbol(emptyList(), "BTCUSDT", +1))
        assertNull(ChartSymbolStepperHelper.stepSymbol(single, "BTCUSDT", +1))
        assertNull(ChartSymbolStepperHelper.stepSymbol(listOf(item("BTCUSDT"), item("ETHUSDT")), "BTCUSDT", 0))
        assertNull(ChartSymbolStepperHelper.positionLabel(single, "BTCUSDT"))
    }
}
