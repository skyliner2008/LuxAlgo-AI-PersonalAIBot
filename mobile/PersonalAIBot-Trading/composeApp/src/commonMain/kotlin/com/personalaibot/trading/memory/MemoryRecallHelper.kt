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
        listOf("XAUUSD", "GOLD", "OANDA:XAUUSD", "XAU/USD", "ทอง", "ทองคำ"),
        listOf("XAGUSD", "SILVER", "OANDA:XAGUSD", "XAG/USD", "แร่เงิน"),
        listOf("BTCUSDT", "BTC-USD", "BTCUSD", "BTC/USD", "BINANCE:BTCUSDT", "BTC", "บิตคอยน์"),
        listOf("ETHUSDT", "ETH-USD", "ETHUSD", "ETH/USD", "BINANCE:ETHUSDT", "ETH", "อีเธอเรียม"),
        listOf("SOLUSDT", "SOL-USD", "SOLUSD", "SOL/USD", "BINANCE:SOLUSDT", "SOL"),
        listOf("EURUSD", "FX:EURUSD", "EUR/USD", "OANDA:EURUSD"),
        listOf("GBPUSD", "FX:GBPUSD", "GBP/USD", "OANDA:GBPUSD"),
        listOf("USDJPY", "FX:USDJPY", "USD/JPY", "OANDA:USDJPY"),
    )

    private val ZERO_WIDTH_BIDI_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
    private val SEP_RE = Regex("[/\\-_\\s]+")
    private val TOKEN_SPLIT_RE = Regex("[\\s,.;:!?/|()\\[\\]{}\"']+")
    private val WS_RE = Regex("\\s+")
    private val CANONICAL_ALIAS_REPLACEMENTS: List<Pair<Regex, String>> = buildList {
        for (group in SYMBOL_ALIAS_GROUPS) {
            val canonical = group.first().lowercase()
            for (alias in group) {
                val a = alias.lowercase()
                if (a != canonical) {
                    add(Regex("(?<![a-z0-9])${Regex.escape(a)}(?![a-z0-9])") to canonical)
                }
            }
        }
    }

    /**
     * Expand a symbol or keyword into ordered, deduplicated, case-insensitive GraphRAG lookup candidates.
     */
    fun expandSymbolAliases(raw: String): List<String> {
        val clean = ZERO_WIDTH_BIDI_RE.replace(raw, "").trim()
        if (clean.isEmpty()) return emptyList()
        val upper = clean.uppercase()
        val stripped = SEP_RE.replace(upper.substringAfter(':'), "")
        val out = linkedSetOf<String>()
        out.add(upper)
        if (stripped.isNotEmpty()) out.add(stripped)
        if (':' in upper) {
            val bare = upper.substringAfter(':')
            if (bare.isNotEmpty()) out.add(bare)
        }
        for (group in SYMBOL_ALIAS_GROUPS) {
            val normalizedGroup = group.map { SEP_RE.replace(it.uppercase().substringAfter(':'), "") }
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
        if (limit <= 0) return emptyList()
        val expandedLimit = minOf(limit.toLong() * 2L, Int.MAX_VALUE.toLong()).toInt()
        val merged = MemoryCurationHelper.mergeSemanticAndKeyword(semanticHits, keywordHits, expandedLimit)
        val aliases = expandSymbolAliases(activeSymbol).filter { it.length >= 3 }.map { it.uppercase() }
        if (aliases.isEmpty()) return merged.take(limit)
        return merged
            .map { hit ->
                val contentUpper = ZERO_WIDTH_BIDI_RE.replace(hit.content, "").uppercase()
                val matched = aliases.any { alias -> contentUpper.contains(alias) }
                if (matched) hit.copy(score = (hit.score * 1.15f).coerceAtMost(1.5f)) else hit
            }
            .sortedByDescending { it.score }
            .take(limit)
    }

    /**
     * Alias-aware Layer 3 keyword recall so queries like `GOLD` match `OANDA:XAUUSD`
     * and `EURUSD` matches `FX:EURUSD` even when Layer 3 embeddings are unavailable.
     */
    fun rankAliasAwareKeywordMatches(
        facts: List<ArchivalFactRow>,
        query: String,
        limit: Int = 12,
        nowMs: Long = 0L,
    ): List<MemorySearchHit> {
        if (limit <= 0 || facts.isEmpty()) return emptyList()
        val cleanQuery = ZERO_WIDTH_BIDI_RE.replace(query, "").trim()
        val direct = MemoryCurationHelper.rankKeywordMatches(facts, cleanQuery, limit, nowMs = nowMs)
        val tokens = cleanQuery.split(TOKEN_SPLIT_RE).filter { it.length >= 2 }
        val extraAliases = tokens
            .flatMap { expandSymbolAliases(it) }
            .map { it.lowercase() }
            .filter { it.length >= 3 && !cleanQuery.lowercase().contains(it) }
            .distinct()
        if (extraAliases.isEmpty()) return direct
        val seenIds = direct.mapTo(hashSetOf()) { it.id }
        val aliasHits = extraAliases.flatMap { alias ->
            MemoryCurationHelper.rankKeywordMatches(facts, alias, limit, nowMs = nowMs)
                .filterNot { it.id in seenIds }
                .map { it.copy(score = (it.score * 0.92f).coerceIn(0f, 1f)) }
        }
        return MemoryCurationHelper.mergeSemanticAndKeyword(direct, aliasHits, limit)
    }

    /**
     * Fallback ranking when neither embeddings nor keyword hits are available:
     * applies recency weighting and boosts facts matching `activeSymbol` or its aliases.
     */
    fun boostRowsForActiveSymbol(
        rows: List<ArchivalFactRow>,
        activeSymbol: String,
        nowMs: Long,
        limit: Int,
        rawTranscriptPrefix: String = MemoryCurationHelper.RAW_PREFIX,
    ): List<Pair<String, Float>> {
        if (limit <= 0 || rows.isEmpty()) return emptyList()
        val aliases = expandSymbolAliases(activeSymbol).filter { it.length >= 3 }.map { it.uppercase() }
        return rows
            .filterNot { it.content.startsWith(rawTranscriptPrefix) }
            .map { row ->
                val base = MemoryCurationHelper.applyRecencyWeighting(
                    baseScore = row.importance.toFloat(),
                    timestampMs = row.timestamp,
                    nowMs = nowMs,
                    sourceRole = row.sourceRole,
                )
                val upper = ZERO_WIDTH_BIDI_RE.replace(row.content, "").uppercase()
                val boosted = if (aliases.isNotEmpty() && aliases.any { upper.contains(it) }) {
                    (base * 1.15f).coerceAtMost(1.5f)
                } else {
                    base
                }
                row.content to boosted
            }
            .sortedByDescending { it.second }
            .take(limit)
    }

    /**
     * Normalizes known symbol aliases (e.g. `OANDA:XAUUSD` / `GOLD` -> `xauusd`,
     * `FX:EURUSD` -> `eurusd`) for alias-aware duplicate detection in sleep consolidation.
     */
    fun canonicalizeSymbolFactForDedupe(text: String): String {
        var norm = MemoryCurationHelper.normalizeFactText(text)
        for ((regex, canonical) in CANONICAL_ALIAS_REPLACEMENTS) {
            norm = regex.replace(norm, canonical)
        }
        return norm.replace(WS_RE, " ").trim()
    }

    fun hasAliasEquivalentFact(
        candidate: String,
        existingContents: List<String>,
        rawTranscriptPrefix: String = MemoryCurationHelper.RAW_PREFIX,
    ): Boolean {
        val candCanon = canonicalizeSymbolFactForDedupe(candidate)
        if (candCanon.isEmpty()) return true
        return existingContents.any { existing ->
            if (existing.startsWith(rawTranscriptPrefix)) return@any false
            MemoryCurationHelper.isDuplicateFact(candCanon, canonicalizeSymbolFactForDedupe(existing))
        }
    }

    fun filterUniqueSleepFacts(
        candidates: List<FiveLayerMemoryEngine.SleepFact>,
        existingContents: List<String>,
        maxCount: Int = 8,
        rawTranscriptPrefix: String = MemoryCurationHelper.RAW_PREFIX,
    ): List<FiveLayerMemoryEngine.SleepFact> {
        val acceptedContents = existingContents.toMutableList()
        val kept = mutableListOf<FiveLayerMemoryEngine.SleepFact>()
        for (fact in candidates) {
            if (kept.size >= maxCount) break
            val clean = ZERO_WIDTH_BIDI_RE.replace(fact.content, "").trim()
            if (clean.isEmpty()) continue
            if (hasAliasEquivalentFact(clean, acceptedContents, rawTranscriptPrefix)) continue
            acceptedContents += clean
            kept += fact.copy(content = clean)
        }
        return kept
    }

    suspend fun searchArchivalSemantic(
        query: String,
        limit: Int,
        json: Json,
        rawTranscriptPrefix: String,
        embedder: TradingEmbeddingProvider?,
        activeSymbol: String = "",
    ): List<Pair<String, Float>> {
        if (limit <= 0) return emptyList()
        val now = currentTimeMillis()
        val clean = query.trim()
        val allFacts = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 120)
        val keywordHits = if (clean.isNotEmpty()) {
            rankAliasAwareKeywordMatches(allFacts, clean, limit, nowMs = now)
        } else {
            emptyList()
        }
        val fallbackHybrid = {
            if (keywordHits.isNotEmpty()) {
                val boosted = mergeHybridWithSymbolBoost(emptyList(), keywordHits, activeSymbol, limit)
                boosted.map { it.content to it.score }
            } else {
                val topRows = PlatformMemoryDb.getTopArchivalFacts(limit.coerceAtLeast(1) * 3)
                boostRowsForActiveSymbol(topRows, activeSymbol, now, limit, rawTranscriptPrefix)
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
        if (limit <= 0) return emptyList()
        val now = currentTimeMillis()
        val clean = query.trim()
        val allFacts = PlatformMemoryDb.listArchivalFacts(rawTranscriptPrefix, 100)
        if (clean.isEmpty()) {
            return MemoryCurationHelper.rankKeywordMatches(allFacts, "", limit, nowMs = now)
        }
        val keywordHits = rankAliasAwareKeywordMatches(allFacts, clean, limit, nowMs = now)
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

    /**
     * Deduplicates GraphRAG edges by `(relation, otherNode)` keeping highest finite weight
     * with deterministic alphabetical tie-breaking so repeated consolidation never duplicates context.
     */
    fun dedupeAndFormatGraphEdges(
        nodeName: String,
        edges: List<GraphEdgeView>,
        maxEdges: Int = 3,
    ): String {
        if (maxEdges <= 0 || edges.isEmpty()) return ""
        val cleanNode = ZERO_WIDTH_BIDI_RE.replace(nodeName, "").trim()
        val bestByKey = linkedMapOf<String, Triple<String, String, Double>>()
        for (e in edges) {
            val rel = ZERO_WIDTH_BIDI_RE.replace(e.relation, "").trim()
            val src = ZERO_WIDTH_BIDI_RE.replace(e.sourceName, "").trim()
            val tgt = ZERO_WIDTH_BIDI_RE.replace(e.targetName, "").trim()
            val other = if (src.equals(cleanNode, ignoreCase = true)) tgt else src
            if (rel.isEmpty() || other.isEmpty() || other.equals(cleanNode, ignoreCase = true) || !e.weight.isFinite()) continue
            val key = "${rel.lowercase()}|${other.lowercase()}"
            val prev = bestByKey[key]
            if (prev == null || e.weight > prev.third) {
                bestByKey[key] = Triple(rel, other, e.weight)
            }
        }
        return bestByKey.values
            .sortedWith(compareByDescending<Triple<String, String, Double>> { it.third }.thenBy { it.second.lowercase() })
            .take(maxEdges)
            .joinToString("; ") { (rel, other, weight) ->
                "$rel → $other (${formatPrice(weight, 1)})"
            }
    }

    suspend fun getGraphContext(query: String, activeSymbol: String, maxNodes: Int): String {
        if (maxNodes <= 0) return ""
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
                val edges = PlatformMemoryDb.getEdgesForNode(node.id, 6)
                val relText = dedupeAndFormatGraphEdges(node.name, edges, maxEdges = 3)
                if (relText.isEmpty()) continue
                appendLine("- ${node.name} [${node.nodeType}]: $relText")
                shown++
            }
        }.trimEnd()
    }

    data class PromptBudgetResult(
        val text: String,
        val coreIncluded: Int,
        val archivalIncluded: Int,
        val truncatedCount: Int,
        val droppedForBudget: Int,
    )

    /**
     * Packs Layer 1 Core Identity lines first, then Layer 3 archival lines under a strict
     * character budget while stripping prompt-injection payloads (parity with Web `formatMemoryPromptBudget`).
     */
    fun buildMemoryPromptBudget(
        coreLines: List<String>,
        archivalLines: List<String>,
        maxChars: Int,
    ): PromptBudgetResult {
        if (maxChars <= 0) {
            return PromptBudgetResult(text = "", coreIncluded = 0, archivalIncluded = 0, truncatedCount = 0, droppedForBudget = 0)
        }
        val out = mutableListOf<String>()
        var coreIncluded = 0
        var archivalIncluded = 0
        var truncatedCount = 0
        var droppedForBudget = 0
        var used = 0

        fun pack(raw: String, isCore: Boolean) {
            val clean = MemoryCurationHelper.sanitizeMemoryFactContent(raw, maxChars) ?: return
            val prefix = if (isCore) "- [core] " else "- [mem] "
            val line = "$prefix$clean"
            val sep = if (out.isNotEmpty()) 1 else 0
            if (used + sep + line.length <= maxChars) {
                out.add(line)
                if (isCore) coreIncluded += 1 else archivalIncluded += 1
                used += sep + line.length
            } else if (isCore && maxChars - used - sep > prefix.length + 12) {
                val avail = maxChars - used - sep - prefix.length - 3
                var cut = clean.take(avail)
                if (cut.isNotEmpty() && cut.last().isHighSurrogate()) cut = cut.dropLast(1)
                out.add("$prefix${cut.trim()}...")
                coreIncluded += 1
                truncatedCount += 1
                used = maxChars
            } else {
                droppedForBudget += 1
            }
        }

        coreLines.forEach { pack(it, isCore = true) }
        archivalLines.forEach { pack(it, isCore = false) }
        return PromptBudgetResult(
            text = out.joinToString("\n"),
            coreIncluded = coreIncluded,
            archivalIncluded = archivalIncluded,
            truncatedCount = truncatedCount,
            droppedForBudget = droppedForBudget,
        )
    }
}
