package com.personalaibot.trading.memory

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags

private class TradingMemorySqliteHelper(context: Context) :
    SQLiteOpenHelper(context.applicationContext, "personalaibot_memory.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS core_memory (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS working_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model_used TEXT,
                provider_used TEXT,
                timestamp INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_working_ts ON working_messages(timestamp)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS archival_facts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                embedding_json TEXT,
                embedding_model TEXT,
                source_role TEXT NOT NULL,
                importance REAL NOT NULL,
                access_count INTEGER NOT NULL DEFAULT 0,
                timestamp INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_archival_space ON archival_facts(embedding_model)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS knowledge_nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                node_type TEXT NOT NULL,
                weight REAL NOT NULL DEFAULT 1.0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS knowledge_edges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_id INTEGER NOT NULL,
                target_id INTEGER NOT NULL,
                relation TEXT NOT NULL,
                weight REAL NOT NULL DEFAULT 1.0,
                created_at INTEGER NOT NULL,
                UNIQUE(source_id, target_id, relation)
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_edges_src ON knowledge_edges(source_id)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_edges_tgt ON knowledge_edges(target_id)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS memory_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """.trimIndent(),
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
}

actual object PlatformMemoryDb {
    @Volatile
    private var helper: TradingMemorySqliteHelper? = null

    fun init(context: Context) {
        if (helper == null) {
            synchronized(this) {
                if (helper == null) {
                    helper = TradingMemorySqliteHelper(context)
                    AppLog.i(LogTags.MEMORY, "SQLite 5-Layer Memory DB initialized (personalaibot_memory.db)")
                }
            }
        }
    }

    private fun db(): SQLiteDatabase? = helper?.writableDatabase

    actual fun upsertCoreMemory(key: String, value: String, updatedAt: Long) {
        val database = db() ?: return
        val cv = ContentValues().apply {
            put("key", key)
            put("value", value)
            put("updated_at", updatedAt)
        }
        database.insertWithOnConflict("core_memory", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    actual fun getCoreMemoryAll(): Map<String, String> {
        val database = db() ?: return emptyMap()
        val out = linkedMapOf<String, String>()
        database.rawQuery("SELECT key, value FROM core_memory ORDER BY key ASC", null).use { c ->
            while (c.moveToNext()) out[c.getString(0)] = c.getString(1)
        }
        return out
    }

    actual fun getCoreMemoryByKey(key: String): String? {
        val database = db() ?: return null
        database.rawQuery("SELECT value FROM core_memory WHERE key = ?", arrayOf(key)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    actual fun insertWorkingMessage(
        role: String,
        content: String,
        modelUsed: String?,
        providerUsed: String?,
        timestamp: Long,
    ): Long {
        val database = db() ?: return -1L
        val cv = ContentValues().apply {
            put("role", role)
            put("content", content)
            put("model_used", modelUsed)
            put("provider_used", providerUsed)
            put("timestamp", timestamp)
        }
        return database.insert("working_messages", null, cv)
    }

    actual fun getRecentWorkingMessages(limit: Int): List<WorkingMessageRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<WorkingMessageRow>()
        database.rawQuery(
            "SELECT id, role, content, model_used, provider_used, timestamp FROM working_messages ORDER BY id DESC LIMIT ?",
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    WorkingMessageRow(
                        id = c.getLong(0),
                        role = c.getString(1),
                        content = c.getString(2),
                        modelUsed = if (c.isNull(3)) null else c.getString(3),
                        providerUsed = if (c.isNull(4)) null else c.getString(4),
                        timestamp = c.getLong(5),
                    ),
                )
            }
        }
        return out.asReversed()
    }

    actual fun getOldestWorkingMessages(limit: Int): List<WorkingMessageRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<WorkingMessageRow>()
        database.rawQuery(
            "SELECT id, role, content, model_used, provider_used, timestamp FROM working_messages ORDER BY id ASC LIMIT ?",
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    WorkingMessageRow(
                        id = c.getLong(0),
                        role = c.getString(1),
                        content = c.getString(2),
                        modelUsed = if (c.isNull(3)) null else c.getString(3),
                        providerUsed = if (c.isNull(4)) null else c.getString(4),
                        timestamp = c.getLong(5),
                    ),
                )
            }
        }
        return out
    }

    actual fun deleteWorkingMessagesByIds(ids: List<Long>) {
        val database = db() ?: return
        if (ids.isEmpty()) return
        val placeholders = ids.joinToString(",") { "?" }
        database.execSQL("DELETE FROM working_messages WHERE id IN ($placeholders)", ids.map { it.toString() }.toTypedArray())
    }

    actual fun clearWorkingMessages() {
        db()?.execSQL("DELETE FROM working_messages")
    }

    actual fun countWorkingMessages(): Int {
        val database = db() ?: return 0
        database.rawQuery("SELECT COUNT(*) FROM working_messages", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    actual fun insertArchivalFact(
        content: String,
        embeddingJson: String?,
        embeddingModel: String?,
        sourceRole: String,
        importance: Double,
        timestamp: Long,
    ): Long {
        val database = db() ?: return -1L
        val cv = ContentValues().apply {
            put("content", content)
            put("embedding_json", embeddingJson)
            put("embedding_model", embeddingModel)
            put("source_role", sourceRole)
            put("importance", importance)
            put("access_count", 0)
            put("timestamp", timestamp)
        }
        return database.insert("archival_facts", null, cv)
    }

    actual fun getTopArchivalFacts(limit: Int): List<ArchivalFactRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<ArchivalFactRow>()
        database.rawQuery(
            """
            SELECT id, content, embedding_json, embedding_model, source_role, importance, access_count, timestamp
            FROM archival_facts
            WHERE content NOT LIKE 'Raw Transcript (pre-sleep):%'
            ORDER BY importance DESC, timestamp DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) out.add(readArchivalRow(c))
        }
        return out
    }

    actual fun listArchivalFacts(rawPrefix: String, limit: Int): List<ArchivalFactRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<ArchivalFactRow>()
        database.rawQuery(
            """
            SELECT id, content, embedding_json, embedding_model, source_role, importance, access_count, timestamp
            FROM archival_facts
            WHERE content NOT LIKE ?
            ORDER BY timestamp DESC, importance DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf("$rawPrefix%", limit.toString()),
        ).use { c ->
            while (c.moveToNext()) out.add(readArchivalRow(c))
        }
        return out
    }

    actual fun deleteArchivalFact(id: Long): Boolean {
        val database = db() ?: return false
        return database.delete("archival_facts", "id = ?", arrayOf(id.toString())) > 0
    }

    actual fun getArchivalInVectorSpace(vectorSpace: String): List<ArchivalFactRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<ArchivalFactRow>()
        database.rawQuery(
            """
            SELECT id, content, embedding_json, embedding_model, source_role, importance, access_count, timestamp
            FROM archival_facts
            WHERE embedding_model = ? AND embedding_json IS NOT NULL
              AND content NOT LIKE 'Raw Transcript (pre-sleep):%'
            ORDER BY importance DESC, timestamp DESC
            LIMIT 400
            """.trimIndent(),
            arrayOf(vectorSpace),
        ).use { c ->
            while (c.moveToNext()) out.add(readArchivalRow(c))
        }
        return out
    }

    actual fun getArchivalNeedingEmbedding(targetVectorSpace: String, rawPrefix: String, limit: Int): List<ArchivalFactRow> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<ArchivalFactRow>()
        database.rawQuery(
            """
            SELECT id, content, embedding_json, embedding_model, source_role, importance, access_count, timestamp
            FROM archival_facts
            WHERE (embedding_model IS NULL OR embedding_model != ? OR embedding_json IS NULL)
              AND content NOT LIKE ?
            ORDER BY importance DESC, timestamp DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(targetVectorSpace, "$rawPrefix%", limit.toString()),
        ).use { c ->
            while (c.moveToNext()) out.add(readArchivalRow(c))
        }
        return out
    }

    actual fun updateArchivalEmbedding(id: Long, embeddingJson: String, embeddingModel: String) {
        val database = db() ?: return
        val cv = ContentValues().apply {
            put("embedding_json", embeddingJson)
            put("embedding_model", embeddingModel)
        }
        database.update("archival_facts", cv, "id = ?", arrayOf(id.toString()))
    }

    actual fun incrementArchivalAccess(id: Long) {
        db()?.execSQL("UPDATE archival_facts SET access_count = access_count + 1 WHERE id = ?", arrayOf(id))
    }

    actual fun countArchivalFacts(rawPrefix: String): Int {
        val database = db() ?: return 0
        database.rawQuery(
            "SELECT COUNT(*) FROM archival_facts WHERE content NOT LIKE ?",
            arrayOf("$rawPrefix%"),
        ).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    actual fun countEmbeddedFactsInSpace(vectorSpace: String): Int {
        val database = db() ?: return 0
        database.rawQuery(
            "SELECT COUNT(*) FROM archival_facts WHERE embedding_model = ? AND embedding_json IS NOT NULL",
            arrayOf(vectorSpace),
        ).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    actual fun upsertKnowledgeNode(name: String, nodeType: String, weightDelta: Double, now: Long): Long {
        val database = db() ?: return -1L
        val clean = name.trim().lowercase()
        if (clean.length < 2) return -1L
        val existing = getNodeByName(clean)
        return if (existing != null) {
            database.execSQL(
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
            database.insertWithOnConflict("knowledge_nodes", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            getNodeByName(clean)?.id ?: -1L
        }
    }

    actual fun getNodeByName(name: String): GraphNodeRow? {
        val database = db() ?: return null
        val clean = name.trim().lowercase()
        database.rawQuery(
            "SELECT id, name, node_type, weight FROM knowledge_nodes WHERE name = ? LIMIT 1",
            arrayOf(clean),
        ).use { c ->
            return if (c.moveToFirst()) {
                GraphNodeRow(c.getLong(0), c.getString(1), c.getString(2), c.getDouble(3))
            } else null
        }
    }

    actual fun upsertKnowledgeEdge(sourceId: Long, targetId: Long, relation: String, weightDelta: Double, now: Long) {
        val database = db() ?: return
        if (sourceId <= 0L || targetId <= 0L || sourceId == targetId) return
        val cleanRel = relation.trim().lowercase().ifEmpty { "related_to" }
        val cv = ContentValues().apply {
            put("source_id", sourceId)
            put("target_id", targetId)
            put("relation", cleanRel)
            put("weight", 0.5)
            put("created_at", now)
        }
        val inserted = database.insertWithOnConflict("knowledge_edges", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
        if (inserted == -1L) {
            database.execSQL(
                "UPDATE knowledge_edges SET weight = weight + ? WHERE source_id = ? AND target_id = ? AND relation = ?",
                arrayOf<Any>(weightDelta, sourceId, targetId, cleanRel),
            )
        }
    }

    actual fun getEdgesForNode(nodeId: Long, limit: Int): List<GraphEdgeView> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<GraphEdgeView>()
        database.rawQuery(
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

    actual fun listGraphEdges(limit: Int): List<GraphEdgeRecord> {
        val database = db() ?: return emptyList()
        val out = mutableListOf<GraphEdgeRecord>()
        database.rawQuery(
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

    actual fun deleteGraphEdge(id: Long): Boolean {
        val database = db() ?: return false
        return database.delete("knowledge_edges", "id = ?", arrayOf(id.toString())) > 0
    }

    /** Deletes self-loop edges and invisible INNER-JOIN orphans whose node IDs no longer exist. */
    actual fun cleanupOrphanGraphEdges(): Int {
        val database = db() ?: return 0
        return runCatching {
            database.delete(
                "knowledge_edges",
                "source_id = target_id OR source_id NOT IN (SELECT id FROM knowledge_nodes) OR target_id NOT IN (SELECT id FROM knowledge_nodes)",
                null,
            )
        }.getOrDefault(0)
    }

    /** Retains only the newest [maxKeep] pre-sleep raw transcript backups so SQLite stays bounded. */
    actual fun pruneOldRawBackups(rawPrefix: String, maxKeep: Int): Int {
        val database = db() ?: return 0
        val keep = maxKeep.coerceAtLeast(0)
        val staleIds = mutableListOf<Long>()
        database.rawQuery(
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
            deleted += database.delete("archival_facts", "id IN ($placeholders)", chunk.map { it.toString() }.toTypedArray())
        }
        return deleted
    }

    /** Runs SQLite VACUUM only when enough rows were deleted to reclaim meaningful flash space. */
    actual fun compactDatabaseIfNeeded(minDeletedRows: Int): Boolean {
        if (minDeletedRows < 10) return false
        val database = db() ?: return false
        if (database.inTransaction()) return false
        return runCatching {
            database.execSQL("VACUUM")
            true
        }.getOrDefault(false)
    }

    actual fun countGraphNodes(): Int {
        val database = db() ?: return 0
        database.rawQuery("SELECT COUNT(*) FROM knowledge_nodes", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    actual fun countGraphEdges(): Int {
        val database = db() ?: return 0
        database.rawQuery("SELECT COUNT(*) FROM knowledge_edges", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    actual fun putMeta(key: String, value: String) {
        val database = db() ?: return
        val cv = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        database.insertWithOnConflict("memory_meta", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    actual fun getMeta(key: String): String? {
        val database = db() ?: return null
        database.rawQuery("SELECT value FROM memory_meta WHERE key = ?", arrayOf(key)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    private fun readArchivalRow(c: android.database.Cursor): ArchivalFactRow = ArchivalFactRow(
        id = c.getLong(0),
        content = c.getString(1),
        embeddingJson = if (c.isNull(2)) null else c.getString(2),
        embeddingModel = if (c.isNull(3)) null else c.getString(3),
        sourceRole = c.getString(4),
        importance = c.getDouble(5),
        accessCount = c.getLong(6),
        timestamp = c.getLong(7),
    )
}
