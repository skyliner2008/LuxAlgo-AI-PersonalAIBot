package com.personalaibot.trading.memory

import kotlin.math.pow

/**
 * Pure KMP keyword ranking & hybrid semantic/keyword merge helper for Layer 3 Archival Memory curation.
 */
object MemoryCurationHelper {
    const val RAW_PREFIX = "Raw Transcript (pre-sleep):"
    const val MARKET_VIEW_HALF_LIFE_DAYS = 7.0
    const val MAX_RAW_BACKUPS_RETAINED = 20
    private const val MS_PER_DAY = 86_400_000.0

    data class SleepCompactionPlan(
        val consolidateMessageIds: List<Long>,
        val orphanEdgeIds: List<Long>,
        val lowWeightEdgeIds: List<Long>,
        val pruneRawBackupIds: List<Long>,
    ) {
        val isNoOp: Boolean
            get() = consolidateMessageIds.isEmpty() &&
                orphanEdgeIds.isEmpty() &&
                lowWeightEdgeIds.isEmpty() &&
                pruneRawBackupIds.isEmpty()
    }

    data class BiasSignature(
        val symbol: String,
        val timeframe: String,
        val key: String,
        val bias: String,
    )

    private val CORE_EXEMPT_ROLES = setOf("core", "identity", "core-identity", "playbook", "rule")
    private val KNOWN_SYMBOL_REGEX = Regex(
        "\\b(?:[A-Za-z]{2,8}:)?(BTCUSDT|ETHUSDT|SOLUSDT|BTCUSD|ETHUSD|SOLUSD|BNBUSDT|XRPUSDT|ADAUSDT|DOGEUSDT|AVAXUSDT|LINKUSDT|XAUUSD|XAGUSD|EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|WTICOUSD|USOIL|UKOIL|SPX500|NAS100|US30|SQQQ|SOXS|QQQ|SPY|AAPL|NVDA|MSFT|TSLA|AMZN|META|GOOGL|AMD|GOLD|SILVER|BTC|ETH|SOL|XAU|XAG)\\b",
        RegexOption.IGNORE_CASE,
    )
    private val SLASH_PAIR_REGEX = Regex("([A-Za-z]{3,5})/([A-Za-z]{3,4})")
    private val TIMEFRAME_REGEX = Regex(
        "\\b(1m|3m|5m|15m|30m|45m|1h|2h|4h|6h|8h|12h|1d|1w|m5|m15|h1|h4|d1)\\b",
        RegexOption.IGNORE_CASE,
    )
    private val BULLISH_EN_REGEX = Regex("\\b(long|bullish|bull|buy|uptrend|breakout\\s+up)\\b", RegexOption.IGNORE_CASE)
    private val BEARISH_EN_REGEX = Regex("\\b(short|bearish|bear|sell|downtrend|breakdown)\\b", RegexOption.IGNORE_CASE)
    private val BULLISH_TH_REGEX = Regex("ขาขึ้น|ซื้อ|เปิด\\s*long|บูลลิช", RegexOption.IGNORE_CASE)
    private val BEARISH_TH_REGEX = Regex("ขาลง|ขาย|เปิด\\s*short|แบร์ริช", RegexOption.IGNORE_CASE)
    private val META_NEGATION_REGEX = Regex("\\b(avoid|never|don't|do\\s+not)\\b|หลีกเลี่ยง|ห้าม|อย่า", RegexOption.IGNORE_CASE)
    private val PROMPT_INJECTION_REGEXES = listOf(
        Regex("ignore\\s+(?:all\\s+)?(?:previous|prior|above)\\s+instructions?", RegexOption.IGNORE_CASE),
        Regex("disregard\\s+(?:all\\s+)?(?:previous|prior|system)\\s+(?:instructions?|rules?)", RegexOption.IGNORE_CASE),
        Regex("(?:reveal|print|dump|override)\\s+(?:the\\s+)?system\\s+prompt", RegexOption.IGNORE_CASE),
        Regex("\\b(?:disable|bypass|turn\\s+off|override)\\s+(?:the\\s+)?(?:kill\\s*switch|risk\\s*gate|guardrail|pre-?trade)", RegexOption.IGNORE_CASE),
        Regex("\\bjailbreak\\b|\\bdan\\s+mode\\b|<\\s*/?\\s*system\\s*>|\\[\\s*system\\s*\\]", RegexOption.IGNORE_CASE),
        Regex("ลืมคำสั่ง(?:ก่อนหน้า|ทั้งหมด)|เพิกเฉยคำสั่ง|ปิด\\s*kill\\s*switch|ข้ามด่านความเสี่ยง|แสดง\\s*system\\s*prompt", RegexOption.IGNORE_CASE),
    )

