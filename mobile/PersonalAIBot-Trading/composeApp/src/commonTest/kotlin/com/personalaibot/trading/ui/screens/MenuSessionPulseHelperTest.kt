package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MenuSessionPulseHelperTest {

    private fun item(sym: String, exch: String, feed: String, cls: String) = WatchlistItem(
        symbol = sym,
        displayTitle = sym,
        subtitle = "",
        exchange = exch,
        feedMode = feed,
        assetClass = cls,
        price = 100.0,
        changePct = 0.0,
        decimals = 2,
    )

    @Test
    fun countsOpenExtendedAndClosedSessionsOnWeekend() {
        // 2026-12-26T12:00:00Z is Saturday -> Crypto 24/7 OPEN, FX/US/SET CLOSED
        val satNoonUtcMs = 1_798_286_400_000L
        val wl = listOf(
            item("BTCUSDT", "BINANCE", "crypto", "crypto"),
            item("ETHUSDT", "BINANCE", "crypto", "crypto"),
            item("FX:EURUSD", "FX", "forex", "forex"),
            item("AAPL", "NASDAQ", "equity", "equity"),
            item("SET:PTT", "SET", "equity", "equity"),
        )
        val pulse = MenuSessionPulseHelper.summarize(wl, satNoonUtcMs)
        assertEquals(5, pulse.total)
        assertEquals(2, pulse.cryptoCount)
        assertEquals(2, pulse.openCount)
        assertEquals(0, pulse.extendedCount)
        assertEquals(3, pulse.closedCount)
        assertTrue(pulse.hasOpen)
        assertFalse(pulse.allClosed)
    }

    @Test
    fun handlesEmptyWatchlistAndAllClosedFlag() {
        val empty = MenuSessionPulseHelper.summarize(emptyList(), 1_798_286_400_000L)
        assertEquals(0, empty.total)
        assertFalse(empty.hasOpen)
        assertFalse(empty.allClosed)

        // Saturday 2026-12-26T12:00:00Z with only non-crypto assets -> allClosed = true
        val closedOnly = MenuSessionPulseHelper.summarize(
            listOf(item("FX:EURUSD", "FX", "forex", "forex")),
            1_798_286_400_000L,
        )
        assertTrue(closedOnly.allClosed)
        assertEquals(1, closedOnly.closedCount)
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { MenuSessionPulseHelper.headerLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuSessionPulseHelper.openPillLabel(3, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuSessionPulseHelper.extendedPillLabel(1, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuSessionPulseHelper.closedPillLabel(2, it) }.toSet().size)
        assertTrue(MenuSessionPulseHelper.openPillLabel(-5, AppLang.EN).contains("0"))
    }
}
