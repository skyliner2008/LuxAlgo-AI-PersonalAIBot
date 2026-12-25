package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json

@Serializable
data class WatchlistSymbolNote(
    val tags: List<String> = emptyList(),
    val note: String = "",
    val updatedAtMs: Long = 0L,
)

/**
 * Pure KMP helper persisting bounded per-symbol setup tags & quick notes via LocalPrefs JSON.
 */
object WatchlistNotesHelper {
    const val PREF_KEY_NOTES = "watchlist_notes_v1"
    const val MAX_TAGS_PER_SYMBOL = 4
    const val MAX_TAG_LEN = 16
    const val MAX_NOTE_LEN = 120
    const val MAX_SYMBOLS = 64

    val PRESET_TAGS: List<String> = listOf("SMC", "Sweep", "Breakout", "Range", "News", "Watch")

    private val codec = Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
    }
    private val mapSerializer = MapSerializer(String.serializer(), WatchlistSymbolNote.serializer())

    fun normalizeSymbolKey(symbol: String): String = symbol.trim().uppercase()

    fun normalizeTag(raw: String): String {
        val cleaned = raw
            .trim()
            .trimStart('#')
            .replace(Regex("\\s+"), " ")
            .trim()
        return if (cleaned.length > MAX_TAG_LEN) cleaned.take(MAX_TAG_LEN).trimEnd() else cleaned
    }

    fun normalizeTags(tags: List<String>): List<String> {
        val seen = HashSet<String>()
        val out = ArrayList<String>(MAX_TAGS_PER_SYMBOL)
        for (raw in tags) {
            val clean = normalizeTag(raw)
            if (clean.isEmpty()) continue
            val lower = clean.lowercase()
            if (!seen.add(lower)) continue
            out.add(clean)
            if (out.size >= MAX_TAGS_PER_SYMBOL) break
        }
        return out
    }

    fun toggleTag(existing: List<String>, rawTag: String): List<String> {
        val clean = normalizeTag(rawTag)
        val current = normalizeTags(existing)
        if (clean.isEmpty()) return current
        val key = clean.lowercase()
        return if (current.any { it.lowercase() == key }) {
            current.filterNot { it.lowercase() == key }
        } else if (current.size >= MAX_TAGS_PER_SYMBOL) {
            current
        } else {
            current + clean
        }
    }

    fun upsertNote(
        existing: Map<String, WatchlistSymbolNote>,
        symbol: String,
        tags: List<String>,
        note: String,
        nowMs: Long = 0L,
    ): Map<String, WatchlistSymbolNote> {
        val key = normalizeSymbolKey(symbol)
        if (key.isEmpty()) return existing
        val cleanTags = normalizeTags(tags)
        val cleanNote = note.trim().take(MAX_NOTE_LEN)
        val mutable = LinkedHashMap<String, WatchlistSymbolNote>()
        for ((k, v) in existing) {
            val nk = normalizeSymbolKey(k)
            if (nk.isNotEmpty() && nk != key) {
                val nt = normalizeTags(v.tags)
                val nn = v.note.trim().take(MAX_NOTE_LEN)
                if (nt.isNotEmpty() || nn.isNotEmpty()) {
                    mutable[nk] = WatchlistSymbolNote(tags = nt, note = nn, updatedAtMs = v.updatedAtMs)
                }
            }
        }
        if (cleanTags.isNotEmpty() || cleanNote.isNotEmpty()) {
            mutable[key] = WatchlistSymbolNote(
                tags = cleanTags,
                note = cleanNote,
                updatedAtMs = nowMs.coerceAtLeast(0L),
            )
        }
        if (mutable.size <= MAX_SYMBOLS) return mutable
        return mutable.entries
            .sortedByDescending { it.value.updatedAtMs }
            .take(MAX_SYMBOLS)
            .associate { it.key to it.value }
    }

    fun decodeNotes(raw: String?): Map<String, WatchlistSymbolNote> {
        if (raw.isNullOrBlank()) return emptyMap()
        return try {
            val decoded = codec.decodeFromString(mapSerializer, raw)
            var cleaned: Map<String, WatchlistSymbolNote> = emptyMap()
            for ((k, v) in decoded) {
                cleaned = upsertNote(cleaned, k, v.tags, v.note, v.updatedAtMs)
            }
            cleaned
        } catch (_: Throwable) {
            emptyMap()
        }
    }

    fun encodeNotes(notes: Map<String, WatchlistSymbolNote>): String {
        val filtered = LinkedHashMap<String, WatchlistSymbolNote>()
        for ((k, v) in notes) {
            val nk = normalizeSymbolKey(k)
            val nt = normalizeTags(v.tags)
            val nn = v.note.trim().take(MAX_NOTE_LEN)
            if (nk.isNotEmpty() && (nt.isNotEmpty() || nn.isNotEmpty())) {
                filtered[nk] = WatchlistSymbolNote(tags = nt, note = nn, updatedAtMs = v.updatedAtMs)
            }
        }
        val capped = if (filtered.size > MAX_SYMBOLS) {
            filtered.entries.sortedByDescending { it.value.updatedAtMs }.take(MAX_SYMBOLS).associate { it.key to it.value }
        } else {
            filtered
        }
        return codec.encodeToString(mapSerializer, capped)
    }

    fun countAnnotatedSymbols(notes: Map<String, WatchlistSymbolNote>): Int =
        notes.values.count { it.tags.isNotEmpty() || it.note.isNotBlank() }

    fun noteSnippet(entry: WatchlistSymbolNote?, maxChars: Int = 22): String? {
        val raw = entry?.note?.trim().orEmpty()
        if (raw.isEmpty()) return null
        return if (raw.length > maxChars) raw.take(maxChars - 1).trimEnd() + "…" else raw
    }

    fun editNoteCd(lang: AppLang): String = when (lang) {
        AppLang.TH -> "แก้ไขแท็ก/โน้ต"
        AppLang.EN -> "Edit setup tags & note"
        AppLang.ZH -> "编辑标签/备注"
        AppLang.VI -> "Sửa thẻ/ghi chú"
        AppLang.ID -> "Edit tag/catatan"
    }
}