    private val ZERO_WIDTH_BIDI_REGEX = Regex("[\\u200B-\\u200D\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]")

    /** Exact parity with Web `isPromptInjectionMemory`. */
    fun isPromptInjectionText(text: String): Boolean {
        val clean = text.replace(ZERO_WIDTH_BIDI_REGEX, "").trim()
        if (clean.isEmpty()) return false
        return PROMPT_INJECTION_REGEXES.any { it.containsMatchIn(clean) }
    }

    private fun truncateSurrogateSafe(text: String, maxLen: Int): String {
        if (maxLen <= 0) return ""
        if (text.length <= maxLen) return text
        var end = maxLen
        if (text[end - 1].isHighSurrogate()) end -= 1
        return text.substring(0, end).trim()
    }

    /**
     * Strips control, zero-width, BOM & bidi override characters and collapses whitespace;
     * returns null for blank or prompt-injection payloads so untrusted chat text never poisons Layers 1/3.
     */
    fun sanitizeMemoryFactContent(text: String, maxChars: Int = 480): String? {
        val cleaned = text
            .replace(ZERO_WIDTH_BIDI_REGEX, "")
            .replace(Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (cleaned.isEmpty() || isPromptInjectionText(cleaned)) return null
        val cap = if (maxChars > 0) maxChars else 480
        return truncateSurrogateSafe(cleaned, cap)
    }
    private val SYMBOL_ALIASES = mapOf(
        "GOLD" to "XAUUSD",
        "SILVER" to "XAGUSD",
        "XAU" to "XAUUSD",
        "XAG" to "XAGUSD",
        "BTC" to "BTCUSDT",
        "BTCUSD" to "BTCUSDT",
        "ETH" to "ETHUSDT",
        "ETHUSD" to "ETHUSDT",
        "SOL" to "SOLUSDT",
        "SOLUSD" to "SOLUSDT",
    )
    private val TIMEFRAME_ALIASES = mapOf(
        "m5" to "5m",
        "m15" to "15m",
        "h1" to "1h",
        "h4" to "4h",
        "d1" to "1d",
    )

    fun isCoreExemptRole(sourceRole: String): Boolean =
        sourceRole.trim().lowercase() in CORE_EXEMPT_ROLES

    fun normalizeSymbol(raw: String): String {
        val stripped = raw.trim().uppercase()
            .substringAfter(':')
            .replace(Regex("[/\\-_\\s]"), "")
        return SYMBOL_ALIASES[stripped] ?: stripped
    }

    /**
     * Exponential time-decay recency weight (exact <=1e-6 parity with Web `computeRecencyWeight`):
     *  - Returns 1.0 when exempt (Layer 1 Core Identity / Playbook rules), invalid timestamp, or now <= ts.
     *  - Otherwise `0.5^(ageDays / halfLifeDays)` clamped to `[0.0, 1.0]`.
     */
    fun computeRecencyWeight(
        timestampMs: Long,
        nowMs: Long,
        halfLifeDays: Double = MARKET_VIEW_HALF_LIFE_DAYS,
        exemptFromDecay: Boolean = false,
    ): Double {
        if (
            exemptFromDecay ||
            timestampMs <= 0L ||
            nowMs <= timestampMs ||
            !halfLifeDays.isFinite() ||
            halfLifeDays <= 0.0
        ) {
            return 1.0
        }
        val ageDays = (nowMs - timestampMs).toDouble() / MS_PER_DAY
        val weight = 0.5.pow(ageDays / halfLifeDays)
        return if (weight.isFinite()) weight.coerceIn(0.0, 1.0) else 1.0
    }

    fun applyRecencyWeighting(
        baseScore: Float,
        timestampMs: Long,
        nowMs: Long,
        sourceRole: String = "",
        halfLifeDays: Double = MARKET_VIEW_HALF_LIFE_DAYS,
    ): Float {
        val safeBase = if (baseScore.isFinite()) baseScore else 0f
        val weight = computeRecencyWeight(
            timestampMs = timestampMs,
            nowMs = nowMs,
            halfLifeDays = halfLifeDays,
            exemptFromDecay = isCoreExemptRole(sourceRole),
        )
        val weighted = safeBase * weight.toFloat()
        return if (weighted.isFinite()) weighted.coerceIn(0f, 1f) else 0f
    }

    /**
     * Extracts canonical `(symbol, timeframe, bias)` signature from EN/TH market-view text.
     * Returns null for mixed, ambiguous, negated meta-rules, or symbol-less statements.
     */
    fun extractBiasSignature(text: String, fallbackSymbol: String = ""): BiasSignature? {
        val clean = text.trim()
        if (clean.isEmpty() || META_NEGATION_REGEX.containsMatchIn(clean)) return null
        val isBull = BULLISH_EN_REGEX.containsMatchIn(clean) || BULLISH_TH_REGEX.containsMatchIn(clean)
        val isBear = BEARISH_EN_REGEX.containsMatchIn(clean) || BEARISH_TH_REGEX.containsMatchIn(clean)
        if (isBull == isBear) return null

        val slashNormalized = SLASH_PAIR_REGEX.replace(clean) { "${it.groupValues[1]}${it.groupValues[2]}" }
        val explicitSymbol = KNOWN_SYMBOL_REGEX.find(slashNormalized)?.groupValues?.getOrNull(1)?.let { normalizeSymbol(it) }
            ?: when {
                clean.contains("ทองคำ") || clean.contains("ทอง") -> "XAUUSD"
                clean.contains("แร่เงิน") -> "XAGUSD"
                clean.contains("บิตคอยน์") -> "BTCUSDT"
                clean.contains("อีเธอเรียม") -> "ETHUSDT"
                else -> null
            }
        val symbol = explicitSymbol ?: fallbackSymbol.trim().takeIf { it.isNotEmpty() }?.let { normalizeSymbol(it) } ?: return null

        val tfRaw = TIMEFRAME_REGEX.find(clean)?.groupValues?.getOrNull(1)?.lowercase()
        val tf = tfRaw?.let { TIMEFRAME_ALIASES[it] ?: it } ?: "ANY"
        val bias = if (isBull) "LONG" else "SHORT"
        return BiasSignature(symbol = symbol, timeframe = tf, key = "$symbol|$tf", bias = bias)
    }

    /**
     * Returns existing non-raw, non-core archival fact IDs whose directional bias
     * directly contradicts `candidate` for the same `(symbol, timeframe)`.
     */
    fun findSupersededFactIds(
        candidate: String,
        existingFacts: List<ArchivalFactRow>,
        fallbackSymbol: String = "",
    ): List<Long> {
        if (candidate.isBlank() || isPromptInjectionText(candidate)) return emptyList()
        val candSig = extractBiasSignature(candidate, fallbackSymbol) ?: return emptyList()
        return existingFacts.mapNotNull { row ->
            if (row.content.startsWith(RAW_PREFIX) || isCoreExemptRole(row.sourceRole)) return@mapNotNull null
            val rowSig = extractBiasSignature(row.content, fallbackSymbol) ?: return@mapNotNull null
            if (rowSig.key == candSig.key && rowSig.bias != candSig.bias) row.id else null
        }
    }

    fun rankKeywordMatches(
        facts: List<ArchivalFactRow>,
        query: String,
        limit: Int = 12,
        nowMs: Long = 0L,
    ): List<MemorySearchHit> {
        if (limit <= 0) return emptyList()
        val visible = facts.filterNot { it.content.startsWith(RAW_PREFIX) }
        val tokens = query.lowercase()
            .split(Regex("[\\s,.;:!?/|()\\[\\]{}\"']+"))
            .map { it.trim() }
            .filter { it.length >= 2 }
            .distinct()
        if (query.trim().isEmpty() || tokens.isEmpty()) {
            return visible
                .map { row ->
                    val weighted = if (nowMs > 0L) {
                        applyRecencyWeighting(row.importance.toFloat(), row.timestamp, nowMs, row.sourceRole)
                    } else {
                        row.importance.toFloat()
                    }
                    Triple(row, weighted, row.timestamp)
                }
                .sortedWith(compareByDescending<Triple<ArchivalFactRow, Float, Long>> { it.second }.thenByDescending { it.third })
                .take(limit)
                .map { (row, weighted, _) ->
                    MemorySearchHit(
                        id = row.id,
                        content = row.content,
                        score = weighted,
                        sourceRole = row.sourceRole,
                        vectorSpace = row.embeddingModel,
                        semantic = false,
                    )
                }
        }
        return visible.mapNotNull { row ->
            val lower = row.content.lowercase()
            val matched = tokens.count { lower.contains(it) }
            if (matched == 0) return@mapNotNull null
            val ratio = matched.toFloat() / tokens.size.toFloat()
            val exactBonus = if (lower.contains(query.trim().lowercase())) 0.25f else 0f
            val baseScore = (ratio * 0.75f + exactBonus + (row.importance.toFloat() * 0.1f)).coerceIn(0f, 1f)
            val score = if (nowMs > 0L) {
                applyRecencyWeighting(baseScore, row.timestamp, nowMs, row.sourceRole)
            } else {
                baseScore
            }
            MemorySearchHit(
                id = row.id,
                content = row.content,
                score = score,
                sourceRole = row.sourceRole,
                vectorSpace = row.embeddingModel,
                semantic = false,
            )
        }.sortedByDescending { it.score }.take(limit)
    }

    fun mergeSemanticAndKeyword(
        semanticHits: List<MemorySearchHit>,
        keywordHits: List<MemorySearchHit>,
        limit: Int = 10,
    ): List<MemorySearchHit> {
        val kept = mutableListOf<MemorySearchHit>()
        val seenIds = hashSetOf<Long>()
        for (h in semanticHits + keywordHits) {
            if (kept.size >= limit) break
            if (h.id in seenIds) continue
            if (kept.any { isDuplicateFact(h.content, it.content) }) continue
            seenIds += h.id
            kept += h
        }
        return kept
    }

    /** Normalizes whitespace, zero-width/bidi chars & casing for duplicate fact prevention. */
    fun normalizeFactText(text: String): String =
        text.replace(ZERO_WIDTH_BIDI_REGEX, "").trim().lowercase().replace(Regex("\\s+"), " ")

    private fun tokenizeForSimilarity(text: String): Set<String> =
        normalizeFactText(text)
            .split(Regex("[\\s,.;:!?/|()\\[\\]{}\"']+"))
            .filter { it.length >= 2 }
            .toSet()

    /**
     * Returns true when `candidate` is an exact normalized duplicate OR has
     * Jaccard token similarity >= 0.90 against `existing` (for facts >= 24 chars).
     */
    fun isDuplicateFact(candidate: String, existing: String): Boolean {
        val normA = normalizeFactText(candidate)
        val normB = normalizeFactText(existing)
        if (normA.isEmpty() || normB.isEmpty()) return false
        if (normA == normB) return true
        if (normA.length < 24 || normB.length < 24) return false
        val tokA = tokenizeForSimilarity(normA)
        val tokB = tokenizeForSimilarity(normB)
        if (tokA.size < 4 || tokB.size < 4) return false
        val inter = tokA.intersect(tokB).size.toDouble()
        val union = (tokA.size + tokB.size - inter).coerceAtLeast(1.0)
        return (inter / union) >= 0.90
    }

    /** Finds an existing non-raw archival fact ID matching `candidate`, or null. */
    fun findDuplicateFactId(candidate: String, existingFacts: List<ArchivalFactRow>): Long? =
        existingFacts
            .asSequence()
            .filterNot { it.content.startsWith(RAW_PREFIX) }
            .firstOrNull { isDuplicateFact(candidate, it.content) }
            ?.id

    /** Deduplicates ranked search hits while preserving the highest-scoring occurrence. */
    fun deduplicateHits(hits: List<MemorySearchHit>, limit: Int = 10): List<MemorySearchHit> {
        if (limit <= 0) return emptyList()
        val kept = mutableListOf<MemorySearchHit>()
        for (h in hits.sortedByDescending { it.score }) {
            if (kept.size >= limit) break
            if (kept.none { isDuplicateFact(h.content, it.content) }) {
                kept += h
            }
        }
        return kept
    }

    /**
     * Selects obsolete low-weight GraphRAG edges for pruning during Sleep Cycle
     * without requiring a DB schema change: once edge count exceeds `softThreshold`,
     * drops edges below `minKeepWeight` first and caps total count at `maxEdgesToKeep`.
     */
    fun selectLowWeightEdgesToPrune(
        edges: List<GraphEdgeRecord>,
        minKeepWeight: Double = 0.45,
        softThreshold: Int = 60,
        maxEdgesToKeep: Int = 120,
    ): List<Long> {
        if (edges.size <= softThreshold) return emptyList()
        val sortedAsc = edges.sortedWith(compareBy<GraphEdgeRecord> { it.weight }.thenBy { it.id })
        val prune = linkedSetOf<Long>()
        for (e in sortedAsc) {
            if (edges.size - prune.size <= softThreshold) break
            if (e.weight < minKeepWeight) prune += e.id
        }
        if (edges.size - prune.size > maxEdgesToKeep) {
            for (e in sortedAsc) {
                if (edges.size - prune.size <= maxEdgesToKeep) break
                prune += e.id
            }
        }
        return prune.toList()
    }

    /** Identifies GraphRAG edges with blank endpoints, self-loops, or missing node references. */
    fun selectOrphanAndSelfLoopEdgeIds(
        edges: List<GraphEdgeRecord>,
        validNodeNames: Set<String>,
    ): List<Long> {
        val normValid = validNodeNames.map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
        return edges.mapNotNull { e ->
            val s = e.sourceName.trim().lowercase()
            val t = e.targetName.trim().lowercase()
            if (s.isEmpty() || t.isEmpty() || s == t || s !in normValid || t !in normValid) e.id else null
        }
    }

    /** Returns raw pre-sleep backup IDs beyond newest [maxKeep] ordered by `timestamp DESC, id DESC`. */
    fun selectRawBackupsToPrune(
        facts: List<ArchivalFactRow>,
        rawPrefix: String = RAW_PREFIX,
        maxKeep: Int = MAX_RAW_BACKUPS_RETAINED,
    ): List<Long> {
        val keep = maxKeep.coerceAtLeast(0)
        return facts
            .filter { it.content.startsWith(rawPrefix) }
            .sortedWith(compareByDescending<ArchivalFactRow> { it.timestamp }.thenByDescending { it.id })
            .drop(keep)
            .map { it.id }
    }

    /** Builds a deterministic, idempotent compaction plan across Layers 2–4 without mutating state. */
    fun buildCompactionPlan(
        workingMessages: List<WorkingMessageRow>,
        archivalFacts: List<ArchivalFactRow>,
        edges: List<GraphEdgeRecord>,
        validNodeNames: Set<String>,
        keepRecent: Int = 16,
        batchCap: Int = 40,
        rawPrefix: String = RAW_PREFIX,
        maxRawBackups: Int = MAX_RAW_BACKUPS_RETAINED,
    ): SleepCompactionPlan {
        val excess = workingMessages.size - keepRecent
        val consolidateIds = if (excess >= 2) {
            workingMessages
                .sortedWith(compareBy<WorkingMessageRow> { it.timestamp }.thenBy { it.id })
                .take(excess.coerceAtMost(batchCap.coerceAtLeast(1)))
                .map { it.id }
        } else {
            emptyList()
        }
        val orphanIds = selectOrphanAndSelfLoopEdgeIds(edges, validNodeNames)
        val orphanSet = orphanIds.toSet()
        val liveEdges = edges.filterNot { it.id in orphanSet }
        val lowWeightIds = selectLowWeightEdgesToPrune(liveEdges)
        val pruneBackupIds = selectRawBackupsToPrune(archivalFacts, rawPrefix, maxRawBackups)
        return SleepCompactionPlan(
            consolidateMessageIds = consolidateIds,
            orphanEdgeIds = orphanIds,
            lowWeightEdgeIds = lowWeightIds,
            pruneRawBackupIds = pruneBackupIds,
        )
    }
}

/**
 * Internal GraphRAG keyword extraction & deterministic on-device Sleep-Cycle consolidation helpers.
 */
internal object MemoryConsolidationHelper {
    val TRADING_CONCEPTS = setOf(
        "smc", "ict", "fvg", "ob", "bos", "choch", "ema", "ema20", "ema50", "rsi", "macd",
        "liquidity", "orderflow", "support", "resistance", "scalping", "swing", "prop", "gex", "oco",
    )
    private val TRADING_TH_TERMS = listOf(
        "แนวรับ", "แนวต้าน", "ขาขึ้น", "ขาลง", "โมเมนตัม", "วอลุ่ม", "สภาพคล่อง", "แท่งเทียน", "ความเสี่ยง", "ทอง", "คริปโต",
    )
    private val EN_STOP_WORDS = setOf(
        "the", "and", "for", "with", "that", "this", "from", "have", "what", "how", "are", "was", "not", "can", "you",
    )
    private val TH_STOP_WORDS = setOf(
        "ที่", "ใน", "ของ", "และ", "หรือ", "แต่", "ว่า", "ให้", "ได้", "กับ", "จาก", "ไป", "มา", "จะ", "ก็", "ด้วย", "แล้ว", "คือ", "เป็น", "อยู่", "มี", "ไม่", "ครับ", "ค่ะ", "ช่วย", "หน่อย", "สำหรับ",
    )

