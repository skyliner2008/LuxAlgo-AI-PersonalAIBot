package com.personalaibot.trading.memory

import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase

/**
 * GraphRAG node/edge CRUD, retention pruning, VACUUM, and metadata helpers for Android SQLite.
 * Extracted from [PlatformMemoryDb] (Wave 95, Cycle 539) — zero caller/API drift.
 */
internal object MemoryDbGraphAndMeta {

    fun upsertKnowledgeNode(database: SQLiteDatabase?, name: String, nodeType: String, weightDelta: Double, now: Long): Long {
        val db = database ?: return -1L
        val clean = name.trim().lowercase()
        if (clean.length < 2) return -1L
        val existing = getNodeByName(db, clean)
        return if (existing != null) {
            db.execSQL(
                "UPDATE knowledge_nodes SET weight = weight + ?, updated_at = ? WHERE id = ?",
                arrayOf<Any>(weightDelta, now, existing.id),
            )
            existing.id
        } else {
            val cv = ContentValues().apply {
                put("name", clean)
                put("node_type", nodeType)
                put("weight", 1.0 + weightDelta.coerceAtLeast(0.0))
                put("created_at", now)
                put("updated_at", now)
            }
            db.insertWithOnConflict("knowledge_nodes", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            getNodeByName(db, clean)?.id ?: -1L
        }
    }

    fun getNodeByName(database: SQLiteDatabase?, name: String): GraphNodeRow? {
        val db = database ?: return null
        val clean = name.trim().lowercase()
        db.rawQuery(
            "SELECT id, name, node_type, weight FROM knowledge_nodes WHERE name = ? LIMIT 1",
            arrayOf(clean),
        ).use { c ->
            return if (c.moveToFirst()) {
                GraphNodeRow(c.getLong(0), c.getString(1), c.getString(2), c.getDouble(3))
            } else null
        }
    }

    fun upsertKnowledgeEdge(database: SQLiteDatabase?, sourceId: Long, targetId: Long, relation: String, weightDelta: Double, now: Long) {
        val db = database ?: return
        if (sourceId <= 0L || targetId <= 0L || sourceId == targetId) return
        val cleanRel = relation.trim().lowercase().ifEmpty { "related_to" }
        val cv = ContentValues().apply {
            put("source_id", sourceId)
            put("target_id", targetId)
            put("relation", cleanRel)
            put("weight", 0.5)
            put("created_at", now)
        }
        val inserted = db.insertWithOnConflict("knowledge_edges", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
        if (inserted == -1L) {
            db.execSQL(
                "UPDATE knowledge_edges SET weight = weight + ? WHERE source_id = ? AND target_id = ? AND relation = ?",
                arrayOf<Any>(weightDelta, sourceId, targetId, cleanRel),
            )
        }
    }

    fun getEdgesForNode(database: SQLiteDatabase?, nodeId: Long, limit: Int): List<GraphEdgeView> {
        val db = database ?: return emptyList()
        val out = mutableListOf<GraphEdgeView>()
        db.rawQuery(
            """
            SELECT s.name, t.name, e.relation, e.weight
            FROM knowledge_edges e
            JOIN knowledge_nodes s ON s.id = e.source_id
            JOIN knowledge_nodes t ON t.id = e.target_id
            WHERE e.source_id = ? OR e.target_id = ?
            ORDER BY e.weight DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(nodeId.toString(), nodeId.toString(), limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(GraphEdgeView(c.getString(0), c.getString(1), c.getString(2), c.getDouble(3)))
            }
        }
        return out
    }

    fun listGraphEdges(database: SQLiteDatabase?, limit: Int): List<GraphEdgeRecord> {
        val db = database ?: return emptyList()
        val out = mutableListOf<GraphEdgeRecord>()
        db.rawQuery(
            """
            SELECT e.id, s.name, t.name, e.relation, e.weight
            FROM knowledge_edges e
            JOIN knowledge_nodes s ON s.id = e.source_id
            JOIN knowledge_nodes t ON t.id = e.target_id
            ORDER BY e.weight DESC, e.id DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(GraphEdgeRecord(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getDouble(4)))
            }
        }
        return out
    }

    fun deleteGraphEdge(database: SQLiteDatabase?, id: Long): Boolean {
        val db = database ?: return false
        return db.delete("knowledge_edges", "id = ?", arrayOf(id.toString())) > 0
    }

    fun cleanupOrphanGraphEdges(database: SQLiteDatabase?): Int {
        val db = database ?: return 0
        return runCatching {
            db.delete(
                "knowledge_edges",
                "source_id = target_id OR source_id NOT IN (SELECT id FROM knowledge_nodes) OR target_id NOT IN (SELECT id FROM knowledge_nodes)",
                null,
            )
        }.getOrDefault(0)
    }

    fun pruneOldRawBackups(database: SQLiteDatabase?, rawPrefix: String, maxKeep: Int): Int {
        val db = database ?: return 0
        val keep = maxKeep.coerceAtLeast(0)
        val staleIds = mutableListOf<Long>()
        db.rawQuery(
            """
            SELECT id FROM archival_facts
            WHERE content LIKE ?
            ORDER BY timestamp DESC, id DESC
            LIMIT -1 OFFSET ?
            """.trimIndent(),
            arrayOf("$rawPrefix%", keep.toString()),
        ).use { c ->
            while (c.moveToNext()) staleIds.add(c.getLong(0))
        }
        if (staleIds.isEmpty()) return 0
        var deleted = 0
        staleIds.chunked(200).forEach { chunk ->
            val placeholders = chunk.joinToString(",") { "?" }
            deleted += db.delete("archival_facts", "id IN ($placeholders)", chunk.map { it.toString() }.toTypedArray())
        }
        return deleted
    }

    fun compactDatabaseIfNeeded(database: SQLiteDatabase?, minDeletedRows: Int): Boolean {
        if (minDeletedRows < 10) return false
        val db = database ?: return false
        if (db.inTransaction()) return false
        return runCatching {
            db.execSQL("VACUUM")
            true
        }.getOrDefault(false)
    }

    fun countGraphNodes(database: SQLiteDatabase?): Int {
        val db = database ?: return 0
        db.rawQuery("SELECT COUNT(*) FROM knowledge_nodes", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    fun countGraphEdges(database: SQLiteDatabase?): Int {
        val db = database ?: return 0
        db.rawQuery("SELECT COUNT(*) FROM knowledge_edges", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    fun putMeta(database: SQLiteDatabase?, key: String, value: String) {
        val db = database ?: return
        val cv = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        db.insertWithOnConflict("memory_meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getMeta(database: SQLiteDatabase?, key: String): String? {
        val db = database ?: return null
        db.rawQuery("SELECT value FROM memory_meta WHERE key = ?", arrayOf(key)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }
}
