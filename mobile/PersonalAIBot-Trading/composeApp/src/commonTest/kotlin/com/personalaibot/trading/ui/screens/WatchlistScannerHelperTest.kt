package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistScannerHelperTest {

    private fun asset(symbol: String, pinned: Boolean = false) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "TEST",
        feedMode = "crypto",
        assetClass = "crypto",
        price = 100.0,
        changePct = 1.0,
        decimals = 2,
        pinned = pinned,
    )

    private fun trendingBars(count: Int, step: Double): List<MarketBar> =
        List(count) { i ->
            val close = 100.0 + i * step
            MarketBar(
                time = 1_700_000_000_000L + i * 900_000L,
                open = close - step * 0.4,
                high = close + 0.8,
                low = close - 0.8,
                close = close,
                volume = 1_000.0 + i * 10.0,
            )
        }

    @Test
    fun selectTargetsPrioritizesPinnedAndEnforcesLimit() {
        val list = listOf(
            asset("A"),
            asset("B", pinned = true),
            asset("C"),
            asset("D", pinned = true),
            asset("E"),
        )
        val picked = WatchlistScannerHelper.selectTargets(list, maxCount = 3)
        assertEquals(listOf("B", "D", "A"), picked.map { it.symbol })
    }

    @Test
    fun scoreAndRankPrioritizeActionableSetupsAndDropShortHistory() {
        val shortResult = WatchlistScannerHelper.scoreItem(
            item = asset("TINY"),
            bars = trendingBars(10, 0.5),
            timeframe = "15m",
            equity = 100_000.0,
        )
        assertNull(shortResult)

        val bull = WatchlistScannerHelper.scoreItem(
            item = asset("BTCUSDT", pinned = true),
            bars = trendingBars(60, 0.7),
            timeframe = "15m",
            equity = 100_000.0,
            tvRating = "STRONG_BUY",
            tvRsi = 60.0,
        )
        val bear = WatchlistScannerHelper.scoreItem(
            item = asset("ETHUSDT"),
            bars = trendingBars(60, -0.5),
            timeframe = "15m",
            equity = 100_000.0,
            tvRating = "SELL",
            tvRsi = 40.0,
        )
        assertNotNull(bull)
        assertNotNull(bear)
        assertEquals("long", bull.bias)
        assertEquals("short", bear.bias)

        val flat = SignalOpportunityItem(
            symbol = "FLAT",
            displaySymbol = "FLAT",
            assetClass = "equity",
            timeframe = "15m",
            price = 50.0,
            decimals = 2,
            bias = "neutral",
            score = 8,
            confidence = 46,
            rsi = 50.0,
            atrPct = 0.5,
            tpPct = 1.5,
            slPct = 0.75,
            notionalUsd = 5_000.0,
        )
        val ranked = WatchlistScannerHelper.rankOpportunities(listOf(flat, bear, bull))
        assertEquals("neutral", ranked.last().bias)
        assertTrue(abs(ranked.first().score) >= abs(ranked[1].score))
    }

    @Test
    fun buildProposalFromOpportunityComputesExactLongAndShortBrackets() {
        val neutral = SignalOpportunityItem(
            symbol = "SPY", displaySymbol = "SPY", assetClass = "equity", timeframe = "15m",
            price = 500.0, decimals = 2, bias = "neutral", score = 0, confidence = 42,
            rsi = 50.0, atrPct = 0.5, tpPct = 2.0, slPct = 1.0, notionalUsd = 5_000.0,
        )
        assertNull(WatchlistScannerHelper.buildProposalFromOpportunity(neutral, 1L))

        val longOp = neutral.copy(symbol = "BTCUSDT", displaySymbol = "BTCUSDT", bias = "long", price = 100_000.0, tpPct = 3.0, slPct = 1.5, confidence = 78)
        val longProp = WatchlistScannerHelper.buildProposalFromOpportunity(longOp, 42L)
        assertNotNull(longProp)
        assertEquals("buy", longProp.side)
        assertTrue(abs(longProp.takeProfitPrice - 103_000.0) < 1e-4)
        assertTrue(abs(longProp.stopLossPrice - 98_500.0) < 1e-4)

        val shortOp = longOp.copy(bias = "short", price = 2_000.0, tpPct = 4.0, slPct = 2.0)
        val shortProp = WatchlistScannerHelper.buildProposalFromOpportunity(shortOp, 43L)
        assertNotNull(shortProp)
        assertEquals("sell", shortProp.side)
        assertTrue(abs(shortProp.takeProfitPrice - 1_920.0) < 1e-4)
        assertTrue(abs(shortProp.stopLossPrice - 2_040.0) < 1e-4)
    }
}
