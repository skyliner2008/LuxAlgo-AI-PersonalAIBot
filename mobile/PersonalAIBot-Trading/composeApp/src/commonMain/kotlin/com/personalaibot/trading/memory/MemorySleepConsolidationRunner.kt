package com.personalaibot.trading.memory

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.network.currentTimeMillis
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json

/**
 * Layer 5 Memory Consolidation ("Sleep Cycle") runner.
 * Extracted from [FiveLayerMemoryEngine] (Wave 94, Cycle 533) — strict acyclic DAG, zero caller changes.
 */
internal object MemorySleepConsolidationRunner {

    suspend fun performSleepCycle(
        sleepMutex: Mutex,
        json: Json,
        rawTranscriptPrefix: String,
        keepRecent: Int,
        archiveFact: suspend (content: String, sourceRole: String, importance: Float) -> Long,
        llmConsolidator: suspend (prompt: String) -> String?,
    ): Pair<Boolean, String> = sleepMutex.withLock {
        val total = PlatformMemoryDb.countWorkingMessages()
        val excess = total - keepRecent
        if (excess < 2) {
            return@withLock false to "Working Memory has $total messages (need > ${keepRecent + 1} to consolidate)"
        }
        val oldMessages = PlatformMemoryDb.getOldestWorkingMessages(excess.coerceAtMost(40))
        val transcript = oldMessages.joinToString("\n") { "${it.role}: ${it.content.take(400)}" }
        AppLog.i(LogTags.MEMORY, "Layer 5 Sleep Cycle START | consolidating ${oldMessages.size} of $total working messages")

        val prompt = buildConsolidationPrompt(transcript)
        val parsed: FiveLayerMemoryEngine.SleepConsolidationPayload? = try {
            val raw = llmConsolidator(prompt)
            raw?.let { txt -> parseConsolidationPayload(json, txt) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AppLog.w(LogTags.MEMORY, "Sleep Cycle LLM JSON parse fallback to on-device summary: ${e.message}")
            null
        }

        val payload = parsed ?: MemoryConsolidationHelper.buildOnDeviceDeterministicConsolidation(oldMessages)
        val now = currentTimeMillis()

        // 1. Archive summary + alias-deduplicated extracted facts with 768d embeddings
        val existingContents = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 120).map { it.content }
        val summaryLine = "Sleep Summary: ${payload.summary.trim()}"
        var archivedCount = 0
        if (payload.summary.isNotBlank() && !MemoryRecallHelper.hasAliasEquivalentFact(summaryLine, existingContents, rawTranscriptPrefix)) {
            archiveFact(summaryLine, "sleep-cycle", 0.95f)
            archivedCount++
        }
        val uniqueFacts = MemoryRecallHelper.filterUniqueSleepFacts(
            candidates = payload.newArchivalFacts,
            existingContents = existingContents + summaryLine,
            maxCount = 8,
            rawTranscriptPrefix = rawTranscriptPrefix,
        )
        uniqueFacts.forEach { f ->
            archiveFact(f.content, "sleep-cycle", f.importance.coerceIn(0.3f, 1.0f))
            archivedCount++
        }

        // 2. Commit GraphRAG nodes & edges
        payload.nodesToCreateOrUpdate.take(12).forEach { n ->
            PlatformMemoryDb.upsertKnowledgeNode(n.name, n.type, n.weight_delta.toDouble(), now)
        }
        payload.edgesToCreateOrUpdate.take(12).forEach { e ->
            val sId = PlatformMemoryDb.upsertKnowledgeNode(e.source, "concept", 0.2, now)
            val tId = PlatformMemoryDb.upsertKnowledgeNode(e.target, "concept", 0.2, now)
            PlatformMemoryDb.upsertKnowledgeEdge(sId, tId, e.relation, e.weight_delta.toDouble(), now)
        }

        // 2b. Clean orphan/self-loop GraphRAG edges + prune excess low-weight edges
        val orphansRemoved = PlatformMemoryDb.cleanupOrphanGraphEdges()
        val prunedEdgeIds = MemoryCurationHelper.selectLowWeightEdgesToPrune(PlatformMemoryDb.listGraphEdges(250))
        prunedEdgeIds.forEach { id -> PlatformMemoryDb.deleteGraphEdge(id) }
        if (orphansRemoved > 0 || prunedEdgeIds.isNotEmpty()) {
            AppLog.i(LogTags.MEMORY, "Layer 4 Cleaned $orphansRemoved orphan edges & pruned ${prunedEdgeIds.size} low-weight edges")
        }

        // 3. Preserve raw pre-sleep transcript backup (bounded to latest MAX_RAW_BACKUPS_RETAINED)
        PlatformMemoryDb.insertArchivalFact(
            content = "$rawTranscriptPrefix ${transcript.take(18_000)}",
            embeddingJson = null,
            embeddingModel = null,
            sourceRole = "raw-backup",
            importance = 0.2,
            timestamp = now,
        )
        val rawPruned = PlatformMemoryDb.pruneOldRawBackups(
            rawTranscriptPrefix,
            MemoryCurationHelper.MAX_RAW_BACKUPS_RETAINED,
        )
        val vacuumed = PlatformMemoryDb.compactDatabaseIfNeeded(orphansRemoved + prunedEdgeIds.size + rawPruned)
        if (rawPruned > 0 || vacuumed) {
            AppLog.i(LogTags.MEMORY, "Layer 5 Retention pruned $rawPruned old raw backups (vacuumed=$vacuumed)")
        }

        // 4. Trim consolidated messages from Working Memory
        PlatformMemoryDb.deleteWorkingMessagesByIds(oldMessages.map { it.id })

        val prevCycles = PlatformMemoryDb.getMeta("total_sleep_cycles")?.toIntOrNull() ?: 0
        PlatformMemoryDb.putMeta("last_sleep_cycle_at", now.toString())
        PlatformMemoryDb.putMeta("total_sleep_cycles", (prevCycles + 1).toString())

        val msg = "Consolidated ${oldMessages.size} msgs → $archivedCount facts, ${payload.nodesToCreateOrUpdate.size} nodes"
        AppLog.i(LogTags.MEMORY, "Layer 5 Sleep Cycle COMPLETE | $msg")
        true to msg
    }

