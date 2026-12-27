package com.personalaibot.trading.memory

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MemoryReliabilityAuditTest {

    @Test
    fun duplicateFactPreventionCatchesExactNormalizedAndNearDuplicates() {
        assertTrue(
            MemoryCurationHelper.isDuplicateFact(
                "User prefers   SMC setups on XAUUSD 15m!",
                "user prefers smc setups on xauusd 15m!",
            ),
        )
        assertTrue(
            MemoryCurationHelper.isDuplicateFact(
                "Always keep daily drawdown below two percent on prop firm accounts",
                "Always keep daily drawdown below two percent on prop firm accounts today",
            ),
        )
        assertFalse(
            MemoryCurationHelper.isDuplicateFact(
                "BTC breakout setup above EMA50 on 1h chart",
                "Gold pullback near weekly demand zone on 15m",
            ),
        )
        val rows = listOf(
            ArchivalFactRow(id = 1L, content = "Raw Transcript (pre-sleep): Always verify edge first"),
            ArchivalFactRow(id = 7L, content = "Always verify edge first before sizing up on live accounts"),
        )
        assertEquals(7L, MemoryCurationHelper.findDuplicateFactId("Always verify edge first before sizing up on live accounts", rows))
        assertNull(MemoryCurationHelper.findDuplicateFactId("New completely distinct NVDA earnings note", rows))
    }

    @Test
    fun deduplicateHitsKeepsHighestScoringUniqueMemories() {
        val hits = listOf(
            MemorySearchHit(1L, "XAUUSD SMC order block setup with strict 2R stop loss", 0.62f, "sleep", "local", true),
            MemorySearchHit(2L, "xauusd   smc order block setup with strict 2r stop loss", 0.91f, "user", "local", true),
            MemorySearchHit(3L, "Avoid trading FOMC news spikes with tight stops", 0.80f, "coach", "local", true),
        )
        val deduped = MemoryCurationHelper.deduplicateHits(hits, limit = 5)
        assertEquals(listOf(2L, 3L), deduped.map { it.id })
    }

    @Test
    fun selectLowWeightEdgesToPruneProtectsHighWeightAndCleansStaleWeakEdges() {
        val edges = (1..70).map { i ->
            GraphEdgeRecord(
                id = i.toLong(),
                sourceName = "n$i",
                targetName = "m$i",
                relation = "co_occurs",
                weight = if (i <= 8) 0.25 else 0.9,
            )
        }
        val pruned = MemoryCurationHelper.selectLowWeightEdgesToPrune(
            edges = edges,
            minKeepWeight = 0.45,
            softThreshold = 60,
            maxEdgesToKeep = 120,
        )
        assertEquals((1L..8L).toList(), pruned)
        assertTrue(MemoryCurationHelper.selectLowWeightEdgesToPrune(edges.take(40)).isEmpty())
    }
}
