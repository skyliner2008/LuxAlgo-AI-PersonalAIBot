package com.personalaibot.trading.memory

actual object PlatformMemoryDb {
    private val core = linkedMapOf<String, String>()
    private val working = mutableListOf<WorkingMessageRow>()
    private val archival = mutableListOf<ArchivalFactRow>()
    private val nodes = mutableListOf<GraphNodeRow>()
    private val edges = mutableListOf<GraphEdgeRecord>()
    private val meta = mutableMapOf<String, String>()
    private var nextId = 1L

    actual fun upsertCoreMemory(key: String, value: String, updatedAt: Long) { core[key] = value }
    actual fun getCoreMemoryAll(): Map<String, String> = core.toMap()
    actual fun getCoreMemoryByKey(key: String): String? = core[key]

    actual fun insertWorkingMessage(role: String, content: String, modelUsed: String?, providerUsed: String?, timestamp: Long): Long {
        val id = nextId++
        working.add(WorkingMessageRow(id, role, content, modelUsed, providerUsed, timestamp))
        return id
    }
    actual fun getRecentWorkingMessages(limit: Int): List<WorkingMessageRow> = working.takeLast(limit)
    actual fun getOldestWorkingMessages(limit: Int): List<WorkingMessageRow> = working.take(limit)
    actual fun deleteWorkingMessagesByIds(ids: List<Long>) { working.removeAll { it.id in ids } }
    actual fun clearWorkingMessages() { working.clear() }
    actual fun countWorkingMessages(): Int = working.size

    actual fun insertArchivalFact(content: String, embeddingJson: String?, embeddingModel: String?, sourceRole: String, importance: Double, timestamp: Long): Long {
        val id = nextId++
        archival.add(ArchivalFactRow(id, content, embeddingJson, embeddingModel, sourceRole, importance, 0L, timestamp))
        return id
    }
    actual fun getTopArchivalFacts(limit: Int): List<ArchivalFactRow> =
        archival.filterNot { it.content.startsWith("Raw Transcript (pre-sleep):") }.sortedByDescending { it.importance }.take(limit)
    actual fun listArchivalFacts(rawPrefix: String, limit: Int): List<ArchivalFactRow> =
        archival.filterNot { it.content.startsWith(rawPrefix) }.sortedByDescending { it.timestamp }.take(limit)
    actual fun deleteArchivalFact(id: Long): Boolean = archival.removeAll { it.id == id }
    actual fun getArchivalInVectorSpace(vectorSpace: String): List<ArchivalFactRow> =
        archival.filter { it.embeddingModel == vectorSpace && it.embeddingJson != null }
    actual fun getArchivalNeedingEmbedding(targetVectorSpace: String, rawPrefix: String, limit: Int): List<ArchivalFactRow> =
        archival.filter { (it.embeddingModel != targetVectorSpace || it.embeddingJson == null) && !it.content.startsWith(rawPrefix) }.take(limit)
    actual fun updateArchivalEmbedding(id: Long, embeddingJson: String, embeddingModel: String) {
        val idx = archival.indexOfFirst { it.id == id }
        if (idx >= 0) archival[idx] = archival[idx].copy(embeddingJson = embeddingJson, embeddingModel = embeddingModel)
    }
    actual fun incrementArchivalAccess(id: Long) {
        val idx = archival.indexOfFirst { it.id == id }
        if (idx >= 0) archival[idx] = archival[idx].copy(accessCount = archival[idx].accessCount + 1)
    }
    actual fun countArchivalFacts(rawPrefix: String): Int = archival.count { !it.content.startsWith(rawPrefix) }
    actual fun countEmbeddedFactsInSpace(vectorSpace: String): Int = archival.count { it.embeddingModel == vectorSpace && it.embeddingJson != null }

    actual fun upsertKnowledgeNode(name: String, nodeType: String, weightDelta: Double, now: Long): Long {
        val clean = name.trim().lowercase()
        val idx = nodes.indexOfFirst { it.name == clean }
        return if (idx >= 0) {
            nodes[idx] = nodes[idx].copy(weight = nodes[idx].weight + weightDelta)
            nodes[idx].id
        } else {
            val id = nextId++
            nodes.add(GraphNodeRow(id, clean, nodeType, 1.0 + weightDelta.coerceAtLeast(0.0)))
            id
        }
    }
    actual fun getNodeByName(name: String): GraphNodeRow? = nodes.firstOrNull { it.name == name.trim().lowercase() }
    actual fun upsertKnowledgeEdge(sourceId: Long, targetId: Long, relation: String, weightDelta: Double, now: Long) {
        val s = nodes.firstOrNull { it.id == sourceId }?.name ?: return
        val t = nodes.firstOrNull { it.id == targetId }?.name ?: return
        val idx = edges.indexOfFirst { it.sourceName == s && it.targetName == t && it.relation == relation }
        if (idx >= 0) edges[idx] = edges[idx].copy(weight = edges[idx].weight + weightDelta)
        else edges.add(GraphEdgeRecord(nextId++, s, t, relation, 0.5 + weightDelta))
    }
    actual fun getEdgesForNode(nodeId: Long, limit: Int): List<GraphEdgeView> {
        val n = nodes.firstOrNull { it.id == nodeId }?.name ?: return emptyList()
        return edges.filter { it.sourceName == n || it.targetName == n }
            .sortedByDescending { it.weight }
            .take(limit)
            .map { GraphEdgeView(it.sourceName, it.targetName, it.relation, it.weight) }
    }
    actual fun listGraphEdges(limit: Int): List<GraphEdgeRecord> =
        edges.sortedWith(compareByDescending<GraphEdgeRecord> { it.weight }.thenByDescending { it.id }).take(limit)
    actual fun deleteGraphEdge(id: Long): Boolean = edges.removeAll { it.id == id }
    actual fun cleanupOrphanGraphEdges(): Int {
        val validNames = nodes.map { it.name.trim().lowercase() }.toSet()
        val before = edges.size
        edges.removeAll { e ->
            val s = e.sourceName.trim().lowercase()
            val t = e.targetName.trim().lowercase()
            s.isEmpty() || t.isEmpty() || s == t || s !in validNames || t !in validNames
        }
        return before - edges.size
    }
    actual fun pruneOldRawBackups(rawPrefix: String, maxKeep: Int): Int {
        val keep = maxKeep.coerceAtLeast(0)
        val staleIds = archival
            .filter { it.content.startsWith(rawPrefix) }
            .sortedWith(compareByDescending<ArchivalFactRow> { it.timestamp }.thenByDescending { it.id })
            .drop(keep)
            .map { it.id }
            .toSet()
        if (staleIds.isEmpty()) return 0
        val before = archival.size
        archival.removeAll { it.id in staleIds }
        return before - archival.size
    }
    actual fun compactDatabaseIfNeeded(minDeletedRows: Int): Boolean = false
    actual fun countGraphNodes(): Int = nodes.size
    actual fun countGraphEdges(): Int = edges.size
    actual fun putMeta(key: String, value: String) { meta[key] = value }
    actual fun getMeta(key: String): String? = meta[key]
}
