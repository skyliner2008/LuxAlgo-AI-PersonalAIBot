package com.personalaibot.trading.ui.components

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartViewportSpanHelperTest {

    @Test
    fun regressionRightEdgeAndOffScreenRightDoNotThrow() {
        // Exact crash coordinates from S22 Ultra Dropbox stack traces:
        // maximum 1125.0 < minimum 1128.5674 (1124.5674 + 4f) and 1125.0 < 1129.0 (1125.0 + 4f)
        val nearEdge = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 1124.5674f,
            rawEndX = 1180f,
            canvasWidth = 1125f,
            minWidth = 4f,
        )
        assertNotNull(nearEdge)
        assertEquals(1124.5674f, nearEdge.left)
        assertEquals(1125f, nearEdge.right)

        val exactRightEdge = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 1125f,
            rawEndX = 1200f,
            canvasWidth = 1125f,
            minWidth = 4f,
        )
        assertNull(exactRightEdge)

        val pastRightEdge = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 1350f,
            rawEndX = 1500f,
            canvasWidth = 1125f,
            minWidth = 6f,
        )
        assertNull(pastRightEdge)

        val openEndedFutureBox = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 1200f,
            rawEndX = null,
            canvasWidth = 1125f,
            minWidth = 6f,
        )
        assertNull(openEndedFutureBox)
    }

    @Test
    fun cullsOffScreenLeftAndClipsPartiallyVisibleSpans() {
        val offLeft = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = -420f,
            rawEndX = -15f,
            canvasWidth = 1125f,
            minWidth = 6f,
        )
        assertNull(offLeft)

        val partialLeft = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = -120f,
            rawEndX = 240f,
            canvasWidth = 1125f,
            minWidth = 6f,
        )
        assertNotNull(partialLeft)
        assertEquals(0f, partialLeft.left)
        assertEquals(240f, partialLeft.right)

        val openEndedVisible = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = -80f,
            rawEndX = null,
            canvasWidth = 1125f,
            minWidth = 6f,
        )
        assertNotNull(openEndedVisible)
        assertEquals(0f, openEndedVisible.left)
        assertEquals(1125f, openEndedVisible.right)
    }

    @Test
    fun handlesZeroWidthReversedIndicesAndNonFiniteInputsSafely() {
        val zeroWidthInside = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 500f,
            rawEndX = 500f,
            canvasWidth = 1125f,
            minWidth = 4f,
        )
        assertNotNull(zeroWidthInside)
        assertEquals(500f, zeroWidthInside.left)
        assertEquals(504f, zeroWidthInside.right)

        val reversed = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = 600f,
            rawEndX = 200f,
            canvasWidth = 1125f,
            minWidth = 4f,
        )
        assertNotNull(reversed)
        assertEquals(200f, reversed.left)
        assertEquals(600f, reversed.right)
        assertTrue(reversed.right > reversed.left)

        assertNull(ChartViewportSpanHelper.clipHorizontalSpan(Float.NaN, 300f, 1125f))
        assertNull(ChartViewportSpanHelper.clipHorizontalSpan(100f, Float.POSITIVE_INFINITY, 1125f))
        assertNull(ChartViewportSpanHelper.clipHorizontalSpan(100f, 300f, 0f))
    }
}
