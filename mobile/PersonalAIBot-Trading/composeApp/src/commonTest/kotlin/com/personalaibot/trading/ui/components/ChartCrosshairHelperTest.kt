package com.personalaibot.trading.ui.components

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartCrosshairHelperTest {

    @Test
    fun projectsTouchToBarIndexAndExactYPriceAcrossViewport() {
        val topLeft = ChartCrosshairHelper.projectTouch(
            touchX = 0f,
            touchY = 0f,
            canvasWidth = 1000f,
            canvasHeight = 800f,
            startIdx = 50,
            visibleBarCount = 40,
            priceHigh = 3700.0,
            priceRange = 200.0,
        )
        assertNotNull(topLeft)
        assertEquals(50, topLeft.barIndex)
        assertEquals(3700.0, topLeft.price, 1e-6)
        assertEquals(0f, topLeft.yFraction, 1e-6f)

        val mid = ChartCrosshairHelper.projectTouch(
            touchX = 460f, // half of 920f plotW -> slot 20
            touchY = 400f, // half of 800f -> 3600.0
            canvasWidth = 1000f,
            canvasHeight = 800f,
            startIdx = 50,
            visibleBarCount = 40,
            priceHigh = 3700.0,
            priceRange = 200.0,
        )
        assertNotNull(mid)
        assertEquals(70, mid.barIndex)
        assertEquals(3600.0, mid.price, 1e-6)
        assertEquals(0.5f, mid.yFraction, 1e-6f)

        val farRightClamped = ChartCrosshairHelper.projectTouch(
            touchX = 1200f,
            touchY = 950f,
            canvasWidth = 1000f,
            canvasHeight = 800f,
            startIdx = 50,
            visibleBarCount = 40,
            priceHigh = 3700.0,
            priceRange = 200.0,
        )
        assertNotNull(farRightClamped)
        assertEquals(89, farRightClamped.barIndex)
        assertEquals(3500.0, farRightClamped.price, 1e-6)
        assertEquals(1f, farRightClamped.yFraction, 1e-6f)
    }

    @Test
    fun guardsInvalidAndNonFiniteInputsCleanly() {
        assertNull(ChartCrosshairHelper.projectTouch(100f, 100f, 1000f, 800f, 0, 0, 100.0, 10.0))
        assertNull(ChartCrosshairHelper.projectTouch(Float.NaN, 100f, 1000f, 800f, 0, 20, 100.0, 10.0))
        assertNull(ChartCrosshairHelper.projectTouch(100f, Float.POSITIVE_INFINITY, 1000f, 800f, 0, 20, 100.0, 10.0))
        assertNull(ChartCrosshairHelper.projectTouch(100f, 100f, 0f, 800f, 0, 20, 100.0, 10.0))
        assertNull(ChartCrosshairHelper.projectTouch(100f, 100f, 1000f, 800f, 0, 20, 100.0, 0.0))
    }

    @Test
    fun formatsCrosshairDateTimeInBangkokUtcPlus7() {
        // 2026-12-24 02:00:00 UTC == 2026-12-24 09:00:00 UTC+7 (Thursday = พฤ.)
        val epochMs = 1798077600_000L
        val full = ChartCrosshairHelper.formatCrosshairDateTime(epochMs, dateOnly = false)
        assertTrue(full.contains("24 ธ.ค. 26"), "expected Thai date in '$full'")
        assertTrue(full.endsWith("09:00"), "expected 09:00 UTC+7 in '$full'")
        assertTrue(full.startsWith("พฤ."), "expected Thursday prefix in '$full'")

        val dateOnly = ChartCrosshairHelper.formatCrosshairDateTime(epochMs, dateOnly = true)
        assertTrue(dateOnly.contains("24 ธ.ค. 26") && !dateOnly.contains("09:00"))
        assertEquals("--:--", ChartCrosshairHelper.formatCrosshairDateTime(0L))
        assertTrue(abs(ChartCrosshairHelper.LONG_PRESS_ACTIVATE_MS - 260L) == 0L)
    }
}
