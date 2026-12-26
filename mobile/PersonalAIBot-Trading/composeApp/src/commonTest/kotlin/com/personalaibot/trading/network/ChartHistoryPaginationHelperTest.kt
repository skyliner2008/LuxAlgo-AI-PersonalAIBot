package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartHistoryPaginationHelperTest {

    private fun bar(t: Long, p: Double = 100.0) = MarketBar(
        time = t,
        open = p,
        high = p + 2.0,
        low = p - 2.0,
        close = p + 1.0,
        volume = 10.0,
    )

    @Test
    fun mergesAndDedupesStrictlyOlderBarsAndPreservesAnchorMath() {
        val existing = (100L..109L).map { bar(it * 60_000L, 100.0 + it) }
        val olderWithOverlap = (90L..102L).map { bar(it * 60_000L, 100.0 + it) }

        val merged = ChartHistoryPaginationHelper.mergeOlderBars(existing, olderWithOverlap)
        assertEquals(20, merged.size)
        assertEquals(90L * 60_000L, merged.first().time)
        assertEquals(109L * 60_000L, merged.last().time)

        // Viewport anchor check: rightOffset from right edge keeps identical visible candles after prepend
        val visibleCount = 5
        val rightOffset = existing.size - visibleCount // viewing existing[0..4] (times 100..104)
        val oldFirstVisible = existing[existing.size - rightOffset - visibleCount].time
        val newFirstVisible = merged[merged.size - rightOffset - visibleCount].time
        assertEquals(oldFirstVisible, newFirstVisible)

        // Respects maxBars cap (retaining newest bars)
        val capped = ChartHistoryPaginationHelper.mergeOlderBars(existing, olderWithOverlap, maxBars = 12)
        assertEquals(12, capped.size)
        assertEquals(109L * 60_000L, capped.last().time)
    }

    @Test
    fun triggersPrefetchOnlyNearLeftEdgeAndBelowCap() {
        assertFalse(ChartHistoryPaginationHelper.shouldPrefetchOlder(totalBars = 800, clampedRightOffset = 100, maxRightOffset = 748))
        assertTrue(ChartHistoryPaginationHelper.shouldPrefetchOlder(totalBars = 800, clampedRightOffset = 723, maxRightOffset = 748))
        assertTrue(ChartHistoryPaginationHelper.shouldPrefetchOlder(totalBars = 800, clampedRightOffset = 748, maxRightOffset = 748))
        assertFalse(ChartHistoryPaginationHelper.shouldPrefetchOlder(totalBars = 3_000, clampedRightOffset = 2948, maxRightOffset = 2948))
        assertFalse(ChartHistoryPaginationHelper.shouldPrefetchOlder(totalBars = 20, clampedRightOffset = 8, maxRightOffset = 8))
    }

    @Test
    fun computesSafeYahooBackfillWindowsWithinHardLookbackLimits() {
        val nowSec = 1_798_300_000L
        val nowMs = nowSec * 1000L

        // 15m candle 10 days ago -> still within 58-day Yahoo limit
        val w15m = ChartHistoryPaginationHelper.computeYahooBackfillWindow("15m", (nowSec - 10L * 86_400L) * 1000L, nowMs)
        assertNotNull(w15m)
        assertTrue(w15m.second > w15m.first)
        assertTrue(w15m.first >= nowSec - 58L * 86_400L)

        // 15m candle already 58 days ago -> exhausted (null)
        val exhausted15m = ChartHistoryPaginationHelper.computeYahooBackfillWindow("15m", (nowSec - 58L * 86_400L) * 1000L, nowMs)
        assertNull(exhausted15m)

        // 1d candle 5 years ago -> backfills another 5 years cleanly
        val w1d = ChartHistoryPaginationHelper.computeYahooBackfillWindow("1d", (nowSec - 5L * 365L * 86_400L) * 1000L, nowMs)
        assertNotNull(w1d)
        assertTrue(w1d.second - w1d.first >= 4L * 365L * 86_400L)
    }
}
