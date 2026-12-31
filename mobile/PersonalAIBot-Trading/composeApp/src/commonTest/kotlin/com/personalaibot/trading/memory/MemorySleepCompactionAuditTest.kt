package com.personalaibot.trading.memory

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MemorySleepCompactionAuditTest {

    @Test
    fun fiveHundredTurnsAndTwoHundredFactsCompactIdempotentlyWithBoundedGrowth() {
        var working = (1..520).map { i ->
            WorkingMessageRow(
                id = i.toLong(),
                role = if (i % 2 == 0) "assistant" else "user",
                content = "Turn $i BTCUSDT SMC check",
                timestamp = 1_700_000_000_000L + i * 1_000L,
            )
        }
        val coreFacts = (1..50).map { i ->
            ArchivalFactRow(
                id = i.toLong(),
                content = "Core risk rule #$i never exceed 1% risk",
                sourceRole = "core",
                importance = 0.95,
                timestamp = 1_700_000_000_000L + i,
            )
        }
        val normalFacts = (51..175).map { i ->
            ArchivalFactRow(
                id = i.toLong(),
                content = "Market lesson #$i on XAUUSD 15m",
                sourceRole = "sleep-cycle",
                importance = 0.75,
                timestamp = 1_700_000_000_000L + i * 10L,
            )
        }
        val rawBackups = (176..220).map { i ->
            ArchivalFactRow(
                id = i.toLong(),
                content = "${MemoryCurationHelper.RAW_PREFIX} batch $i",
                sourceRole = "raw-backup",
                importance = 0.2,
                timestamp = 1_700_000_000_000L + i * 1_000L,
            )
        }
        var archival = coreFacts + normalFacts + rawBackups
        val validNodes = (1..40).map { "node_$it" }.toSet()
        var edges = buildList {
            // 130 valid edges (20 weak < 0.45, 110 strong >= 0.9)
            for (i in 1..130) {
                val src = "node_${((i - 1) % 39) + 1}"
                val tgt = "node_${((i) % 39) + 2}"
                add(GraphEdgeRecord(id = i.toLong(), sourceName = src, targetName = tgt, relation = "co_occurs", weight = if (i <= 20) 0.2 else 0.9))
            }
            // 4 orphan / self-loop / blank edges that must be purged
            add(GraphEdgeRecord(id = 131L, sourceName = "node_1", targetName = "node_1", relation = "self", weight = 1.0))
            add(GraphEdgeRecord(id = 132L, sourceName = "ghost_node", targetName = "node_2", relation = "orphan", weight = 1.0))
            add(GraphEdgeRecord(id = 133L, sourceName = "node_3", targetName = "", relation = "blank", weight = 1.0))
            add(GraphEdgeRecord(id = 134L, sourceName = "   ", targetName = "node_4", relation = "blank", weight = 1.0))
        }

        var cycles = 0
        var totalOrphans = 0
        var totalRawPruned = 0
        while (cycles < 30) {
            val plan = MemoryCurationHelper.buildCompactionPlan(working, archival, edges, validNodes)
            if (plan.isNoOp) break
            cycles++
            assertTrue(plan.consolidateMessageIds.size <= 40, "batchCap exceeded: ${plan.consolidateMessageIds.size}")
            totalOrphans += plan.orphanEdgeIds.size
            totalRawPruned += plan.pruneRawBackupIds.size
            val dropMsgs = plan.consolidateMessageIds.toSet()
            val dropEdges = (plan.orphanEdgeIds + plan.lowWeightEdgeIds).toSet()
            val dropRaw = plan.pruneRawBackupIds.toSet()
            working = working.filterNot { it.id in dropMsgs }
            edges = edges.filterNot { it.id in dropEdges }
            archival = archival.filterNot { it.id in dropRaw }
        }

        assertEquals(16, working.size)
        assertEquals(4, totalOrphans)
        assertEquals(25, totalRawPruned) // 45 raw backups -> capped at newest 20
        assertEquals(20, archival.count { it.content.startsWith(MemoryCurationHelper.RAW_PREFIX) })
        assertEquals(50, archival.count { it.sourceRole == "core" })
        assertTrue(edges.size <= 120)
        assertTrue(edges.none { it.id in 131L..134L })

        // Repeat pass MUST be a strict idempotent no-op
        val secondPass = MemoryCurationHelper.buildCompactionPlan(working, archival, edges, validNodes)
        assertTrue(secondPass.isNoOp)
    }

    @Test
    fun orphanDetectionAndRawBackupSelectionHandleEdgeCases() {
        val valid = setOf("BTCUSDT", "smc")
        val edges = listOf(
            GraphEdgeRecord(1L, "btcusdt", "SMC", "analyzed_with", 0.9),
            GraphEdgeRecord(2L, "btcusdt", "BTCUSDT", "self_loop", 0.9),
            GraphEdgeRecord(3L, "deleted", "smc", "dangling", 0.9),
        )
        assertEquals(listOf(2L, 3L), MemoryCurationHelper.selectOrphanAndSelfLoopEdgeIds(edges, valid))

        val backups = (1..25).map { i ->
            ArchivalFactRow(
                id = i.toLong(),
                content = "${MemoryCurationHelper.RAW_PREFIX} #$i",
                timestamp = 1_000L + i,
            )
        }
        val toPrune = MemoryCurationHelper.selectRawBackupsToPrune(backups, maxKeep = 20)
        assertEquals(listOf(5L, 4L, 3L, 2L, 1L), toPrune)
        assertFalse(toPrune.contains(25L))
    }

    @Test
    fun zeroWidthSelfLoopPrunedAndKeywordsStrippedCleanly() {
        val valid = setOf("B\u200BTCUSDT", "smc")
        val edges = listOf(
            GraphEdgeRecord(1L, "btcusdt", "b\u200Btc\u202Eusdt", "zw_self_loop", 0.9),
            GraphEdgeRecord(2L, "btcusdt", "smc", "valid", 0.9),
        )
        assertEquals(listOf(1L), MemoryCurationHelper.selectOrphanAndSelfLoopEdgeIds(edges, valid))

        val kws = MemoryConsolidationHelper.extractKeywords("ดูแนว\u200Bรับสำคัญ", "OANDA:X\u200BAUUSD")
        assertTrue(kws.contains("xauusd"))
        assertTrue(kws.contains("แนวรับ") || kws.any { it.contains("แนวรับ") })
    }
}
