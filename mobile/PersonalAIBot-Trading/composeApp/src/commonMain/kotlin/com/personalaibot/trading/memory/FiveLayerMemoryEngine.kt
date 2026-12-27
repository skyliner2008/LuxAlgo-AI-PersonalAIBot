package com.personalaibot.trading.memory

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.math.pow

data class MemorySearchHit(
    val id: Long,
    val content: String,
    val score: Float,
    val sourceRole: String,
    val vectorSpace: String?,
    val semantic: Boolean,
)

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
        "\\b(?:[A-Za-z]{2,8}:)?(BTCUSDT|ETHUSDT|SOLUSDT|BNBUSDT|XRPUSDT|ADAUSDT|DOGEUSDT|AVAXUSDT|LINKUSDT|XAUUSD|XAGUSD|EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|WTICOUSD|USOIL|UKOIL|SPX500|NAS100|US30|SQQQ|SOXS|QQQ|SPY|AAPL|NVDA|MSFT|TSLA|AMZN|META|GOOGL|AMD|GOLD|BTC|ETH|SOL|XAU|XAG)\\b",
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
    private val SYMBOL_ALIASES = mapOf(
        "GOLD" to "XAUUSD",
        "XAU" to "XAUUSD",
        "XAG" to "XAGUSD",
        "BTC" to "BTCUSDT",
        "ETH" to "ETHUSDT",
        "SOL" to "SOLUSDT",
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
        if (exemptFromDecay || timestampMs <= 0L || nowMs <= timestampMs || halfLifeDays <= 0.0) return 1.0
        val ageDays = (nowMs - timestampMs).toDouble() / MS_PER_DAY
        return 0.5.pow(ageDays / halfLifeDays).coerceIn(0.0, 1.0)
    }

    fun applyRecencyWeighting(
        baseScore: Float,
        timestampMs: Long,
        nowMs: Long,
        sourceRole: String = "",
        halfLifeDays: Double = MARKET_VIEW_HALF_LIFE_DAYS,
    ): Float {
        val weight = computeRecencyWeight(
            timestampMs = timestampMs,
            nowMs = nowMs,
            halfLifeDays = halfLifeDays,
            exemptFromDecay = isCoreExemptRole(sourceRole),
        )
        return (baseScore * weight.toFloat()).coerceIn(0f, 1f)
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
            ?: if (clean.contains("ทองคำ") || clean.contains("ทอง")) "XAUUSD" else null
        val symbol = explicitSymbol ?: fallbackSymbol.takeIf { it.isNotBlank() }?.let { normalizeSymbol(it) } ?: return null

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

    /** Normalizes whitespace & casing for duplicate fact prevention. */
    fun normalizeFactText(text: String): String =
        text.trim().lowercase().replace(Regex("\\s+"), " ")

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
 * 5-Layer Memory Engine for PersonalAIBot-Trading:
 *  - Layer 1: Core Memory       — User/AI Identity & Trading Risk Profile (Settings/Tool-only for identity keys; never overwritten by heuristics!)
 *  - Layer 2: Working Memory    — Instant SQLite chat history & rolling conversational context across restarts
 *  - Layer 3: Archival Memory   — 768d Vector Semantic Search (LocalOnnx EmbeddingGemma 2 Q4 offline first, Gemini Cloud gemini-embedding-2 fallback; strict vector-space isolation + automatic re-embed!)
 *  - Layer 4: GraphRAG          — Entity + Weighted Relation Knowledge Graph + real `recallMemory()` hybrid retrieval
 *  - Layer 5: Memory Consolidation — "Sleep Cycle" summarizes old Working Memory into Archival + GraphRAG while safely backing up raw pre-sleep transcript
 */
class FiveLayerMemoryEngine(
    private val cloudEmbedder: GeminiCloudEmbeddingProvider,
) {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; explicitNulls = false }
    private val backfillMutex = Mutex()
    private val sleepMutex = Mutex()

    /** Prefer LocalOnnx (EmbeddingGemma 2 Q4, 768d offline) whenever loaded; else Gemini Cloud (768d). */
    suspend fun activeEmbedder(): TradingEmbeddingProvider? {
        if (PlatformOnnxRuntime.provider.isAvailable()) return PlatformOnnxRuntime.provider
        if (cloudEmbedder.isAvailable()) return cloudEmbedder
        return null
    }

    // ── LAYER 1: Core Memory (Identity-Protected!) ───────────────────────────

    /** Explicit identity/profile write (ONLY callable from Settings or explicit identity tool). */
    suspend fun setIdentityProfile(
        userName: String,
        agentName: String,
        tradingStyle: String,
        riskRule: String,
    ) = withContext(Dispatchers.Default) {
        val now = currentTimeMillis()
        if (userName.isNotBlank()) PlatformMemoryDb.upsertCoreMemory(KEY_USER_NAME, userName.trim(), now)
        if (agentName.isNotBlank()) PlatformMemoryDb.upsertCoreMemory(KEY_AGENT_NAME, agentName.trim(), now)
        if (tradingStyle.isNotBlank()) PlatformMemoryDb.upsertCoreMemory(KEY_TRADING_STYLE, tradingStyle.trim(), now)
        if (riskRule.isNotBlank()) PlatformMemoryDb.upsertCoreMemory(KEY_RISK_RULE, riskRule.trim(), now)
        AppLog.i(LogTags.MEMORY, "Layer 1 Core Identity saved | user=$userName agent=$agentName style=$tradingStyle")
    }

    /** Safe heuristic update — NEVER touches protected CORE_IDENTITY_KEYS! */
    suspend fun updateSafeTradingPreferencesFromUser(userMessage: String, activeSymbol: String, activeTf: String) =
        withContext(Dispatchers.Default) {
            val lower = userMessage.lowercase()
            val now = currentTimeMillis()
            val detectedTags = buildList {
                if (lower.contains("smc") || lower.contains("order block") || lower.contains("fvg")) add("SMC/ICT")
                if (lower.contains("scalp") || lower.contains("สั้น")) add("Scalping")
                if (lower.contains("swing") || lower.contains("ยาว")) add("Swing")
                if (lower.contains("prop") || lower.contains("กองทุน")) add("Prop-Firm")
            }
            if (detectedTags.isNotEmpty()) {
                val existing = PlatformMemoryDb.getCoreMemoryByKey("observed_focus").orEmpty()
                val merged = (existing.split(",").map { it.trim() }.filter { it.isNotEmpty() } + detectedTags)
                    .distinct()
                    .take(6)
                    .joinToString(", ")
                PlatformMemoryDb.upsertCoreMemory("observed_focus", merged, now)
            }
            if (activeSymbol.isNotBlank()) {
                PlatformMemoryDb.upsertCoreMemory("recent_focus_asset", "$activeSymbol ($activeTf)", now)
            }
        }

    suspend fun getCoreMemoryMap(): Map<String, String> = withContext(Dispatchers.Default) {
        PlatformMemoryDb.getCoreMemoryAll()
    }

    suspend fun buildCoreMemoryContext(): String {
        val map = getCoreMemoryMap()
        if (map.isEmpty()) return ""
        return buildString {
            appendLine("[Layer 1 · Core Identity & Trader Profile]")
            map.forEach { (k, v) ->
                val label = when (k) {
                    KEY_USER_NAME -> "Trader"
                    KEY_AGENT_NAME -> "AI Assistant Name"
                    KEY_TRADING_STYLE -> "Trading Style"
                    KEY_RISK_RULE -> "Risk Rule"
                    "observed_focus" -> "Observed Focus"
                    "recent_focus_asset" -> "Recent Asset"
                    else -> k
                }
                appendLine("- $label: $v")
            }
        }.trimEnd()
    }

    // ── LAYER 2: Working Memory (Instant SQLite Context Tracking) ────────────

    suspend fun storeWorkingTurn(
        role: String,
        content: String,
        modelUsed: String? = null,
        providerUsed: String? = null,
    ): Long = withContext(Dispatchers.Default) {
        PlatformMemoryDb.insertWorkingMessage(role, content, modelUsed, providerUsed, currentTimeMillis())
    }

    suspend fun loadRecentWorking(limit: Int = 30): List<WorkingMessageRow> = withContext(Dispatchers.Default) {
        PlatformMemoryDb.getRecentWorkingMessages(limit)
    }

    suspend fun buildRecentConversationContext(limit: Int = 6): String {
        val recent = loadRecentWorking(limit)
        if (recent.isEmpty()) return ""
        return buildString {
            appendLine("[Layer 2 · Recent Working Context]")
            recent.forEach { m ->
                val tag = if (m.role == "user") "User" else "Assistant"
                appendLine("$tag: ${m.content.replace("\n", " ").take(240)}")
            }
        }.trimEnd()
    }

    suspend fun clearWorkingChat() = withContext(Dispatchers.Default) {
        PlatformMemoryDb.clearWorkingMessages()
        AppLog.i(LogTags.MEMORY, "Layer 2 Working Memory cleared")
    }

    // ── LAYER 3: Archival Memory (768d Vector Space Isolated + Auto Re-Embed) ─

    suspend fun archiveFact(
        content: String,
        sourceRole: String = "system",
        importance: Float = 0.7f,
    ): Long = withContext(Dispatchers.Default) {
        val clean = content.trim()
        if (clean.isEmpty()) return@withContext -1L
        if (!clean.startsWith(RAW_TRANSCRIPT_PREFIX)) {
            val existing = PlatformMemoryDb.listArchivalFacts(RAW_TRANSCRIPT_PREFIX, 120)
            val dupId = MemoryCurationHelper.findDuplicateFactId(clean, existing)
            if (dupId != null) {
                PlatformMemoryDb.incrementArchivalAccess(dupId)
                AppLog.d(LogTags.MEMORY, "Layer 3 Skipped duplicate fact (existing #$dupId)")
                return@withContext dupId
            }
            if (!MemoryCurationHelper.isCoreExemptRole(sourceRole)) {
                val supersededIds = MemoryCurationHelper.findSupersededFactIds(clean, existing)
                for (oldId in supersededIds) {
                    if (PlatformMemoryDb.deleteArchivalFact(oldId)) {
                        AppLog.i(LogTags.MEMORY, "Layer 3 Superseded conflicting bias fact #$oldId")
                    }
                }
            }
        }
        val embedder = activeEmbedder()
        val vec = embedder?.embed(clean, "RETRIEVAL_DOCUMENT").orEmpty()
        val vecJson = if (vec.isNotEmpty()) json.encodeToString(vec) else null
        val space = if (vecJson != null) embedder?.vectorSpace else null
        val id = PlatformMemoryDb.insertArchivalFact(
            content = clean,
            embeddingJson = vecJson,
            embeddingModel = space,
            sourceRole = sourceRole,
            importance = importance.toDouble(),
            timestamp = currentTimeMillis(),
        )
        AppLog.d(LogTags.MEMORY, "Layer 3 Archived fact #$id | space=${space ?: "pending"} imp=$importance len=${clean.length}")
        id
    }

    /** Re-embed any facts missing vectors or belonging to another model's vector space! */
    suspend fun backfillEmbeddings(): Int = withContext(Dispatchers.Default) {
        val embedder = activeEmbedder() ?: return@withContext 0
        if (!embedder.isAvailable()) return@withContext 0
        backfillMutex.withLock {
            val space = embedder.vectorSpace
            var count = 0
            var consecutiveFail = 0
            val tried = hashSetOf<Long>()
            while (true) {
                val batch = PlatformMemoryDb.getArchivalNeedingEmbedding(space, RAW_TRANSCRIPT_PREFIX, 30)
                    .filter { it.id !in tried }
                if (batch.isEmpty()) break
                for (row in batch) {
                    tried += row.id
                    if (row.content.isBlank()) continue
                    val vec = embedder.embed(row.content, "RETRIEVAL_DOCUMENT")
                    if (vec.isEmpty()) {
                        if (embedder.isLocal && ++consecutiveFail < 3) continue
                        AppLog.w(LogTags.MEMORY, "Backfill paused at $count facts (space=$space)")
                        return@withLock count
                    }
                    consecutiveFail = 0
                    PlatformMemoryDb.updateArchivalEmbedding(row.id, json.encodeToString(vec), space)
                    count++
                    if (!embedder.isLocal) delay(700L) // Respect Cloud Free-Tier 100 RPM nicely
                }
            }
            if (count > 0) {
                AppLog.i(LogTags.MEMORY, "Layer 3 Auto Re-Embed complete | re-embedded=$count facts into space=$space")
            }
            count
        }
    }

    suspend fun searchArchivalSemantic(query: String, limit: Int = 4): List<Pair<String, Float>> =
        withContext(Dispatchers.Default) {
            val now = currentTimeMillis()
            val fallbackTop = {
                PlatformMemoryDb.getTopArchivalFacts(limit.coerceAtLeast(1) * 3)
                    .filterNot { it.content.startsWith(RAW_TRANSCRIPT_PREFIX) }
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
            val embedder = activeEmbedder()
            if (embedder == null || !embedder.isAvailable()) {
                return@withContext fallbackTop()
            }
            val qVec = embedder.embed(query, "RETRIEVAL_QUERY")
            if (qVec.isEmpty()) {
                return@withContext fallbackTop()
            }
            val space = embedder.vectorSpace
            val rows = PlatformMemoryDb.getArchivalInVectorSpace(space)
            if (rows.isEmpty()) {
                return@withContext fallbackTop()
            }
            val scored = rows.mapNotNull { row ->
                if (row.content.startsWith(RAW_TRANSCRIPT_PREFIX)) return@mapNotNull null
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
            deduped.map { it.content to it.score }
        }

    suspend fun listCuratedFacts(limit: Int = 25): List<ArchivalFactRow> = withContext(Dispatchers.Default) {
        PlatformMemoryDb.listArchivalFacts(RAW_TRANSCRIPT_PREFIX, limit)
    }

    suspend fun deleteFact(id: Long): Boolean = withContext(Dispatchers.Default) {
        val deleted = PlatformMemoryDb.deleteArchivalFact(id)
        if (deleted) {
            AppLog.i(LogTags.MEMORY, "Layer 3 Deleted archival fact #$id")
        }
        deleted
    }

    suspend fun listGraphRelations(limit: Int = 60): List<GraphEdgeRecord> = withContext(Dispatchers.Default) {
        PlatformMemoryDb.listGraphEdges(limit)
    }

    suspend fun deleteGraphRelation(id: Long): Boolean = withContext(Dispatchers.Default) {
        val deleted = PlatformMemoryDb.deleteGraphEdge(id)
        if (deleted) {
            AppLog.i(LogTags.MEMORY, "Layer 4 Deleted GraphRAG edge #$id")
        }
        deleted
    }

    suspend fun searchMemoryInteractive(query: String, limit: Int = 10): List<MemorySearchHit> =
        withContext(Dispatchers.Default) {
            val now = currentTimeMillis()
            val clean = query.trim()
            val allFacts = PlatformMemoryDb.listArchivalFacts(RAW_TRANSCRIPT_PREFIX, 100)
            if (clean.isEmpty()) {
                return@withContext MemoryCurationHelper.rankKeywordMatches(allFacts, "", limit, nowMs = now)
            }
            val keywordHits = MemoryCurationHelper.rankKeywordMatches(allFacts, clean, limit, nowMs = now)
            val embedder = activeEmbedder()
            if (embedder == null || !embedder.isAvailable()) {
                return@withContext keywordHits
            }
            val qVec = embedder.embed(clean, "RETRIEVAL_QUERY")
            if (qVec.isEmpty()) return@withContext keywordHits
            val space = embedder.vectorSpace
            val semanticHits = PlatformMemoryDb.getArchivalInVectorSpace(space)
                .filterNot { it.content.startsWith(RAW_TRANSCRIPT_PREFIX) }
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
            MemoryCurationHelper.mergeSemanticAndKeyword(semanticHits, keywordHits, limit)
        }

    // ── LAYER 4: GraphRAG Knowledge Graph + Real `recallMemory()` ────────────

    suspend fun updateKnowledgeGraphFromTurn(text: String, activeSymbol: String) = withContext(Dispatchers.Default) {
        val now = currentTimeMillis()
        val keywords = extractKeywords(text, activeSymbol)
        if (keywords.isEmpty()) return@withContext

        val nodeIds = keywords.mapNotNull { kw ->
            val type = when {
                kw.equals(activeSymbol.substringAfter(":"), ignoreCase = true) -> "asset"
                kw in TRADING_CONCEPTS -> "strategy"
                else -> "concept"
            }
            val id = PlatformMemoryDb.upsertKnowledgeNode(kw, type, 0.25, now)
            if (id > 0L) kw to id else null
        }

        if (nodeIds.size >= 2) {
            val anchor = nodeIds.first()
            nodeIds.drop(1).take(4).forEach { target ->
                PlatformMemoryDb.upsertKnowledgeEdge(anchor.second, target.second, "co_occurs", 0.35, now)
            }
        }
    }

    suspend fun getGraphContext(query: String, activeSymbol: String, maxNodes: Int = 5): String =
        withContext(Dispatchers.Default) {
            val keywords = extractKeywords(query, activeSymbol)
            if (keywords.isEmpty()) return@withContext ""
            buildString {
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

    /**
     * Unified `recallMemory(...)` used before every Quant AI prompt:
     * Combines Layer 1 (Core Identity) + Layer 2 (Recent Working) + Layer 3 (Archival 768d Semantic) + Layer 4 (GraphRAG)!
     */
    suspend fun recallMemory(query: String, activeSymbol: String): String {
        val core = buildCoreMemoryContext()
        val working = buildRecentConversationContext(limit = 4)
        val archivalHits = searchArchivalSemantic(query, limit = 4)
        val graph = getGraphContext(query, activeSymbol, maxNodes = 4)

        val parts = mutableListOf<String>()
        if (core.isNotBlank()) parts.add(core)
        if (archivalHits.isNotEmpty()) {
            parts.add(
                buildString {
                    appendLine("[Layer 3 · Archival Semantic Memory]")
                    archivalHits.forEach { (fact, score) ->
                        appendLine("- (${formatPrice(score * 100.0, 0)}%) ${fact.take(260)}")
                    }
                }.trimEnd(),
            )
        }
        if (graph.isNotBlank()) {
            parts.add("[Layer 4 · GraphRAG Knowledge Relations]\n$graph")
        }
        if (working.isNotBlank()) parts.add(working)

        val combined = parts.joinToString("\n\n")
        AppLog.d(
            LogTags.MEMORY,
            "recallMemory | core=${core.isNotEmpty()} archival=${archivalHits.size} graph=${graph.isNotEmpty()} working=${working.isNotEmpty()} totalChars=${combined.length}",
        )
        return combined
    }

    // ── LAYER 5: Memory Consolidation ("Sleep Cycle") ────────────────────────

    @Serializable
    data class SleepFact(val content: String, val importance: Float = 0.75f)

    @Serializable
    data class SleepNode(val name: String, val type: String = "concept", val weight_delta: Float = 0.8f)

    @Serializable
    data class SleepEdge(val source: String, val target: String, val relation: String = "related_to", val weight_delta: Float = 0.6f)

    @Serializable
    data class SleepConsolidationPayload(
        val summary: String,
        val newArchivalFacts: List<SleepFact> = emptyList(),
        val nodesToCreateOrUpdate: List<SleepNode> = emptyList(),
        val edgesToCreateOrUpdate: List<SleepEdge> = emptyList(),
    )

    suspend fun shouldAutoTriggerSleepCycle(): Boolean = withContext(Dispatchers.Default) {
        PlatformMemoryDb.countWorkingMessages() >= AUTO_SLEEP_TRIGGER_MESSAGES
    }

    /**
     * Layer 5 Sleep Cycle:
     * Summarizes oldest Working Memory messages into long-term Archival Memory (768d embedded) + GraphRAG nodes/edges,
     * safely stores raw pre-sleep transcript backup, then trims consolidated messages from Working Memory.
     */
    suspend fun performSleepCycle(
        keepRecent: Int = SLEEP_KEEP_RECENT,
        llmConsolidator: suspend (prompt: String) -> String?,
    ): Pair<Boolean, String> = withContext(Dispatchers.Default) {
        sleepMutex.withLock {
            val total = PlatformMemoryDb.countWorkingMessages()
            val excess = total - keepRecent
            if (excess < 2) {
                return@withLock false to "Working Memory has $total messages (need > ${keepRecent + 1} to consolidate)"
            }
            val oldMessages = PlatformMemoryDb.getOldestWorkingMessages(excess.coerceAtMost(40))
            val transcript = oldMessages.joinToString("\n") { "${it.role}: ${it.content.take(400)}" }
            AppLog.i(LogTags.MEMORY, "Layer 5 Sleep Cycle START | consolidating ${oldMessages.size} of $total working messages")

            val prompt = """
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

            val parsed: SleepConsolidationPayload? = try {
                val raw = llmConsolidator(prompt)
                raw?.let { txt ->
                    val cleaned = txt.substringAfter("```json").substringAfter("```").substringBeforeLast("```").trim()
                    val jsonBlock = if (cleaned.startsWith("{")) {
                        cleaned
                    } else {
                        val s = txt.indexOf('{')
                        val e = txt.lastIndexOf('}')
                        if (s >= 0 && e > s) txt.substring(s, e + 1) else return@let null
                    }
                    json.decodeFromString<SleepConsolidationPayload>(jsonBlock)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                AppLog.w(LogTags.MEMORY, "Sleep Cycle LLM JSON parse fallback to on-device summary: ${e.message}")
                null
            }

            val payload = parsed ?: buildOnDeviceDeterministicConsolidation(oldMessages)
            val now = currentTimeMillis()

            // 1. Archive summary + extracted facts with 768d embeddings
            archiveFact("Sleep Summary: ${payload.summary}", sourceRole = "sleep-cycle", importance = 0.95f)
            payload.newArchivalFacts.take(8).forEach { f ->
                archiveFact(f.content, sourceRole = "sleep-cycle", importance = f.importance.coerceIn(0.3f, 1.0f))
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
                content = "$RAW_TRANSCRIPT_PREFIX ${transcript.take(18_000)}",
                embeddingJson = null,
                embeddingModel = null,
                sourceRole = "raw-backup",
                importance = 0.2,
                timestamp = now,
            )
            val rawPruned = PlatformMemoryDb.pruneOldRawBackups(
                RAW_TRANSCRIPT_PREFIX,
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

            val msg = "Consolidated ${oldMessages.size} msgs → ${payload.newArchivalFacts.size + 1} facts, ${payload.nodesToCreateOrUpdate.size} nodes"
            AppLog.i(LogTags.MEMORY, "Layer 5 Sleep Cycle COMPLETE | $msg")
            true to msg
        }
    }

    private fun buildOnDeviceDeterministicConsolidation(messages: List<WorkingMessageRow>): SleepConsolidationPayload {
        val userMsgs = messages.filter { it.role == "user" }
        val topics = userMsgs.flatMap { extractKeywords(it.content, "") }.distinct().take(6)
        val summary = "Consolidated ${messages.size} trading messages covering: ${topics.joinToString(", ").ifEmpty { "market analysis" }}."
        val facts = userMsgs.takeLast(3).map { SleepFact("User focus: ${it.content.take(160)}", 0.7f) }
        val nodes = topics.map { SleepNode(it, if (it in TRADING_CONCEPTS) "strategy" else "concept", 0.5f) }
        val edges = if (topics.size >= 2) {
            topics.drop(1).map { SleepEdge(topics.first(), it, "discussed_with", 0.5f) }
        } else emptyList()
        return SleepConsolidationPayload(summary, facts, nodes, edges)
    }

    suspend fun getStats(): MemoryStatsSnapshot = withContext(Dispatchers.Default) {
        val embedder = activeEmbedder()
        val space = embedder?.vectorSpace ?: "none"
        MemoryStatsSnapshot(
            coreCount = PlatformMemoryDb.getCoreMemoryAll().size,
            workingCount = PlatformMemoryDb.countWorkingMessages(),
            archivalCount = PlatformMemoryDb.countArchivalFacts(RAW_TRANSCRIPT_PREFIX),
            embeddedCount = if (space != "none") PlatformMemoryDb.countEmbeddedFactsInSpace(space) else 0,
            graphNodesCount = PlatformMemoryDb.countGraphNodes(),
            graphEdgesCount = PlatformMemoryDb.countGraphEdges(),
            activeVectorSpace = space,
            lastSleepCycleAt = PlatformMemoryDb.getMeta("last_sleep_cycle_at")?.toLongOrNull() ?: 0L,
            totalSleepCycles = PlatformMemoryDb.getMeta("total_sleep_cycles")?.toIntOrNull() ?: 0,
        )
    }

    private fun extractKeywords(text: String, activeSymbol: String): List<String> {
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

    companion object {
        const val KEY_USER_NAME = "user_name"
        const val KEY_AGENT_NAME = "agent_name"
        const val KEY_TRADING_STYLE = "trading_style"
        const val KEY_RISK_RULE = "risk_rule"
        const val RAW_TRANSCRIPT_PREFIX = "Raw Transcript (pre-sleep):"
        const val AUTO_SLEEP_TRIGGER_MESSAGES = 40
        const val SLEEP_KEEP_RECENT = 16

        private val TRADING_CONCEPTS = setOf(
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
    }
}
