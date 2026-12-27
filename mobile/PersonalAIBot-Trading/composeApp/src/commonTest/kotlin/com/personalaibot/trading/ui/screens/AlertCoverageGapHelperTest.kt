package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AlertCoverageGapHelperTest {

    private fun wl(symbol: String, pinned: Boolean) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = "Test",
        exchange = "BINANCE",
        feedMode = "WS",
        assetClass = "CRYPTO",
        price = 100.0,
        changePct = 0.0,
        decimals = 2,
        pinned = pinned,
    )

    private fun alert(
        id: String,
        symbol: String,
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = symbol,
        condition = "ABOVE",
        targetPrice = 105.0,
        note = "",
        active = active,
        triggered = triggered,
    )

    @Test
    fun detectsWatchGapWithBareNormalizationAndExcludesInactiveAlerts() {
        val summary = AlertCoverageGapHelper.summarize(
            watchlist = listOf(
                wl("BINANCE:BTCUSDT", pinned = true),
                wl("btcusdt", pinned = true), // duplicate bare ticker deduped
                wl("NASDAQ:NVDA", pinned = true),
                wl("BINANCE:SOLUSDT", pinned = true),
                wl("BINANCE:DOGEUSDT", pinned = false), // unpinned ignored
            ),
            alerts = listOf(
                alert("1", "btcusdt"), // covers BTCUSDT
                alert("2", "NVDA", triggered = true), // triggered does not cover
                alert("3", "SOLUSDT", active = false), // paused does not cover
                alert("4", "DOGEUSDT"),
            ),
        )
        assertEquals(AlertCoverageGapState.WATCH_GAP, summary.state)
        assertEquals(3, summary.pinnedCount)
        assertEquals(1, summary.coveredCount)
        assertEquals(33, summary.coveragePct)
        assertEquals(listOf("NVDA", "SOLUSDT"), summary.missingSymbols)

        val covered = AlertCoverageGapHelper.summarize(
            watchlist = listOf(
                wl("BINANCE:BTCUSDT", pinned = true),
                wl("NASDAQ:NVDA", pinned = true),
            ),
            alerts = listOf(
                alert("1", "BTCUSDT"),
                alert("2", "NASDAQ:NVDA"),
            ),
        )
        assertEquals(AlertCoverageGapState.COVERED, covered.state)
        assertEquals(2, covered.pinnedCount)
        assertEquals(2, covered.coveredCount)
        assertEquals(100, covered.coveragePct)
        assertTrue(covered.missingSymbols.isEmpty())
    }

    @Test
    fun returnsEmptyWhenNoPinnedWatchlistSymbolsExist() {
        val summary = AlertCoverageGapHelper.summarize(
            watchlist = listOf(
                wl("BINANCE:BTCUSDT", pinned = false),
                wl("   ", pinned = true),
            ),
            alerts = listOf(alert("1", "BTCUSDT")),
        )
        assertEquals(AlertCoverageGapState.EMPTY, summary.state)
        assertEquals(0, summary.pinnedCount)
        assertEquals(0, summary.coveredCount)
        assertEquals(0, summary.coveragePct)
        assertTrue(summary.missingSymbols.isEmpty())
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryStateAndTextBranch() {
        for (state in AlertCoverageGapState.entries) {
            val badges = AppLang.entries.map { AlertCoverageGapHelper.badgeLabel(state, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val gap = AlertCoverageGapHelper.summarize(
            watchlist = listOf(
                wl("BTCUSDT", pinned = true),
                wl("ETHUSDT", pinned = true),
                wl("SOLUSDT", pinned = true),
                wl("NVDA", pinned = true),
            ),
            alerts = listOf(alert("1", "BTCUSDT")),
        )
        val gapTexts = AppLang.entries.map { AlertCoverageGapHelper.compactText(gap, it) }
        assertEquals(AppLang.entries.size, gapTexts.toSet().size)
        assertTrue(gapTexts.all { it.contains("+1") })

        val covered = AlertCoverageGapHelper.summarize(
            watchlist = listOf(wl("BTCUSDT", pinned = true)),
            alerts = listOf(alert("1", "BTCUSDT")),
        )
        val coveredTexts = AppLang.entries.map { AlertCoverageGapHelper.compactText(covered, it) }
        assertEquals(AppLang.entries.size, coveredTexts.toSet().size)

        val empty = AlertCoverageGapHelper.summarize(emptyList(), emptyList())
        val emptyTexts = AppLang.entries.map { AlertCoverageGapHelper.compactText(empty, it) }
        assertEquals(AppLang.entries.size, emptyTexts.toSet().size)
    }
}
