package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistLiquidityWindowHelperTest {

    // 2023-11-15T00:00:00Z = Wednesday (ISO dow = 3)
    private val wedMidnightMs = 1_700_006_400_000L
    private val msPerHour = 3_600_000L
    private val msPerDay = 86_400_000L

    @Test
    fun classifiesAllWeekdaySessionsAndPeakOverlap() {
        val asia = WatchlistLiquidityWindowHelper.evaluate(wedMidnightMs + 3 * msPerHour)
        assertNotNull(asia)
        assertEquals(LiquidityWindowKind.ASIA_RANGE, asia.kind)
        assertEquals(3, asia.isoDayOfWeek)
        assertFalse(asia.isPeakLiquidity)
        assertFalse(asia.isThinLiquidity)

        val london = WatchlistLiquidityWindowHelper.evaluate(wedMidnightMs + 10 * msPerHour)
        assertNotNull(london)
        assertEquals(LiquidityWindowKind.LONDON_SESSION, london.kind)

        val overlap = WatchlistLiquidityWindowHelper.evaluate(wedMidnightMs + 14 * msPerHour)
        assertNotNull(overlap)
        assertEquals(LiquidityWindowKind.LDN_NY_OVERLAP, overlap.kind)
        assertTrue(overlap.isPeakLiquidity)
        assertFalse(overlap.isThinLiquidity)

        val ny = WatchlistLiquidityWindowHelper.evaluate(wedMidnightMs + 19 * msPerHour)
        assertNotNull(ny)
        assertEquals(LiquidityWindowKind.NY_SESSION, ny.kind)
    }

    @Test
    fun classifiesWeekendThinningAndRejectsInvalidEpoch() {
        val friLate = wedMidnightMs + 2 * msPerDay + 22 * msPerHour
        val friRes = WatchlistLiquidityWindowHelper.evaluate(friLate)
        assertNotNull(friRes)
        assertEquals(LiquidityWindowKind.WEEKEND_THIN, friRes.kind)
        assertTrue(friRes.isThinLiquidity)

        val satNoon = wedMidnightMs + 3 * msPerDay + 12 * msPerHour
        val satRes = WatchlistLiquidityWindowHelper.evaluate(satNoon)
        assertNotNull(satRes)
        assertEquals(LiquidityWindowKind.WEEKEND_THIN, satRes.kind)

        val sunLateOpen = wedMidnightMs + 4 * msPerDay + 22 * msPerHour
        val sunRes = WatchlistLiquidityWindowHelper.evaluate(sunLateOpen)
        assertNotNull(sunRes)
        assertEquals(LiquidityWindowKind.ASIA_RANGE, sunRes.kind)

        assertNull(WatchlistLiquidityWindowHelper.evaluate(0L))
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryWindow() {
        for (kind in LiquidityWindowKind.entries) {
            val labels = AppLang.entries.map { WatchlistLiquidityWindowHelper.pillText(kind, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
