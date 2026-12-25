package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class WatchlistSessionHelperTest {

    private fun item(symbol: String, exchange: String, assetClass: String, feedMode: String) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = exchange,
        exchange = exchange,
        feedMode = feedMode,
        assetClass = assetClass,
        price = 100.0,
        changePct = 0.0,
        decimals = 2,
    )

    // 2026-12-23T00:00:00Z is Wednesday (epoch day 20810)
    private val wedUtc = 20810L * 86_400_000L
    // 2026-12-26T00:00:00Z is Saturday
    private val satUtc = wedUtc + 3L * 86_400_000L
    // 2026-12-27T00:00:00Z is Sunday
    private val sunUtc = wedUtc + 4L * 86_400_000L

    @Test
    fun resolvesMarketSessionsAcrossAssetClasses() {
        val btc = item("BTCUSDT", "BINANCE", "crypto", "crypto")
        val fx = item("OANDA:XAUUSD", "OANDA", "commodity", "forex")
        val nvda = item("NASDAQ:NVDA", "NASDAQ", "equity", "america")
        val ptt = item("SET:PTT", "SET", "equity", "thailand")

        // Crypto is always 24/7
        assertEquals(MarketSessionKind.CRYPTO_24_7, WatchlistSessionHelper.resolveSession(btc, satUtc + 12 * 3_600_000L))

        // Forex open Wednesday, closed Saturday, reopens Sunday 22:00 UTC
        assertEquals(MarketSessionKind.FOREX_OPEN, WatchlistSessionHelper.resolveSession(fx, wedUtc + 10 * 3_600_000L))
        assertEquals(MarketSessionKind.FOREX_CLOSED, WatchlistSessionHelper.resolveSession(fx, satUtc + 10 * 3_600_000L))
        assertEquals(MarketSessionKind.FOREX_CLOSED, WatchlistSessionHelper.resolveSession(fx, sunUtc + 21 * 3_600_000L))
        assertEquals(MarketSessionKind.FOREX_OPEN, WatchlistSessionHelper.resolveSession(fx, sunUtc + 22 * 3_600_000L))

        // US Equities (winter EST = UTC-5): 15:00 UTC = 10:00 EST open; 22:00 UTC = 17:00 EST extended; 03:00 UTC = 22:00 EST closed
        assertEquals(MarketSessionKind.US_OPEN, WatchlistSessionHelper.resolveSession(nvda, wedUtc + 15 * 3_600_000L))
        assertEquals(MarketSessionKind.US_EXTENDED, WatchlistSessionHelper.resolveSession(nvda, wedUtc + 22 * 3_600_000L))
        assertEquals(MarketSessionKind.US_CLOSED, WatchlistSessionHelper.resolveSession(nvda, wedUtc + 3 * 3_600_000L))
        assertEquals(MarketSessionKind.US_CLOSED, WatchlistSessionHelper.resolveSession(nvda, sunUtc + 15 * 3_600_000L))

        // SET Thailand (ICT = UTC+7): 04:00 UTC = 11:00 ICT open; 06:00 UTC = 13:00 ICT lunch break closed; Saturday closed
        assertEquals(MarketSessionKind.SET_OPEN, WatchlistSessionHelper.resolveSession(ptt, wedUtc + 4 * 3_600_000L))
        assertEquals(MarketSessionKind.SET_CLOSED, WatchlistSessionHelper.resolveSession(ptt, wedUtc + 6 * 3_600_000L))
        assertEquals(MarketSessionKind.SET_CLOSED, WatchlistSessionHelper.resolveSession(ptt, satUtc + 4 * 3_600_000L))
    }

    @Test
    fun formatsValidSpreadAndSuppressesInvalidQuotes() {
        assertEquals("Spd 1.6bp", WatchlistSessionHelper.formatSpread(3636.74, 3637.33, "Spd"))
        assertEquals("Spd 0.5bp", WatchlistSessionHelper.formatSpread(1.07093, 1.07098, "Spd"))
        assertEquals("Spd <0.1bp", WatchlistSessionHelper.formatSpread(50000.00, 50000.01, "Spd"))
        assertNull(WatchlistSessionHelper.formatSpread(null, 100.0, "Spd"))
        assertNull(WatchlistSessionHelper.formatSpread(100.0, 100.0, "Spd"))
        assertNull(WatchlistSessionHelper.formatSpread(101.0, 100.0, "Spd"))
        assertNull(WatchlistSessionHelper.formatSpread(Double.NaN, 100.0, "Spd"))
        assertEquals("12:34:56 UTC", WatchlistSessionHelper.formatUtcClock(wedUtc + 12 * 3_600_000L + 34 * 60_000L + 56_000L))
        assertEquals("", WatchlistSessionHelper.formatUtcClock(0L))
    }
}
