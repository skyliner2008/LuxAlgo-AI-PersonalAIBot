package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistMoversHelperTest {

    private fun wlItem(
        symbol: String,
        changePct: Double,
        exchange: String = "BINANCE",
        assetClass: String = "crypto",
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = exchange,
        feedMode = assetClass,
        assetClass = assetClass,
        price = 100.0,
        changePct = changePct,
        decimals = 2,
    )

    @Test
    fun computesBreadthRatioMoversAndOpenSessionsWithNaNGuard() {
        // Wednesday 2026-01-07 15:00 UTC -> Crypto, FX, and US markets open!
        val wedUtcMs = 1_767_798_000_000L
        val items = listOf(
            wlItem("BTCUSDT", 4.25),
            wlItem("ETHUSDT", 1.75),
            wlItem("SOLUSDT", -2.5),
            wlItem("XRPUSDT", 0.0),
            wlItem("BAD", Double.NaN),
        )
        val summary = WatchlistMoversHelper.summarize(items, wedUtcMs)
        assertEquals(4, summary.total)
        assertEquals(2, summary.advancers)
        assertEquals(1, summary.decliners)
        assertEquals(1, summary.flat)
        assertEquals(5, summary.openSessions)
        assertEquals("BTCUSDT", summary.topGainer?.symbol)
        assertEquals("SOLUSDT", summary.topLoser?.symbol)
        assertEquals("2.0", WatchlistMoversHelper.formatRatio(summary))
        assertEquals("+4.25%", WatchlistMoversHelper.formatSignedPct(4.25))
    }

    @Test
    fun handlesAllGreenAndEmptyListsWithoutInvalidMovers() {
        val allUp = WatchlistMoversHelper.summarize(
            listOf(wlItem("BTCUSDT", 3.0), wlItem("ETHUSDT", 1.2)),
            0L,
        )
        assertTrue(allUp.advDecRatioInfinite)
        assertEquals("∞", WatchlistMoversHelper.formatRatio(allUp))
        assertNull(allUp.topLoser)
        assertEquals("BTCUSDT", allUp.topGainer?.symbol)

        val empty = WatchlistMoversHelper.summarize(emptyList(), 0L)
        assertEquals(0, empty.total)
        assertNull(empty.topGainer)
        assertNull(empty.topLoser)
        assertEquals("—", WatchlistMoversHelper.formatRatio(empty))
    }

    @Test
    fun sanitizesNonFiniteFormatInputs() {
        assertEquals("—", WatchlistMoversHelper.formatSignedPct(Double.NaN))
        assertEquals("—", WatchlistMoversHelper.formatSignedPct(Double.POSITIVE_INFINITY))
        assertEquals("-0.5%", WatchlistMoversHelper.formatSignedPct(-0.5))
        assertEquals("0.0%", WatchlistMoversHelper.formatSignedPct(0.0))
    }
}
