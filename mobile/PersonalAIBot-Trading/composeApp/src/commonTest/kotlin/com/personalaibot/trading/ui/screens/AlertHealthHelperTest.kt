package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertHealthHelperTest {

    @Test
    fun countsStatusesDetectsDuplicatesAndFindsNearestActiveAlert() {
        val alerts = listOf(
            PriceAlertItem(id = "a1", symbol = "FX:EURUSD", condition = "ABOVE", targetPrice = 1.1100, note = "r1", active = true, triggered = false),
            PriceAlertItem(id = "a2", symbol = "EURUSD", condition = "ABOVE", targetPrice = 1.1105, note = "dup", active = true, triggered = false),
            PriceAlertItem(id = "a3", symbol = "BTCUSDT", condition = "BELOW", targetPrice = 49750.0, note = "sup", active = true, triggered = false),
            PriceAlertItem(id = "a4", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 51000.0, note = "hit", active = false, triggered = true),
            PriceAlertItem(id = "a5", symbol = "SOLUSDT", condition = "BELOW", targetPrice = 140.0, note = "off", active = false, triggered = false),
        )
        val prices = mapOf("FX:EURUSD" to 1.1000, "EURUSD" to 1.1000, "BTCUSDT" to 50000.0)
        val summary = AlertHealthHelper.summarize(alerts) { sym -> prices[sym] }

        assertEquals(5, summary.total)
        assertEquals(3, summary.active)
        assertEquals(1, summary.triggered)
        assertEquals(1, summary.paused)
        assertEquals(1, summary.duplicateTargetCount)
        val nearest = summary.nearest
        assertNotNull(nearest)
        assertEquals("BTCUSDT", nearest.symbol)
        assertEquals("BELOW", nearest.condition)
        assertTrue(kotlin.math.abs(nearest.distancePct - (-0.5)) < 1e-4)
        assertEquals("-0.5%", AlertHealthHelper.formatDistancePct(nearest.distancePct))
    }

    @Test
    fun ignoresNonFinitePricesAndHandlesEmptyAlertsSafely() {
        val empty = AlertHealthHelper.summarize(emptyList()) { 100.0 }
        assertEquals(0, empty.total)
        assertNull(empty.nearest)
        assertEquals("—", AlertHealthHelper.formatDistancePct(null))

        val noRef = AlertHealthHelper.summarize(
            listOf(PriceAlertItem(id = "x", symbol = "AAPL", condition = "ABOVE", targetPrice = 200.0, note = "", active = true)),
        ) { Double.NaN }
        assertEquals(1, noRef.active)
        assertNull(noRef.nearest)
        assertEquals("—", AlertHealthHelper.formatDistancePct(Double.POSITIVE_INFINITY))
    }

    @Test
    fun formatsDistanceAndNormalizesBareSymbols() {
        assertEquals("EURUSD", AlertHealthHelper.normalizeBareSymbol("fx:eurusd"))
        assertEquals("XAUUSD", AlertHealthHelper.normalizeBareSymbol("OANDA:XAUUSD"))
        assertEquals("+1.25%", AlertHealthHelper.formatDistancePct(1.246))
        assertEquals("0.0%", AlertHealthHelper.formatDistancePct(0.0))
    }

    @Test
    fun unmatchedOffWatchlistSymbolNeverSkewNearestAlertWithActivePrice() {
        val state = TradingUiState(
            activeSymbol = "BTCUSDT",
            activeDisplaySymbol = "BTCUSDT",
            activePrice = 50000.0,
            watchlist = listOf(
                WatchlistItem(
                    symbol = "BTCUSDT",
                    displayTitle = "BTC/USDT",
                    subtitle = "Bitcoin",
                    exchange = "BINANCE",
                    feedMode = "binance",
                    assetClass = "CRYPTO",
                    price = 50000.0,
                    changePct = 1.2,
                    decimals = 2,
                ),
            ),
        )
        // AAPL is NOT in watchlist; target 49999 would look 0.002% away if BTC's $50,000 leaked!
        val alerts = listOf(
            PriceAlertItem(id = "off-1", symbol = "AAPL", condition = "ABOVE", targetPrice = 49999.0, note = "off-list", active = true, triggered = false),
            PriceAlertItem(id = "btc-1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 51000.0, note = "real", active = true, triggered = false),
        )
        val summary = AlertHealthHelper.summarize(alerts) { sym ->
            AlertAuditHelper.resolveMatchedPrice(sym, state)
        }
        assertEquals(2, summary.active)
        val nearest = summary.nearest
        assertNotNull(nearest)
        assertEquals("BTCUSDT", nearest.symbol)
        assertTrue(kotlin.math.abs(nearest.distancePct - 2.0) < 1e-4)
        assertNull(AlertAuditHelper.resolveMatchedPrice("AAPL", state))
    }
}
