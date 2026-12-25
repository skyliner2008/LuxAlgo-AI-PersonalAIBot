package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class WatchlistRangeHelperTest {

    private fun wlItem(symbol: String, changePct: Double) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "BINANCE",
        feedMode = "crypto",
        assetClass = "crypto",
        price = 100.0,
        changePct = changePct,
        decimals = 2,
    )

    @Test
    fun computePeerMetrics_ranksLeaderNeutralAndLaggard() {
        val items = listOf(
            wlItem("LAGGARD", -4.0),
            wlItem("MID", 0.0),
            wlItem("LEADER", 4.0),
        )
        val map = WatchlistRangeHelper.computePeerMetrics(items)
        assertEquals(3, map.size)
        val lag = map.getValue("LAGGARD")
        val mid = map.getValue("MID")
        val lead = map.getValue("LEADER")
        assertEquals(0, lag.percentile)
        assertEquals(RelativeStrengthTier.LAGGARD, lag.tier)
        assertTrue(abs(lag.rangePosition - 0.0f) < 1e-4f)
        assertEquals(50, mid.percentile)
        assertEquals(RelativeStrengthTier.NEUTRAL, mid.tier)
        assertTrue(abs(mid.rangePosition - 0.5f) < 1e-4f)
        assertEquals(100, lead.percentile)
        assertEquals(RelativeStrengthTier.LEADER, lead.tier)
        assertTrue(abs(lead.rangePosition - 1.0f) < 1e-4f)
    }

    @Test
    fun computePeerMetrics_handlesSingleItemAndAllTiedSafely() {
        assertTrue(WatchlistRangeHelper.computePeerMetrics(emptyList()).isEmpty())
        val single = WatchlistRangeHelper.computePeerMetrics(listOf(wlItem("BTC", 2.5))).getValue("BTC")
        assertEquals(50, single.percentile)
        assertEquals(0.5f, single.rangePosition)
        assertEquals(RelativeStrengthTier.NEUTRAL, single.tier)

        val tied = WatchlistRangeHelper.computePeerMetrics(listOf(wlItem("A", 1.0), wlItem("B", 1.0)))
        assertEquals(50, tied.getValue("A").percentile)
        assertEquals(50, tied.getValue("B").percentile)
    }

    @Test
    fun computePeerMetrics_sanitizesNaNAndInfinityInputs() {
        val map = WatchlistRangeHelper.computePeerMetrics(
            listOf(
                wlItem("NAN", Double.NaN),
                wlItem("INF", Double.POSITIVE_INFINITY),
                wlItem("UP", 5.0),
            ),
        )
        assertEquals(0f, map.getValue("NAN").rangePosition)
        assertEquals(0f, map.getValue("INF").rangePosition)
        assertEquals(1f, map.getValue("UP").rangePosition)
        assertEquals(RelativeStrengthTier.LEADER, map.getValue("UP").tier)
    }
}
