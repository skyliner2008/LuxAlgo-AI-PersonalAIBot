package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.memory.MemoryStatsSnapshot
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class MenuMemoryHealthHelperTest {

    @Test
    fun classifiesReadyPartialOfflineAndEmptyTiers() {
        val nowMs = 1_700_000_000_000L
        val recentSleep = nowMs - 6L * 3_600_000L
        val staleSleep = nowMs - 72L * 3_600_000L

        val ready = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(
                coreCount = 4,
                workingCount = 12,
                archivalCount = 20,
                embeddedCount = 18,
                activeVectorSpace = "gemma2-q4-768d",
                lastSleepCycleAt = recentSleep,
                totalSleepCycles = 5,
            ),
            onnxLoaded = true,
            nowMs = nowMs,
        )
        assertEquals(MemoryHealthTier.READY, ready.tier)
        assertEquals(90, ready.embedCoveragePct)
        assertFalse(ready.isSleepStale)
        assertNotNull(ready.lastSleepAgeHours)

        val partial = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(
                archivalCount = 10,
                embeddedCount = 5,
                lastSleepCycleAt = staleSleep,
            ),
            onnxLoaded = true,
            nowMs = nowMs,
        )
        assertEquals(MemoryHealthTier.PARTIAL, partial.tier)
        assertEquals(50, partial.embedCoveragePct)
        assertTrue(partial.isSleepStale)

        val offline = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(archivalCount = 6, embeddedCount = 0),
            onnxLoaded = false,
            nowMs = nowMs,
        )
        assertEquals(MemoryHealthTier.OFFLINE, offline.tier)
        assertTrue(offline.isSleepStale)

        val empty = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(),
            onnxLoaded = false,
            nowMs = nowMs,
        )
        assertEquals(MemoryHealthTier.EMPTY, empty.tier)
        assertFalse(empty.isSleepStale)
    }

    @Test
    fun clampsOverflowedCountsAndHandlesFutureTimestamp() {
        val nowMs = 1_700_000_000_000L
        val res = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(
                archivalCount = 5,
                embeddedCount = 99,
                lastSleepCycleAt = nowMs + 60_000L,
            ),
            onnxLoaded = true,
            nowMs = nowMs,
        )
        assertEquals(5, res.embeddedCount)
        assertEquals(100, res.embedCoveragePct)
        assertEquals(MemoryHealthTier.READY, res.tier)
        assertEquals(null, res.lastSleepAgeHours)
        assertTrue(res.isSleepStale)
    }

    @Test
    fun emitsDistinctFiveLanguageBadgesAndPills() {
        val nowMs = 1_700_000_000_000L
        val summary = MenuMemoryHealthHelper.evaluate(
            stats = MemoryStatsSnapshot(
                archivalCount = 20,
                embeddedCount = 16,
                lastSleepCycleAt = nowMs - 3L * 3_600_000L,
            ),
            onnxLoaded = true,
            nowMs = nowMs,
        )
        for (tier in MemoryHealthTier.entries) {
            val badges = AppLang.entries.map { MenuMemoryHealthHelper.badgeText(tier, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }
        val pills = AppLang.entries.map { MenuMemoryHealthHelper.pillText(summary, it) }
        assertTrue(pills.all { it.isNotBlank() })
        assertEquals(AppLang.entries.size, pills.toSet().size)
    }
}