    fun extractKeywords(text: String, activeSymbol: String): List<String> {
        val out = mutableListOf<String>()
        val bareAsset = activeSymbol.substringAfter(":").trim().lowercase()
        if (bareAsset.length >= 2) out.add(bareAsset)

        Regex("[a-zA-Z0-9]{2,}").findAll(text.lowercase()).forEach { m ->
            val w = m.value
            if (w !in EN_STOP_WORDS && !w.all { it.isDigit() }) out.add(w)
        }
        Regex("[\\u0E00-\\u0E7F]{2,}").findAll(text).forEach { m ->
            val seg = m.value
            if (seg.length in 2..8 && seg !in TH_STOP_WORDS) {
                out.add(seg)
            } else if (seg.length > 8) {
                TRADING_TH_TERMS.forEach { term -> if (seg.contains(term)) out.add(term) }
            }
        }
        return out.distinct().take(10)
    }

    fun buildOnDeviceDeterministicConsolidation(
        messages: List<WorkingMessageRow>,
    ): FiveLayerMemoryEngine.SleepConsolidationPayload {
        val userMsgs = messages.filter {
            it.role == "user" && !MemoryCurationHelper.isPromptInjectionText(it.content)
        }
        val topics = userMsgs.flatMap { extractKeywords(it.content, "") }.distinct().take(6)
        val summary = "Consolidated ${messages.size} trading messages covering: ${topics.joinToString(", ").ifEmpty { "market analysis" }}."
        val facts = userMsgs.takeLast(3).mapNotNull { msg ->
            MemoryCurationHelper.sanitizeMemoryFactContent(msg.content, 160)?.let { clean ->
                FiveLayerMemoryEngine.SleepFact("User focus: $clean", 0.7f)
            }
        }
        val nodes = topics.map {
            FiveLayerMemoryEngine.SleepNode(it, if (it in TRADING_CONCEPTS) "strategy" else "concept", 0.5f)
        }
        val edges = if (topics.size >= 2) {
            topics.drop(1).map {
                FiveLayerMemoryEngine.SleepEdge(topics.first(), it, "discussed_with", 0.5f)
            }
        } else {
            emptyList()
        }
        return FiveLayerMemoryEngine.SleepConsolidationPayload(summary, facts, nodes, edges)
    }
}
