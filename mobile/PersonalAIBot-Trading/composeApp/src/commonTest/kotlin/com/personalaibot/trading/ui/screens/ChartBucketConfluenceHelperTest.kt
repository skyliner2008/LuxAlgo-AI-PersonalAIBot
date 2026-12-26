package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartBucketConfluenceHelperTest {

    private fun trendBars(count: Int, startPrice: Double, step: Double): List<MarketBar> =
        (0 until count).map { i ->
            val close = startPrice + step * i
            val open = close - step * 0.5
            MarketBar(
                time = 1_766_000_000_000L + i * 60_000L,
                open = open,
                high = maxOf(open, close) + 0.5,
                low = minOf(open, close) - 0.5,
                close = close,
                volume = 10.0,
            )
        }

    @Test
    fun detectsBullAndBearAlignmentAcross1x4x16xBuckets() {
        val up = ChartBucketConfluenceHelper.evaluate(trendBars(160, 100.0, 1.0))
        assertEquals(3, up.buckets.size)
        assertEquals(3, up.activeBuckets)
        assertEquals(MtfTrendDirection.BULL, up.alignedDirection)
        assertEquals(3, up.bullCount)
        assertEquals(0, up.bearCount)
        assertEquals(RsiRegime.OVERBOUGHT, up.buckets[0].rsiRegime)

        val down = ChartBucketConfluenceHelper.evaluate(trendBars(160, 500.0, -1.0))
        assertEquals(MtfTrendDirection.BEAR, down.alignedDirection)
        assertEquals(3, down.bearCount)
        assertEquals(RsiRegime.OVERSOLD, down.buckets[0].rsiRegime)
    }

    @Test
    fun filtersInvalidBarsAndHandlesShortHistoryGracefully() {
        val agg = ChartBucketConfluenceHelper.aggregateBuckets(
            listOf(
                MarketBar(1L, 10.0, 12.0, 9.0, 11.0, 5.0),
                MarketBar(2L, Double.NaN, 12.0, 9.0, 11.0, 5.0),
                MarketBar(3L, 11.0, 15.0, 10.0, 14.0, 7.0),
                MarketBar(4L, 14.0, 16.0, 13.0, 15.0, 3.0),
            ),
            factor = 4,
        )
        assertEquals(1, agg.size)
        assertEquals(10.0, agg[0].open)
        assertEquals(16.0, agg[0].high)
        assertEquals(9.0, agg[0].low)
        assertEquals(15.0, agg[0].close)
        assertEquals(15.0, agg[0].volume)

        val tiny = ChartBucketConfluenceHelper.evaluate(trendBars(12, 100.0, 0.5))
        assertEquals(1, tiny.activeBuckets)
        assertFalse(tiny.buckets[1].sufficient)
        assertNull(tiny.buckets[1].rsi)
        assertEquals(MtfTrendDirection.NEUTRAL, tiny.alignedDirection)
        assertEquals("—", ChartBucketConfluenceHelper.formatRsiShort(null))
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        val up = ChartBucketConfluenceHelper.evaluate(trendBars(160, 100.0, 1.0))
        assertEquals(5, AppLang.entries.map { ChartBucketConfluenceHelper.headerLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartBucketConfluenceHelper.alignedLabel(up, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartBucketConfluenceHelper.regimeLabel(RsiRegime.OVERBOUGHT, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartBucketConfluenceHelper.regimeLabel(RsiRegime.OVERSOLD, it) }.toSet().size)
        assertTrue(AppLang.entries.all { ChartBucketConfluenceHelper.alignedLabel(up, it).contains("3/3") })
    }
}
