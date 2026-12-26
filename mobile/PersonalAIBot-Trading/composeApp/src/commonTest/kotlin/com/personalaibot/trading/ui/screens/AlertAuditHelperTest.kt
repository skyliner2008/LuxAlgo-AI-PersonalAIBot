package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertAuditHelperTest {

    private val baseNowMs = 1_766_700_000_000L

    @Test
    fun detectsCrossedActiveAndStaleTriggeredAlerts() {
        val alerts = listOf(
            PriceAlertItem(id = "al-${baseNowMs - 60_000L}-1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 50000.0, note = "crossed up", active = true, triggered = false),
            PriceAlertItem(id = "al-${baseNowMs - 60_000L}-2", symbol = "FX:EURUSD", condition = "BELOW", targetPrice = 1.10500, note = "crossed down", active = true, triggered = false),
            PriceAlertItem(id = "al-${baseNowMs - 60_000L}-3", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 55000.0, note = "ok", active = true, triggered = false),
            PriceAlertItem(id = "al-${baseNowMs - AlertAuditHelper.STALE_TRIGGERED_MS - 1_000L}-4", symbol = "SOLUSDT", condition = "ABOVE", targetPrice = 160.0, note = "stale id", active = false, triggered = true),
            PriceAlertItem(id = "legacy-5", symbol = "ETHUSDT", condition = "BELOW", targetPrice = 2400.0, note = "stale sec", active = false, triggered = true, createdAt = ((baseNowMs - AlertAuditHelper.STALE_TRIGGERED_MS - 5_000L) / 1000L).toString()),
            PriceAlertItem(id = "al-${baseNowMs - 3_600_000L}-6", symbol = "ETHUSDT", condition = "ABOVE", targetPrice = 3000.0, note = "fresh hit", active = false, triggered = true),
            PriceAlertItem(id = "al-${baseNowMs - AlertAuditHelper.STALE_TRIGGERED_MS - 5_000L}-7", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 49000.0, note = "paused", active = false, triggered = false),
        )
        val prices = mapOf("BTCUSDT" to 50200.0, "FX:EURUSD" to 1.10200)
        val summary = AlertAuditHelper.audit(alerts, baseNowMs, priceForSymbol = { prices[it] })

        assertTrue(summary.hasIssues)
        assertEquals(2, summary.crossedCount)
        assertEquals(2, summary.staleTriggeredCount)
        assertEquals(AlertAuditFlag.CROSSED, AlertAuditHelper.flagFor(alerts[0].id, summary))
        assertEquals(AlertAuditFlag.CROSSED, AlertAuditHelper.flagFor(alerts[1].id, summary))
        assertNull(AlertAuditHelper.flagFor(alerts[2].id, summary))
        assertEquals(AlertAuditFlag.STALE_TRIGGERED, AlertAuditHelper.flagFor(alerts[3].id, summary))
        assertEquals(AlertAuditFlag.STALE_TRIGGERED, AlertAuditHelper.flagFor(alerts[4].id, summary))
        assertNull(AlertAuditHelper.flagFor(alerts[5].id, summary))
        assertNull(AlertAuditHelper.flagFor(alerts[6].id, summary))
    }

    @Test
    fun guardsNonFinitePricesFutureTimestampsAndUnmatchedSymbols() {
        val futureTriggered = PriceAlertItem(
            id = "al-${baseNowMs + 60_000L}-1",
            symbol = "BTCUSDT",
            condition = "ABOVE",
            targetPrice = 50000.0,
            note = "future",
            active = false,
            triggered = true,
        )
        val unknownAgeTriggered = PriceAlertItem(
            id = "seed-1",
            symbol = "BTCUSDT",
            condition = "ABOVE",
            targetPrice = 50000.0,
            note = "no ts",
            active = false,
            triggered = true,
            createdAt = "just now",
        )
        assertFalse(AlertAuditHelper.isStaleTriggered(futureTriggered, baseNowMs))
        assertFalse(AlertAuditHelper.isStaleTriggered(unknownAgeTriggered, baseNowMs))
        assertFalse(AlertAuditHelper.isCrossed(PriceAlertItem(id = "x", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.0, note = "", active = true), Double.NaN))
        assertFalse(AlertAuditHelper.isCrossed(PriceAlertItem(id = "y", symbol = "BTCUSDT", condition = "UNKNOWN", targetPrice = 100.0, note = "", active = true), 150.0))

        val state = TradingUiState(
            activeSymbol = "BTCUSDT",
            activeDisplaySymbol = "BTCUSDT",
            activePrice = 50000.0,
            watchlist = listOf(
                WatchlistItem(
                    symbol = "FX:EURUSD",
                    displayTitle = "EUR/USD",
                    subtitle = "Euro / US Dollar",
                    exchange = "FX",
                    feedMode = "tv",
                    assetClass = "FX",
                    price = 1.08500,
                    changePct = 0.1,
                    decimals = 5,
                ),
            ),
        )
        assertEquals(50000.0, AlertAuditHelper.resolveMatchedPrice("BTCUSDT", state))
        assertEquals(1.08500, AlertAuditHelper.resolveMatchedPrice("EURUSD", state))
        assertNull(AlertAuditHelper.resolveMatchedPrice("AAPL", state))
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        val sample = AlertAuditSummary(
            crossedIds = setOf("a"),
            staleTriggeredIds = setOf("b"),
            crossedCount = 1,
            staleTriggeredCount = 2,
        )
        assertEquals(5, AppLang.entries.map { AlertAuditHelper.crossedBadgeLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AlertAuditHelper.staleBadgeLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AlertAuditHelper.bannerText(sample, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AlertAuditHelper.clearStaleLabel(it) }.toSet().size)
    }
}
