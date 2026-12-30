package com.personalaibot.trading.ui.components

import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.indicators.SubPaneSeries
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class ChartViewportBoundsTest {

    private fun sampleBar(i: Int, open: Double, high: Double, low: Double, close: Double) = MarketBar(
        time = 1_700_000_000_000L + i * 60_000L,
        open = open,
        high = high,
        low = low,
        close = close,
        volume = 100.0 + i,
    )

    @Test
    fun computeSliceHandlesEmptySparseAnd3000BarRapidPanZoomWithoutIoob() {
        val emptySlice = ChartViewportBoundsHelper.computeSlice(0, Float.NaN, Float.POSITIVE_INFINITY)
        assertEquals(0, emptySlice.startIdx)
        assertEquals(0, emptySlice.endIdx)
        assertEquals(0, emptySlice.maxRightOffset)

        for (sparseSize in listOf(1, 2, 3, 4)) {
            val s = ChartViewportBoundsHelper.computeSlice(sparseSize, 52f, 999f)
            assertTrue(s.startIdx in 0..s.endIdx)
            assertTrue(s.endIdx <= sparseSize)
            assertEquals(0, s.clampedRightOffset)
        }

        // Full 3,000-bar history under extreme pinch-zoom & pan inputs
        val zoomedIn = ChartViewportBoundsHelper.computeSlice(3_000, 1f, -50f)
        assertEquals(12, zoomedIn.safeVisible)
        assertEquals(0, zoomedIn.clampedRightOffset)
        assertEquals(2_988, zoomedIn.startIdx)
        assertEquals(3_000, zoomedIn.endIdx)

        val zoomedOutLeftEdge = ChartViewportBoundsHelper.computeSlice(3_000, 9999f, 50_000f)
        assertEquals(240, zoomedOutLeftEdge.safeVisible)
        assertEquals(2_760, zoomedOutLeftEdge.maxRightOffset)
        assertEquals(0, zoomedOutLeftEdge.startIdx)
        assertEquals(240, zoomedOutLeftEdge.endIdx)
    }

    @Test
    fun computePriceBoundsNeverCollapsesToNanAcrossSparseFlatOrCorruptBars() {
        val corrupt = listOf(
            sampleBar(0, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NaN),
            sampleBar(1, 100.0, 100.0, 100.0, 100.0),
        )
        val b = ChartViewportBoundsHelper.computePriceBounds(corrupt, Float.NaN, Float.POSITIVE_INFINITY)
        assertTrue(b.priceHigh.isFinite() && b.priceLow.isFinite() && b.priceRange.isFinite())
        assertTrue(b.priceRange > 0.0)
        assertTrue(b.priceHigh > b.priceLow)

        val empty = ChartViewportBoundsHelper.computePriceBounds(emptyList(), 0.01f, -99f)
        assertTrue(empty.priceHigh.isFinite() && empty.priceLow.isFinite() && empty.priceRange > 0.0)
    }

    @Test
    fun computeSubPaneBoundsGuardsNonFiniteSeriesRefLevelsAnd3000BarWindow() {
        val values3000 = List<Double?>(3_000) { idx ->
            when {
                idx % 50 == 0 -> Double.NaN
                idx % 75 == 0 -> Double.POSITIVE_INFINITY
                idx == 2_999 -> Double.NaN
                else -> 40.0 + (idx % 30)
            }
        }
        val pane = SubPaneModel(
            indicatorId = "rsi-audit",
            title = "RSI(14)",
            series = listOf(SubPaneSeries(id = "rsi", label = "RSI", values = values3000, colorHex = 0xFF38BDF8L)),
            refLevels = listOf(30.0, 70.0, Double.NaN, Double.POSITIVE_INFINITY),
        )
        val tail = ChartViewportBoundsHelper.computeSubPaneBounds(pane, startIdx = 2_880, visibleCount = 120)
        assertTrue(tail.lo.isFinite() && tail.hi.isFinite() && tail.span > 0.0)
        assertTrue(tail.lo <= 30.0 && tail.hi >= 70.0)
        assertNotNull(tail.latestValue)
        assertTrue(tail.latestValue.isFinite())

        val flatSparse = SubPaneModel(
            indicatorId = "atr-flat",
            title = "ATR(14)",
            series = listOf(SubPaneSeries(id = "atr", label = "ATR", values = listOf(5.0, 5.0, 5.0), colorHex = 0xFFF59E0BL)),
        )
        val flatBounds = ChartViewportBoundsHelper.computeSubPaneBounds(flatSparse, startIdx = 0, visibleCount = 52)
        assertTrue(flatBounds.lo.isFinite() && flatBounds.hi.isFinite() && flatBounds.span >= 1.0)
        assertEquals(5.0, flatBounds.latestValue)
    }

    @Test
    fun computeSubPaneBoundsGuardsIntOverflowUnderExtremeGestureWindow() {
        val pane = SubPaneModel(
            indicatorId = "overflow-audit",
            title = "RSI",
            series = listOf(SubPaneSeries(id = "rsi", label = "RSI", values = listOf(35.0, 50.0, 65.0), colorHex = 0xFF38BDF8L)),
        )
        val b = ChartViewportBoundsHelper.computeSubPaneBounds(
            pane = pane,
            startIdx = 1,
            visibleCount = Int.MAX_VALUE,
        )
        assertTrue(b.lo.isFinite() && b.hi.isFinite() && b.span > 0.0)
        assertTrue(b.lo <= 50.0 && b.hi >= 65.0)
        assertEquals(65.0, b.latestValue)
    }
}
