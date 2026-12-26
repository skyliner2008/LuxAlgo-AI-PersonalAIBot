package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class WatchlistRatingSkewHelperTest {

    private fun wl(symbol: String, rating: String?) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "BINANCE",
        feedMode = "LIVE",
        assetClass = "CRYPTO",
        price = 100.0,
        changePct = 0.0,
        decimals = 2,
        rating = rating,
    )

    @Test
    fun classifiesBullishBearishAndMixedWithStrongCount() {
        val bull = WatchlistRatingSkewHelper.summarize(
            listOf(
                wl("A", "Strong Buy"),
                wl("B", "BUY"),
                wl("C", "neutral"),
                wl("D", "unknown"),
                wl("E", null),
            ),
        )
        assertEquals(WatchlistRatingSkewState.BULLISH, bull.state)
        assertEquals(3, bull.ratedTotal)
        assertEquals(2, bull.skippedCount)
        assertEquals(2, bull.bullCount)
        assertEquals(0, bull.bearCount)
        assertEquals(1, bull.strongCount)
        assertTrue(WatchlistRatingSkewHelper.pillText(bull, AppLang.EN).contains("★1"))

        val bear = WatchlistRatingSkewHelper.summarize(
            listOf(wl("A", "STRONG_SELL"), wl("B", "SELL"), wl("C", "BUY")),
        )
        assertEquals(WatchlistRatingSkewState.BEARISH, bear.state)
        assertEquals(2, bear.bearCount)
        assertEquals(1, bear.strongCount)

        val mixed = WatchlistRatingSkewHelper.summarize(
            listOf(wl("A", "BUY"), wl("B", "SELL"), wl("C", "NEUTRAL")),
        )
        assertEquals(WatchlistRatingSkewState.MIXED, mixed.state)
        assertEquals(0.0, mixed.netSkewPct, 1e-6)
    }

    @Test
    fun handlesEmptyAndUnratedLists() {
        val empty = WatchlistRatingSkewHelper.summarize(emptyList())
        assertEquals(WatchlistRatingSkewState.EMPTY, empty.state)
        assertEquals(0, empty.ratedTotal)

        val unrated = WatchlistRatingSkewHelper.summarize(listOf(wl("A", ""), wl("B", "HOLD")))
        assertEquals(WatchlistRatingSkewState.EMPTY, unrated.state)
        assertEquals(2, unrated.skippedCount)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val samples = listOf(
            WatchlistRatingSkewHelper.summarize(listOf(wl("A", "STRONG_BUY"))),
            WatchlistRatingSkewHelper.summarize(listOf(wl("A", "STRONG_SELL"))),
            WatchlistRatingSkewHelper.summarize(listOf(wl("A", "NEUTRAL"))),
            WatchlistRatingSkewHelper.summarize(emptyList()),
        )
        for (s in samples) {
            val labels = AppLang.entries.map { WatchlistRatingSkewHelper.pillText(s, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
