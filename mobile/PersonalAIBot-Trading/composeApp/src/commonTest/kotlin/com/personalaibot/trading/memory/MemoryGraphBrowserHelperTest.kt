package com.personalaibot.trading.memory

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MemoryGraphBrowserHelperTest {

    @Test
    fun filtersTriplesByMultiTokenAndSortsByWeightDescending() {
        val edges = listOf(
            GraphEdgeRecord(1L, "btcusdt", "correlates_with", "xauusd", 1.2),
            GraphEdgeRecord(2L, "btcusdt", "prefers_strategy", "smc_ob", 2.8),
            GraphEdgeRecord(3L, "eurusd", "sensitive_to", "fomc", 1.9),
            GraphEdgeRecord(4L, "btcusdt", "noisy_edge", "noise", Double.NaN),
        )
        val allSorted = MemoryGraphBrowserHelper.filterEdges(edges, "")
        assertEquals(listOf(2L, 3L, 1L, 4L), allSorted.map { it.id })

        val matched = MemoryGraphBrowserHelper.filterEdges(edges, "BTC smc")
        assertEquals(listOf(2L), matched.map { it.id })

        val byRel = MemoryGraphBrowserHelper.filterEdges(edges, "sensitive")
        assertEquals(listOf(3L), byRel.map { it.id })

        assertTrue(MemoryGraphBrowserHelper.filterEdges(edges, "nonexistent").isEmpty())
    }

    @Test
    fun summarizesSleepCycleSafelyWithZeroDivisionGuards() {
        val empty = MemoryGraphBrowserHelper.summarizeSleepCycle(MemoryStatsSnapshot())
        assertFalse(empty.hasSlept)
        assertEquals(0, empty.embeddedCoveragePct)
        assertEquals(0.0, empty.avgEdgesPerNode)

        val populated = MemoryGraphBrowserHelper.summarizeSleepCycle(
            MemoryStatsSnapshot(
                archivalCount = 20,
                embeddedCount = 15,
                graphNodesCount = 10,
                graphEdgesCount = 25,
                totalSleepCycles = 3,
                lastSleepCycleAt = 1_700_000_000_000L,
            ),
        )
        assertTrue(populated.hasSlept)
        assertEquals(75, populated.embeddedCoveragePct)
        assertEquals(2.5, populated.avgEdgesPerNode, 1e-6)
        assertEquals("2.5", MemoryGraphBrowserHelper.formatOneDecimal(populated.avgEdgesPerNode))
        assertEquals("0.0", MemoryGraphBrowserHelper.formatOneDecimal(Double.NaN))
    }

    @Test
    fun formatsLastSleepAgeAcrossTimeBuckets() {
        val now = 1_700_000_000_000L
        assertEquals("never", MemoryGraphBrowserHelper.formatLastSleepAge(0L, now, "never"))
        assertEquals("<1m", MemoryGraphBrowserHelper.formatLastSleepAge(now - 20_000L, now))
        assertEquals("12m", MemoryGraphBrowserHelper.formatLastSleepAge(now - 12 * 60_000L, now))
        assertEquals("3h", MemoryGraphBrowserHelper.formatLastSleepAge(now - 3 * 3_600_000L, now))
        assertEquals("2d", MemoryGraphBrowserHelper.formatLastSleepAge(now - 2 * 86_400_000L, now))
    }
}
