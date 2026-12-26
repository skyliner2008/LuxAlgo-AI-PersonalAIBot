package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistSpreadAuditHelperTest {

    private fun item(
        symbol: String,
        assetClass: String,
        exchange: String,
        feedMode: String,
        bid: Double?,
        ask: Double?,
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = exchange,
        feedMode = feedMode,
        assetClass = assetClass,
        price = bid ?: 100.0,
        changePct = 0.0,
        decimals = if (assetClass == "fx") 5 else 2,
        bid = bid,
        ask = ask,
    )

    @Test
    fun detectsWideSpreadsByAssetClassThresholdsAndGuardsInvalidQuotes() {
        val fxNormal = item("FX:EURUSD", "fx", "FX", "tv", 1.10000, 1.10030) // ~2.7 bps <= 5
        val fxWide = item("OANDA:XAUUSD", "metals", "OANDA", "tv", 2600.0, 2602.0) // ~7.7 bps > 5
        val cryptoTight = item("BTCUSDT", "crypto", "BINANCE", "crypto", 50000.0, 50010.0) // ~2 bps <= 15
        val cryptoWide = item("ALTUSDT", "crypto", "BINANCE", "crypto", 1.000, 1.002) // ~20 bps > 15
        val eqWide = item("AAPL", "equity", "NASDAQ", "tv", 200.0, 200.6) // ~30 bps > 25
        val badQuote = item("MSFT", "equity", "NASDAQ", "tv", 200.0, 199.0) // inverted

        assertFalse(WatchlistSpreadAuditHelper.isWideSpread(fxNormal))
        assertTrue(WatchlistSpreadAuditHelper.isWideSpread(fxWide))
        assertFalse(WatchlistSpreadAuditHelper.isWideSpread(cryptoTight))
        assertTrue(WatchlistSpreadAuditHelper.isWideSpread(cryptoWide))
        assertTrue(WatchlistSpreadAuditHelper.isWideSpread(eqWide))
        assertNull(WatchlistSpreadAuditHelper.computeSpreadBps(badQuote.bid, badQuote.ask))
        assertNull(WatchlistSpreadAuditHelper.computeSpreadBps(Double.NaN, 100.0))
        assertEquals(3, WatchlistSpreadAuditHelper.countWideSpreads(listOf(fxNormal, fxWide, cryptoTight, cryptoWide, eqWide, badQuote)))

        val bps = WatchlistSpreadAuditHelper.computeSpreadBps(100.0, 100.1)!!
        assertTrue(abs(bps - 9.995) < 0.01)
    }

    @Test
    fun filtersOpenNowMatchingSessionStatus() {
        // Saturday 2026-12-26T02:00:00Z -> crypto 24/7 open, FX/US/SET closed
        val saturdayMs = 1_798_250_400_000L
        val btc = item("BTCUSDT", "crypto", "BINANCE", "crypto", 50000.0, 50010.0)
        val aapl = item("AAPL", "equity", "NASDAQ", "tv", 200.0, 200.1)
        val list = listOf(btc, aapl)

        assertEquals(2, WatchlistSpreadAuditHelper.filterOpenNow(list, saturdayMs, enabled = false).size)
        val openOnly = WatchlistSpreadAuditHelper.filterOpenNow(list, saturdayMs, enabled = true)
        assertEquals(listOf("BTCUSDT"), openOnly.map { it.symbol })
    }

    @Test
    fun providesFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { WatchlistSpreadAuditHelper.wideBadgeLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { WatchlistSpreadAuditHelper.wideCountLabel(2, it) }.toSet().size)
    }
}
