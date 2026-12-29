package com.personalaibot.trading.memory

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice
import kotlinx.serialization.json.Json

/**
 * Layer 3 Archival Semantic Search & Layer 4 GraphRAG retrieval helpers.
 * Extracted from [FiveLayerMemoryEngine] (Wave 94, Cycle 533) — strict acyclic DAG, zero caller changes.
 */
internal object MemoryRecallHelper {

    suspend fun searchArchivalSemantic(
        query: String,
        limit: Int,
        json: Json,
        rawTranscriptPrefix: String,
        embedder: TradingEmbeddingProvider?,
    ): List<Pair<String, Float>> {
        val now = currentTimeMillis()
        val fallbackTop = {
            PlatformMemoryDb.getTopArchivalFacts(limit.coerceAtLeast(1) * 3)
                .filterNot { it.content.startsWith(rawTranscriptPrefix) }
                .map { row ->
                    row.content to MemoryCurationHelper.applyRecencyWeighting(
                        baseScore = row.importance.toFloat(),
                        timestampMs = row.timestamp,
                        nowMs = now,
                        sourceRole = row.sourceRole,
                    )
                }
                .sortedByDescending { it.second }
                .take(limit)
        }
        if (embedder == null || !embedder.isAvailable()) return fallbackTop()
        val qVec = embedder.embed(query, "RETRIEVAL_QUERY")
        if (qVec.isEmpty()) return fallbackTop()
        val space = embedder.vectorSpace
        val rows = PlatformMemoryDb.getArchivalInVectorSpace(space)
        if (rows.isEmpty()) return fallbackTop()
        val scored = rows.mapNotNull { row ->
            if (row.content.startsWith(rawTranscriptPrefix)) return@mapNotNull null
            val vec = row.embeddingJson?.let { runCatching { json.decodeFromString<List<Float>>(it) }.getOrNull() }
                ?: return@mapNotNull null
            val sim = cosineSimilarity(qVec, vec)
            if (sim >= embedder.relevanceFloor) {
                val recencyScore = MemoryCurationHelper.applyRecencyWeighting(
                    baseScore = sim,
                    timestampMs = row.timestamp,
                    nowMs = now,
                    sourceRole = row.sourceRole,
                )
                MemorySearchHit(row.id, row.content, recencyScore, row.sourceRole, row.embeddingModel, true)
            } else null
        }
        val deduped = MemoryCurationHelper.deduplicateHits(scored, limit)
        deduped.forEach { hit -> PlatformMemoryDb.incrementArchivalAccess(hit.id) }
        AppLog.d(LogTags.MEMORY, "Layer 3 Semantic Recall | space=$space candidates=${rows.size} hits=${deduped.size}")
        return deduped.map { it.content to it.score }
    }

    suspend fun searchMemoryInteractive(
        query: String,
        limit: Int,
        json: Json,
        rawTranscriptPrefix: String,
        embedder: TradingEmbeddingProvider?,
    ): List<MemorySearchHit> {
        val now = currentTimeMillis()
        val clean = query.trim()
        val allFacts = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 100)
        if (clean.isEmpty()) {
            return MemoryCurationHelper.rankKeywordMatches(allFacts, "", limit, nowMs = now)
        }
        val keywordHits = MemoryCurationHelper.rankKeywordMatches(allFacts, clean, limit, nowMs = now)
        if (embedder == null || !embedder.isAvailable()) return keywordHits
        val qVec = embedder.embed(clean, "RETRIEVAL_QUERY")
        if (qVec.isEmpty()) return keywordHits
        val space = embedder.vectorSpace
        val semanticHits = PlatformMemoryDb.getArchivalInVectorSpace(space)
            .filterNot { it.content.startsWith(rawTranscriptPrefix) }
            .mapNotNull { row ->
                val vec = row.embeddingJson?.let { runCatching { json.decodeFromString<List<Float>>(it) }.getOrNull() }
                    ?: return@mapNotNull null
                val sim = cosineSimilarity(qVec, vec)
                if (sim >= embedder.relevanceFloor) {
                    val recencyScore = MemoryCurationHelper.applyRecencyWeighting(
                        baseScore = sim,
                        timestampMs = row.timestamp,
                        nowMs = now,
                        sourceRole = row.sourceRole,
                    )
                    MemorySearchHit(
                        id = row.id,
                        content = row.content,
                        score = recencyScore,
                        sourceRole = row.sourceRole,
                        vectorSpace = row.embeddingModel,
                        semantic = true,
                    )
                } else null
            }
            .sortedByDescending { it.score }
            .take(limit)
        return MemoryCurationHelper.mergeSemanticAndKeyword(semanticHits, keywordHits, limit)
    }

    suspend fun getGraphContext(query: String, activeSymbol: String, maxNodes: Int): String {
        val keywords = MemoryConsolidationHelper.extractKeywords(query, activeSymbol)
        if (keywords.isEmpty()) return ""
        return buildString {
            var shown = 0
            for (kw in keywords) {
                if (shown >= maxNodes) break
                val node = PlatformMemoryDb.getNodeByName(kw) ?: continue
                val edges = PlatformMemoryDb.getEdgesForNode(node.id, 3)
                if (edges.isEmpty()) continue
                val relText = edges.joinToString("; ") { e ->
                    val other = if (e.sourceName == node.name) e.targetName else e.sourceName
                    "${e.relation} → $other (${formatPrice(e.weight, 1)})"
                }
                appendLine("- ${node.name} [${node.nodeType}]: $relText")
                shown++
            }
        }.trimEnd()
    }
}
