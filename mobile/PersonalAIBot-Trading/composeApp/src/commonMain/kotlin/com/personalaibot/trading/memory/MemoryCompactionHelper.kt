package com.personalaibot.trading.memory

/**
 * Pure GraphRAG compaction & edge-pruning helpers extracted from `MemoryConsolidationHelper.kt`
 * (Wave 120, Cycle 666) to keep both modules cleanly below 360 lines with zero API drift.
 */
internal object MemoryCompactionHelper {
    fun selectLowWeightEdgesToPrune(
        edges: List<GraphEdgeRecord>,
        minKeepWeight: Double = 0.45,
        softThreshold: Int = 60,
        maxEdgesToKeep: Int = 120,
    ): List<Long> {
        val safeThreshold = softThreshold.coerceAtLeast(0)
        val safeMaxKeep = maxEdgesToKeep.coerceAtLeast(0)
        if (edges.size <= safeThreshold) return emptyList()
        val sortedAsc = edges.sortedWith(
            compareBy<GraphEdgeRecord> { if (it.weight.isFinite()) it.weight else Double.NEGATIVE_INFINITY }
                .thenBy { it.id },
        )
        val prune = linkedSetOf<Long>()
        for (e in sortedAsc) {
            if (edges.size - prune.size <= safeThreshold) break
            if (!e.weight.isFinite() || e.weight < minKeepWeight) prune += e.id
        }
        if (edges.size - prune.size > safeMaxKeep) {
            for (e in sortedAsc) {
                if (edges.size - prune.size <= safeMaxKeep) break
                prune += e.id
            }
        }
        return prune.toList()
    }

    private val ZERO_WIDTH_BIDI_RE = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    fun selectOrphanAndSelfLoopEdgeIds(
        edges: List<GraphEdgeRecord>,
        validNodeNames: Set<String>,
    ): List<Long> {
        val normValid = validNodeNames
            .map { it.replace(ZERO_WIDTH_BIDI_RE, "").trim().lowercase() }
            .filter { it.isNotEmpty() }
            .toSet()
        return edges.mapNotNull { e ->
            val s = e.sourceName.replace(ZERO_WIDTH_BIDI_RE, "").trim().lowercase()
            val t = e.targetName.replace(ZERO_WIDTH_BIDI_RE, "").trim().lowercase()
            if (s.isEmpty() || t.isEmpty() || s == t || s !in normValid || t !in normValid) e.id else null
        }
    }

    fun selectRawBackupsToPrune(
        facts: List<ArchivalFactRow>,
        rawPrefix: String,
        maxKeep: Int,
    ): List<Long> {
        val keep = maxKeep.coerceAtLeast(0)
        return facts
            .filter { it.content.startsWith(rawPrefix) }
            .sortedWith(compareByDescending<ArchivalFactRow> { it.timestamp }.thenByDescending { it.id })
            .drop(keep)
            .map { it.id }
    }

    fun buildCompactionPlan(
        workingMessages: List<WorkingMessageRow>,
        archivalFacts: List<ArchivalFactRow>,
        edges: List<GraphEdgeRecord>,
        validNodeNames: Set<String>,
        keepRecent: Int,
        batchCap: Int,
        rawPrefix: String,
        maxRawBackups: Int,
    ): MemoryCurationHelper.SleepCompactionPlan {
        val excess = workingMessages.size - keepRecent.coerceAtLeast(0)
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
        return MemoryCurationHelper.SleepCompactionPlan(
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
    private val ZERO_WIDTH_BIDI_RE = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
    private val EN_TOKEN_RE = Regex("[a-zA-Z0-9]{2,}")
    private val TH_SEGMENT_RE = Regex("[\\u0E00-\\u0E7F]{2,}")

    fun extractKeywords(text: String, activeSymbol: String): List<String> {
        val cleanText = text.replace(ZERO_WIDTH_BIDI_RE, "")
        val out = mutableListOf<String>()
        val bareAsset = activeSymbol.replace(ZERO_WIDTH_BIDI_RE, "").substringAfter(":").trim().lowercase()
        if (bareAsset.length >= 2) out.add(bareAsset)

        EN_TOKEN_RE.findAll(cleanText.lowercase()).forEach { m ->
            val w = m.value
            if (w !in EN_STOP_WORDS && !w.all { it.isDigit() }) out.add(w)
        }
        TH_SEGMENT_RE.findAll(cleanText).forEach { m ->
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
