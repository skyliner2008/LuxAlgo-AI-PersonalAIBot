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
    private val HIDDEN_CHARS_RE =
        Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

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
        val cleanSummary = payload.summary.replace(HIDDEN_CHARS_RE, "").trim()
        val summaryLine = "Sleep Summary: $cleanSummary"
        var archivedCount = 0
        if (cleanSummary.isNotBlank() && !MemoryRecallHelper.hasAliasEquivalentFact(summaryLine, existingContents, rawTranscriptPrefix)) {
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
            val safeImp = if (f.importance.isFinite()) f.importance.coerceIn(0.3f, 1.0f) else 0.5f
            archiveFact(f.content, "sleep-cycle", safeImp)
            archivedCount++
        }

        // 2. Commit GraphRAG nodes & edges
        payload.nodesToCreateOrUpdate.take(12).forEach { n ->
            val cleanName = n.name.replace(HIDDEN_CHARS_RE, "").trim()
            val cleanType = n.type.replace(HIDDEN_CHARS_RE, "").trim().ifBlank { "concept" }
            if (cleanName.isNotEmpty()) {
                val safeDelta = if (n.weight_delta.isFinite()) n.weight_delta.toDouble() else 0.0
                PlatformMemoryDb.upsertKnowledgeNode(cleanName, cleanType, safeDelta, now)
            }
        }
        payload.edgesToCreateOrUpdate.take(12).forEach { e ->
            val cleanSource = e.source.replace(HIDDEN_CHARS_RE, "").trim()
            val cleanTarget = e.target.replace(HIDDEN_CHARS_RE, "").trim()
            val cleanRelation = e.relation.replace(HIDDEN_CHARS_RE, "").trim()
            if (cleanSource.isNotEmpty() && cleanTarget.isNotEmpty() && cleanRelation.isNotEmpty()) {
                val safeDelta = if (e.weight_delta.isFinite()) e.weight_delta.toDouble() else 0.0
                val sId = PlatformMemoryDb.upsertKnowledgeNode(cleanSource, "concept", 0.2, now)
                val tId = PlatformMemoryDb.upsertKnowledgeNode(cleanTarget, "concept", 0.2, now)
                PlatformMemoryDb.upsertKnowledgeEdge(sId, tId, cleanRelation, safeDelta, now)
            }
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
        val cleaned = when {
            txt.contains("```json") -> txt.substringAfter("```json").substringBefore("```").trim()
            txt.contains("```") -> txt.substringAfter("```").substringBefore("```").trim()
            else -> txt.trim()
        }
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
