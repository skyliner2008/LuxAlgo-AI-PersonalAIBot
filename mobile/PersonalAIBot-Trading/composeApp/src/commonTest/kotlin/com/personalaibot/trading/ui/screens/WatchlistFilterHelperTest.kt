package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistFilterHelperTest {

    private fun sampleItem(
        symbol: String,
        exchange: String,
        assetClass: String,
        feedMode: String,
        changePct: Double = 0.0,
        bid: Double? = null,
        ask: Double? = null,
        pinned: Boolean = false,
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol.substringAfter(':'),
        subtitle = "$symbol sample",
        exchange = exchange,
        assetClass = assetClass,
        feedMode = feedMode,
        price = 100.0,
        changePct = changePct,
        decimals = 2,
        bid = bid,
        ask = ask,
        pinned = pinned,
    )

    @Test
    fun classifiesCryptoFxMetalsAndStocksAccurately() {
        assertEquals(WatchlistAssetFilter.CRYPTO, WatchlistFilterHelper.classifyAssetFilter(sampleItem("BTCUSDT", "BINANCE", "crypto", "crypto")))
        assertEquals(WatchlistAssetFilter.FX_METALS, WatchlistFilterHelper.classifyAssetFilter(sampleItem("OANDA:XAUUSD", "OANDA", "metal", "forex")))
        assertEquals(WatchlistAssetFilter.FX_METALS, WatchlistFilterHelper.classifyAssetFilter(sampleItem("FX:EURUSD", "FX", "forex", "forex")))
        assertEquals(WatchlistAssetFilter.STOCKS, WatchlistFilterHelper.classifyAssetFilter(sampleItem("NASDAQ:NVDA", "NASDAQ", "stock", "america")))
        assertEquals(WatchlistAssetFilter.STOCKS, WatchlistFilterHelper.classifyAssetFilter(sampleItem("SET:PTT", "SET", "stock", "thailand")))
    }

    @Test
    fun countsAndFiltersWhileKeepingPinnedItemsFirst() {
        val items = listOf(
            sampleItem("BTCUSDT", "BINANCE", "crypto", "crypto", pinned = false),
            sampleItem("ETHUSDT", "BINANCE", "crypto", "crypto", pinned = true),
            sampleItem("OANDA:XAUUSD", "OANDA", "metal", "forex", pinned = false),
            sampleItem("NASDAQ:AAPL", "NASDAQ", "stock", "america", pinned = false),
            sampleItem("SET:PTT", "SET", "stock", "thailand", pinned = true),
        )
        val counts = WatchlistFilterHelper.countByFilter(items)
        assertEquals(5, counts[WatchlistAssetFilter.ALL])
        assertEquals(2, counts[WatchlistAssetFilter.CRYPTO])
        assertEquals(1, counts[WatchlistAssetFilter.FX_METALS])
        assertEquals(2, counts[WatchlistAssetFilter.STOCKS])

        val crypto = WatchlistFilterHelper.filterAndSort(items, WatchlistAssetFilter.CRYPTO)
        assertEquals(listOf("ETHUSDT", "BTCUSDT"), crypto.map { it.symbol })

        val stocks = WatchlistFilterHelper.filterAndSort(items, WatchlistAssetFilter.STOCKS)
        assertEquals(listOf("SET:PTT", "NASDAQ:AAPL"), stocks.map { it.symbol })
    }

    @Test
    fun computesMomentumBarAndSpreadTightnessSafely() {
        val tightCrypto = sampleItem("BTCUSDT", "BINANCE", "crypto", "crypto", changePct = 2.5, bid = 100.0, ask = 100.01)
        val wideFx = sampleItem("FX:EURUSD", "FX", "forex", "forex", changePct = -4.0, bid = 1.0700, ask = 1.0725)
        val nanItem = sampleItem("NASDAQ:NVDA", "NASDAQ", "stock", "america", changePct = Double.NaN, bid = 105.0, ask = 104.0)
        val tinyMove = sampleItem("ETHUSDT", "BINANCE", "crypto", "crypto", changePct = 0.05)

        val ref = WatchlistFilterHelper.computeReferenceMaxMove(listOf(tightCrypto, wideFx, nanItem))
        assertEquals(4.0, ref, 1e-6)

        val tightBar = WatchlistFilterHelper.computeMomentumBar(tightCrypto, ref)
        assertTrue(tightBar.isBullish)
        assertEquals(SpreadTightness.TIGHT, tightBar.tightness)
        assertEquals(0.625f, tightBar.fillFraction, 1e-3f)

        val wideBar = WatchlistFilterHelper.computeMomentumBar(wideFx, ref)
        assertFalse(wideBar.isBullish)
        assertEquals(SpreadTightness.WIDE, wideBar.tightness)
        assertEquals(1.0f, wideBar.fillFraction, 1e-3f)

        val nanBar = WatchlistFilterHelper.computeMomentumBar(nanItem, ref)
        assertEquals(0.0f, nanBar.fillFraction)
        assertNull(nanBar.spreadBps)
        assertEquals(SpreadTightness.UNKNOWN, nanBar.tightness)

        val tinyBar = WatchlistFilterHelper.computeMomentumBar(tinyMove, ref)
        assertTrue(tinyBar.fillFraction >= 0.06f)
    }
}
