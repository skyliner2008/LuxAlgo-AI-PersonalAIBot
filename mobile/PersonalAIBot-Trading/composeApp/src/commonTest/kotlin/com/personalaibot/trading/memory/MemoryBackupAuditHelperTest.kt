package com.personalaibot.trading.memory

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class MemoryBackupAuditHelperTest {

    @Test
    fun flagsEmptyMemoryAsInitializeAndHealthyWhenFullyEmbedded() {
        val init = MemoryBackupAuditHelper.audit(MemoryStatsSnapshot(), nowMs = 1_000_000_000L)
        assertEquals(MemorySleepAction.INITIALIZE_MEMORY, init.recommendedAction)
        assertEquals(0, init.totalItems)
        assertNull(init.sleepOverdueHours)

        val now = 10_000_000_000L
        val healthy = MemoryBackupAuditHelper.audit(
            MemoryStatsSnapshot(
                coreCount = 3,
                workingCount = 4,
                archivalCount = 8,
                embeddedCount = 8,
                graphNodesCount = 5,
                graphEdgesCount = 7,
                lastSleepCycleAt = now - 3_600_000L, // 1h ago
                totalSleepCycles = 2,
            ),
            nowMs = now,
        )
        assertEquals(MemorySleepAction.HEALTHY, healthy.recommendedAction)
        assertEquals(0, healthy.unembeddedCount)
        assertEquals(100, healthy.embeddedCoveragePct)
        assertEquals(27, healthy.totalItems)
        assertEquals(1L, healthy.sleepOverdueHours)
    }

    @Test
    fun recommendsSleepOnUnembeddedBacklogOrWorkingMemoryPressure() {
        val soon = MemoryBackupAuditHelper.audit(
            MemoryStatsSnapshot(archivalCount = 5, embeddedCount = 3, totalSleepCycles = 1),
            nowMs = 10_000_000_000L,
        )
        assertEquals(MemorySleepAction.RUN_SLEEP_SOON, soon.recommendedAction)
        assertEquals(2, soon.unembeddedCount)

        val urgent = MemoryBackupAuditHelper.audit(
            MemoryStatsSnapshot(archivalCount = 12, embeddedCount = 4, workingCount = 6),
            nowMs = 10_000_000_000L,
        )
        assertEquals(MemorySleepAction.SLEEP_RECOMMENDED, urgent.recommendedAction)
        assertEquals(8, urgent.unembeddedCount)
    }

    @Test
    fun sanitizesNegativeCountsAndFutureSleepTimestamps() {
        val res = MemoryBackupAuditHelper.audit(
            MemoryStatsSnapshot(
                coreCount = -2,
                workingCount = -1,
                archivalCount = 2,
                embeddedCount = 5,
                lastSleepCycleAt = 20_000_000_000L,
            ),
            nowMs = 10_000_000_000L,
        )
        assertEquals(2, res.totalItems)
        assertEquals(0, res.unembeddedCount)
        assertNull(res.sleepOverdueHours)
        assertEquals(MemorySleepAction.HEALTHY, res.recommendedAction)
    }
}
