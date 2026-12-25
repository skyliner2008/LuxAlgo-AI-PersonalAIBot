package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals

class WatchlistOrderHelperTest {

    private fun sampleItem(
        symbol: String,
        categories: List<WatchlistCategory> = listOf(WatchlistCategory.MY_WATCHLIST),
        pinned: Boolean = false,
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "TEST",
        feedMode = "crypto",
        assetClass = "crypto",
        price = 100.0,
        changePct = 1.0,
        decimals = 2,
        categories = categories,
        pinned = pinned,
    )

    @Test
    fun pinAndSortKeepStableRelativeOrderAcrossGroups() {
        val items = listOf(
            sampleItem("BTCUSDT"),
            sampleItem("ETHUSDT"),
            sampleItem("SOLUSDT"),
            sampleItem("AAPL"),
        )
        val afterFirstPin = WatchlistOrderHelper.togglePinned(items, "solusdt")
        assertEquals(listOf("SOLUSDT", "BTCUSDT", "ETHUSDT", "AAPL"), afterFirstPin.map { it.symbol })

        val afterSecondPin = WatchlistOrderHelper.togglePinned(afterFirstPin, "ETHUSDT")
        assertEquals(listOf("SOLUSDT", "ETHUSDT", "BTCUSDT", "AAPL"), afterSecondPin.map { it.symbol })

        val unpinned = WatchlistOrderHelper.togglePinned(afterSecondPin, "SOLUSDT")
        assertEquals(listOf("ETHUSDT", "SOLUSDT", "BTCUSDT", "AAPL"), unpinned.map { it.symbol })
    }

    @Test
    fun moveInCategoryRespectsCategoryAndPinBoundaries() {
        val items = listOf(
            sampleItem("PIN1", listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.CRYPTO_MAJORS), pinned = true),
            sampleItem("CRYPTO1", listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.CRYPTO_MAJORS)),
            sampleItem("TECH1", listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.US_TECH)),
            sampleItem("CRYPTO2", listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.CRYPTO_MAJORS)),
        )

        // Unpinned CRYPTO1 cannot cross above pinned PIN1
        val blocked = WatchlistOrderHelper.moveInCategory(items, "CRYPTO1", WatchlistCategory.CRYPTO_MAJORS, delta = -1)
        assertEquals(items.map { it.symbol }, blocked.map { it.symbol })

        // In CRYPTO_MAJORS, moving CRYPTO2 up swaps directly with CRYPTO1 (skipping hidden TECH1)
        val movedUp = WatchlistOrderHelper.moveInCategory(items, "CRYPTO2", WatchlistCategory.CRYPTO_MAJORS, delta = -1)
        assertEquals(listOf("PIN1", "CRYPTO2", "TECH1", "CRYPTO1"), movedUp.map { it.symbol })

        // Moving bottom item down is a clean no-op
        val noop = WatchlistOrderHelper.moveInCategory(movedUp, "CRYPTO1", WatchlistCategory.CRYPTO_MAJORS, delta = 1)
        assertEquals(movedUp.map { it.symbol }, noop.map { it.symbol })
    }

    @Test
    fun quickAddSuggestionsDeduplicateExactAndPrefixedSymbols() {
        val existing = setOf("btcusdt", "XAUUSD", "FX:EURUSD", "SET:PTT")
        val remaining = WatchlistOrderHelper.availableQuickAddSuggestions(existing)
        assertEquals(
            listOf("ETHUSDT", "SOLUSDT", "NASDAQ:NVDA", "NASDAQ:AAPL", "SET:DELTA"),
            remaining,
        )
    }
}
