package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MenuWatchlistCoverageHelperTest {

    private fun wl(
        symbol: String,
        price: Double,
        pinned: Boolean = false,
        rating: String? = null,
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "BINANCE",
        feedMode = "LIVE",
        assetClass = "CRYPTO",
        price = price,
        changePct = 0.0,
        decimals = 2,
        rating = rating,
        pinned = pinned,
    )

    private fun al(symbol: String, active: Boolean = true, triggered: Boolean = false) =
        PriceAlertItem(
            id = symbol,
            symbol = symbol,
            condition = "ABOVE",
            targetPrice = 100.0,
            note = "",
            active = active,
            triggered = triggered,
        )

    @Test
    fun classifiesSyncedPartialAndDegraded() {
        val synced = MenuWatchlistCoverageHelper.summarize(
            listOf(
                wl("BINANCE:BTCUSDT", 95_000.0, pinned = true, rating = "BUY"),
                wl("ETHUSDT", 3_500.0, pinned = false, rating = "NEUTRAL"),
            ),
            listOf(al("BTCUSDT"), al("ETHUSDT", triggered = true)),
        )
        assertEquals(WatchlistCoverageTier.SYNCED, synced.tier)
        assertEquals(2, synced.liveQuotedCount)
        assertEquals(1, synced.pinnedCount)
        assertEquals(1, synced.alertedCount)
        assertEquals(2, synced.ratedCount)
        assertEquals(100, synced.livePct)
        assertEquals(50, synced.alertCoveragePct)

        val partial = MenuWatchlistCoverageHelper.summarize(
            listOf(wl("BTCUSDT", 95_000.0)),
            emptyList(),
        )
        assertEquals(WatchlistCoverageTier.PARTIAL, partial.tier)

        val degraded = MenuWatchlistCoverageHelper.summarize(
            listOf(
                wl("BTCUSDT", 95_000.0),
                wl("ETHUSDT", 0.0),
                wl("SOLUSDT", Double.NaN),
            ),
            emptyList(),
        )
        assertEquals(WatchlistCoverageTier.DEGRADED, degraded.tier)
        assertEquals(2, degraded.staleOrMissingCount)
    }

    @Test
    fun handlesEmptyWatchlist() {
        val empty = MenuWatchlistCoverageHelper.summarize(emptyList(), listOf(al("BTCUSDT")))
        assertEquals(WatchlistCoverageTier.EMPTY, empty.tier)
        assertEquals(0, empty.totalSymbols)
        assertEquals(0, empty.livePct)
    }

    @Test
    fun emitsDistinctFiveLanguageBadgesAndSummaries() {
        for (tier in WatchlistCoverageTier.entries) {
            val badges = AppLang.entries.map { MenuWatchlistCoverageHelper.badgeText(tier, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }
        val cov = MenuWatchlistCoverageHelper.summarize(
            listOf(wl("BTCUSDT", 95_000.0, pinned = true)),
            listOf(al("BTCUSDT")),
        )
        val texts = AppLang.entries.map { MenuWatchlistCoverageHelper.pillText(cov, it) }
        assertEquals(AppLang.entries.size, texts.toSet().size)
    }
}