    private fun buildConsolidationPrompt(transcript: String): String = """
        You are PersonalAIBot-Trading's Sleep Cycle Memory Consolidation Engine.
        Extract durable trading insights, preferences, symbol lessons, and concept relations from this conversation block.
        Return ONLY valid JSON matching this schema:
        {
          "summary": "Concise 1-2 sentence summary of key trading discussions & conclusions",
          "newArchivalFacts": [{"content": "Durable trading fact or lesson", "importance": 0.85}],
          "nodesToCreateOrUpdate": [{"name": "xauusd", "type": "asset", "weight_delta": 1.0}],
          "edgesToCreateOrUpdate": [{"source": "xauusd", "target": "smc", "relation": "analyzed_with", "weight_delta": 0.8}]
        }

        Transcript:
        $transcript
    """.trimIndent()

    private fun parseConsolidationPayload(
        json: Json,
        txt: String,
    ): FiveLayerMemoryEngine.SleepConsolidationPayload? {
        val cleaned = txt.substringAfter("```json").substringAfter("```").substringBeforeLast("```").trim()
        val jsonBlock = if (cleaned.startsWith("{")) {
            cleaned
        } else {
            val s = txt.indexOf('{')
            val e = txt.lastIndexOf('}')
            if (s >= 0 && e > s) txt.substring(s, e + 1) else return null
        }
        return json.decodeFromString<FiveLayerMemoryEngine.SleepConsolidationPayload>(jsonBlock)
    }
}
