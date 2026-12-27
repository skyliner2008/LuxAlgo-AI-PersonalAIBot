package com.personalaibot.trading.memory

import kotlinx.serialization.Serializable

@Serializable
data class WorkingMessageRow(
    val id: Long,
    val role: String,
    val content: String,
    val modelUsed: String? = null,
    val providerUsed: String? = null,
    val timestamp: Long,
)

@Serializable
data class ArchivalFactRow(
    val id: Long,
    val content: String,
    val embeddingJson: String? = null,
    val embeddingModel: String? = null,
    val sourceRole: String = "system",
    val importance: Double = 0.5,
    val accessCount: Long = 0L,
    val timestamp: Long = 0L,
)

@Serializable
data class GraphNodeRow(
    val id: Long,
    val name: String,
    val nodeType: String,
    val weight: Double,
)

@Serializable
data class GraphEdgeView(
    val sourceName: String,
    val targetName: String,
    val relation: String,
    val weight: Double,
)

@Serializable
data class GraphEdgeRecord(
    val id: Long,
    val sourceName: String,
    val targetName: String,
    val relation: String,
    val weight: Double,
)

@Serializable
data class MemoryStatsSnapshot(
    val coreCount: Int = 0,
    val workingCount: Int = 0,
    val archivalCount: Int = 0,
    val embeddedCount: Int = 0,
    val graphNodesCount: Int = 0,
    val graphEdgesCount: Int = 0,
    val activeVectorSpace: String = "none",
    val lastSleepCycleAt: Long = 0L,
    val totalSleepCycles: Int = 0,
)

/**
 * Multiplatform SQLite persistence layer for the 5-Layer Memory Engine.
 * Android implementation uses real `SQLiteOpenHelper` (`personalaibot_memory.db`).
 */
expect object PlatformMemoryDb {
    // Layer 1: Core Memory
    fun upsertCoreMemory(key: String, value: String, updatedAt: Long)
    fun getCoreMemoryAll(): Map<String, String>
    fun getCoreMemoryByKey(key: String): String?

    // Layer 2: Working Memory
    fun insertWorkingMessage(role: String, content: String, modelUsed: String?, providerUsed: String?, timestamp: Long): Long
    fun getRecentWorkingMessages(limit: Int): List<WorkingMessageRow>
    fun getOldestWorkingMessages(limit: Int): List<WorkingMessageRow>
    fun deleteWorkingMessagesByIds(ids: List<Long>)
    fun clearWorkingMessages()
    fun countWorkingMessages(): Int

    // Layer 3: Archival Memory (Vector Space Isolated)
    fun insertArchivalFact(
        content: String,
        embeddingJson: String?,
        embeddingModel: String?,
        sourceRole: String,
        importance: Double,
        timestamp: Long,
    ): Long
    fun getTopArchivalFacts(limit: Int): List<ArchivalFactRow>
    fun listArchivalFacts(rawPrefix: String, limit: Int): List<ArchivalFactRow>
    fun deleteArchivalFact(id: Long): Boolean
    fun getArchivalInVectorSpace(vectorSpace: String): List<ArchivalFactRow>
    fun getArchivalNeedingEmbedding(targetVectorSpace: String, rawPrefix: String, limit: Int): List<ArchivalFactRow>
    fun updateArchivalEmbedding(id: Long, embeddingJson: String, embeddingModel: String)
    fun incrementArchivalAccess(id: Long)
    fun countArchivalFacts(rawPrefix: String): Int
    fun countEmbeddedFactsInSpace(vectorSpace: String): Int

    // Layer 4: GraphRAG Knowledge Graph
    fun upsertKnowledgeNode(name: String, nodeType: String, weightDelta: Double, now: Long): Long
    fun getNodeByName(name: String): GraphNodeRow?
    fun upsertKnowledgeEdge(sourceId: Long, targetId: Long, relation: String, weightDelta: Double, now: Long)
    fun getEdgesForNode(nodeId: Long, limit: Int): List<GraphEdgeView>
    fun listGraphEdges(limit: Int): List<GraphEdgeRecord>
    fun deleteGraphEdge(id: Long): Boolean
    fun cleanupOrphanGraphEdges(): Int
    fun pruneOldRawBackups(rawPrefix: String, maxKeep: Int): Int
    fun compactDatabaseIfNeeded(minDeletedRows: Int = 10): Boolean
    fun countGraphNodes(): Int
    fun countGraphEdges(): Int

    // Layer 5: Meta / Sleep Cycle
    fun putMeta(key: String, value: String)
    fun getMeta(key: String): String?
}
