package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class WatchlistAllocationHelperTest {

    @Test
    fun summarizesOpenPositionsNotionalAndFlagsOverConcentration() {
        val positions = listOf(
            PositionItem(id = "p1", symbol = "BTCUSDT", side = "long", quantity = 0.1, currentPrice = 70_000.0), // $7K Crypto (70%)
            PositionItem(id = "p2", symbol = "OANDA:XAUUSD", side = "long", quantity = 1.0, currentPrice = 2_000.0), // $2K Metals (20%)
            PositionItem(id = "p3", symbol = "FX:EURUSD", side = "short", quantity = 1_000.0, currentPrice = 1.0), // $1K FX (10%)
            PositionItem(id = "dust", symbol = "AAPL", side = "long", quantity = 0.0, currentPrice = 200.0), // dust dropped
        )
        val sum = WatchlistAllocationHelper.summarize(positions, emptyList())
        assertEquals(AllocationSourceMode.POSITIONS, sum.mode)
        assertEquals(3, sum.totalCount)
        assertTrue(abs(sum.totalNotionalUsd - 10_000.0) < 1e-6)
        assertEquals(AllocationBucket.CRYPTO, sum.dominantBucket)
        assertTrue(abs(sum.dominantSharePct - 70.0) < 1e-6)
        assertTrue(sum.isConcentrated)
        assertEquals(AllocationBucket.METALS, sum.slices[1].bucket)
        assertEquals(AllocationBucket.FX, sum.slices[2].bucket)
    }

    @Test
    fun fallsBackToPinnedMixAndAvoidsSinglePinNoise() {
        val wl = listOf(
            WatchlistItem(symbol = "NVDA", displayTitle = "NVDA", subtitle = "", exchange = "NASDAQ", feedMode = "equity", assetClass = "equity", price = 130.0, changePct = 1.2, decimals = 2, pinned = true),
            WatchlistItem(symbol = "AAPL", displayTitle = "AAPL", subtitle = "", exchange = "NASDAQ", feedMode = "equity", assetClass = "equity", price = 220.0, changePct = 0.4, decimals = 2, pinned = true),
            WatchlistItem(symbol = "FX:EURUSD", displayTitle = "EURUSD", subtitle = "", exchange = "FX", feedMode = "forex", assetClass = "forex", price = 1.08, changePct = -0.1, decimals = 5, pinned = true),
        )
        val mix = WatchlistAllocationHelper.summarize(emptyList(), wl)
        assertEquals(AllocationSourceMode.PINNED, mix.mode)
        assertEquals(3, mix.totalCount)
        assertEquals(AllocationBucket.US, mix.dominantBucket)
        assertTrue(mix.isConcentrated) // 2/3 = 66.7% >= 60%

        val singlePin = WatchlistAllocationHelper.summarize(emptyList(), listOf(wl.first()))
        assertEquals(AllocationSourceMode.PINNED, singlePin.mode)
        assertFalse(singlePin.isConcentrated)

        val empty = WatchlistAllocationHelper.summarize(emptyList(), emptyList())
        assertEquals(AllocationSourceMode.EMPTY, empty.mode)
    }

    @Test
    fun providesFiveLanguageHeadersAndConcentrationBadges() {
        val summary = AllocationSummary(
            mode = AllocationSourceMode.POSITIONS,
            totalCount = 2,
            totalNotionalUsd = 10_000.0,
            slices = listOf(AllocationSlice(AllocationBucket.CRYPTO, 2, 10_000.0, 100.0)),
            dominantBucket = AllocationBucket.CRYPTO,
            dominantSharePct = 100.0,
            isConcentrated = true,
        )
        assertEquals(5, AppLang.entries.map { WatchlistAllocationHelper.headerLabel(summary, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { WatchlistAllocationHelper.concentrationBadge(it) }.toSet().size)
        assertEquals("Metals 25%", WatchlistAllocationHelper.chipLabel(AllocationSlice(AllocationBucket.METALS, 1, 250.0, 25.0), AppLang.EN))
    }
}
