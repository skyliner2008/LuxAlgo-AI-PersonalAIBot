package com.personalaibot.trading.memory

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice
import kotlinx.serialization.json.Json

/**
 * Layer 3 Archival Hybrid Semantic+Keyword Search & Layer 4 Alias-Aware GraphRAG retrieval helpers.
 * Upgraded in Wave 100 Cycle 565 (Pillar 2): hybrid recall + active-symbol boosting + symbol alias
 * resolution (`OANDA:XAUUSD` ↔ `XAUUSD` ↔ `GOLD`, `BTC-USD` ↔ `BTCUSDT`, `FX:EURUSD` ↔ `EURUSD`).
 */
internal object MemoryRecallHelper {

    private val SYMBOL_ALIAS_GROUPS: List<List<String>> = listOf(
        listOf("XAUUSD", "GOLD", "OANDA:XAUUSD", "XAU/USD"),
        listOf("XAGUSD", "SILVER", "OANDA:XAGUSD", "XAG/USD"),
        listOf("BTCUSDT", "BTC-USD", "BTCUSD", "BTC/USD", "BINANCE:BTCUSDT", "BTC"),
        listOf("ETHUSDT", "ETH-USD", "ETHUSD", "ETH/USD", "BINANCE:ETHUSDT", "ETH"),
        listOf("SOLUSDT", "SOL-USD", "SOLUSD", "SOL/USD", "BINANCE:SOLUSDT", "SOL"),
        listOf("EURUSD", "FX:EURUSD", "EUR/USD", "OANDA:EURUSD"),
        listOf("GBPUSD", "FX:GBPUSD", "GBP/USD", "OANDA:GBPUSD"),
        listOf("USDJPY", "FX:USDJPY", "USD/JPY", "OANDA:USDJPY"),
    )

    /**
     * Expand a symbol or keyword into ordered, deduplicated, case-insensitive GraphRAG lookup candidates.
     */
    fun expandSymbolAliases(raw: String): List<String> {
        val clean = raw.trim()
        if (clean.isEmpty()) return emptyList()
        val upper = clean.uppercase()
        val stripped = upper.substringAfter(':').replace("-", "").replace("/", "")
        val out = linkedSetOf<String>()
        out.add(upper)
        if (stripped.isNotEmpty()) out.add(stripped)
        if (':' in upper) {
            val bare = upper.substringAfter(':')
            if (bare.isNotEmpty()) out.add(bare)
        }
        for (group in SYMBOL_ALIAS_GROUPS) {
            val normalizedGroup = group.map { it.uppercase().substringAfter(':').replace("-", "").replace("/", "") }
            if (upper in group || stripped in normalizedGroup) {
                group.forEach { out.add(it) }
            }
        }
        return out.toList()
    }

    /**
     * Pure hybrid merge that boosts hits matching the active symbol or any of its aliases.
     */
    fun mergeHybridWithSymbolBoost(
        semanticHits: List<MemorySearchHit>,
        keywordHits: List<MemorySearchHit>,
        activeSymbol: String,
        limit: Int,
    ): List<MemorySearchHit> {
        val merged = MemoryCurationHelper.mergeSemanticAndKeyword(semanticHits, keywordHits, (limit * 2).coerceAtLeast(limit))
        val aliases = expandSymbolAliases(activeSymbol).filter { it.length >= 3 }.map { it.uppercase() }
        if (aliases.isEmpty()) return merged.take(limit)
        return merged
            .map { hit ->
                val contentUpper = hit.content.uppercase()
                val matched = aliases.any { alias -> contentUpper.contains(alias) }
                if (matched) hit.copy(score = (hit.score * 1.15f).coerceAtMost(1.5f)) else hit
            }
            .sortedByDescending { it.score }
            .take(limit)
    }

    suspend fun searchArchivalSemantic(
        query: String,
        limit: Int,
        json: Json,
        rawTranscriptPrefix: String,
        embedder: TradingEmbeddingProvider?,
        activeSymbol: String = "",
    ): List<Pair<String, Float>> {
        val now = currentTimeMillis()
        val clean = query.trim()
        val allFacts = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 120)
        val keywordHits = if (clean.isNotEmpty()) {
            MemoryCurationHelper.rankKeywordMatches(allFacts, clean, limit, nowMs = now)
        } else {
            emptyList()
        }
        val fallbackHybrid = {
            if (keywordHits.isNotEmpty()) {
                val boosted = mergeHybridWithSymbolBoost(emptyList(), keywordHits, activeSymbol, limit)
                boosted.map { it.content to it.score }
            } else {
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
        }
        if (embedder == null || !embedder.isAvailable()) return fallbackHybrid()
        val qVec = embedder.embed(clean.ifEmpty { query }, "RETRIEVAL_QUERY")
        if (qVec.isEmpty()) return fallbackHybrid()
        val space = embedder.vectorSpace
        val rows = PlatformMemoryDb.getArchivalInVectorSpace(space)
        if (rows.isEmpty()) return fallbackHybrid()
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
        val dedupedSemantic = MemoryCurationHelper.deduplicateHits(scored, limit)
        val hybrid = mergeHybridWithSymbolBoost(dedupedSemantic, keywordHits, activeSymbol, limit)
        hybrid.forEach { hit -> PlatformMemoryDb.incrementArchivalAccess(hit.id) }
        AppLog.d(
            LogTags.MEMORY,
            "Layer 3 Hybrid Recall | space=$space candidates=${rows.size} sem=${dedupedSemantic.size} kw=${keywordHits.size} out=${hybrid.size}",
        )
        return hybrid.map { it.content to it.score }
    }

    suspend fun searchMemoryInteractive(
        query: String,
        limit: Int,
        json: Json,
        rawTranscriptPrefix: String,
        embedder: TradingEmbeddingProvider?,
        activeSymbol: String = "",
    ): List<MemorySearchHit> {
        val now = currentTimeMillis()
        val clean = query.trim()
        val allFacts = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 100)
        if (clean.isEmpty()) {
            return MemoryCurationHelper.rankKeywordMatches(allFacts, "", limit, nowMs = now)
        }
        val keywordHits = MemoryCurationHelper.rankKeywordMatches(allFacts, clean, limit, nowMs = now)
        if (embedder == null || !embedder.isAvailable()) {
            return mergeHybridWithSymbolBoost(emptyList(), keywordHits, activeSymbol, limit)
        }
        val qVec = embedder.embed(clean, "RETRIEVAL_QUERY")
        if (qVec.isEmpty()) return mergeHybridWithSymbolBoost(emptyList(), keywordHits, activeSymbol, limit)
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
        return mergeHybridWithSymbolBoost(semanticHits, keywordHits, activeSymbol, limit)
    }

    suspend fun getGraphContext(query: String, activeSymbol: String, maxNodes: Int): String {
        val keywords = MemoryConsolidationHelper.extractKeywords(query, activeSymbol)
        if (keywords.isEmpty()) return ""
        val seenNodeIds = mutableSetOf<Long>()
        return buildString {
            var shown = 0
            for (kw in keywords) {
                if (shown >= maxNodes) break
                val candidates = expandSymbolAliases(kw)
                val node = candidates.firstNotNullOfOrNull { cand ->
                    PlatformMemoryDb.getNodeByName(cand) ?: PlatformMemoryDb.getNodeByName(cand.lowercase())
                }
                if (node == null || !seenNodeIds.add(node.id)) continue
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
