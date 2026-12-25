package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistNotesHelperTest {

    @Test
    fun roundTripsJsonAndRecoversFromCorruptInput() {
        var map = WatchlistNotesHelper.upsertNote(
            existing = emptyMap(),
            symbol = " btcUsdt ",
            tags = listOf("#SMC", "smc", "Breakout"),
            note = "  Watch London sweep  ",
            nowMs = 1_000L,
        )
        map = WatchlistNotesHelper.upsertNote(
            existing = map,
            symbol = "FX:EURUSD",
            tags = listOf("Range"),
            note = "",
            nowMs = 2_000L,
        )
        val encoded = WatchlistNotesHelper.encodeNotes(map)
        val decoded = WatchlistNotesHelper.decodeNotes(encoded)
        assertEquals(2, WatchlistNotesHelper.countAnnotatedSymbols(decoded))
        assertEquals(listOf("SMC", "Breakout"), decoded["BTCUSDT"]?.tags)
        assertEquals("Watch London sweep", decoded["BTCUSDT"]?.note)
        assertEquals(listOf("Range"), decoded["FX:EURUSD"]?.tags)

        assertTrue(WatchlistNotesHelper.decodeNotes("{not-valid-json").isEmpty())
        assertTrue(WatchlistNotesHelper.decodeNotes("   ").isEmpty())
        assertTrue(WatchlistNotesHelper.decodeNotes(null).isEmpty())
    }

    @Test
    fun normalizesUpsertsRemovesEmptyAndEnforcesCaps() {
        val longNote = "x".repeat(WatchlistNotesHelper.MAX_NOTE_LEN + 40)
        val manyTags = listOf("T1", "T2", "T3", "T4", "T5", "T6")
        var map = WatchlistNotesHelper.upsertNote(emptyMap(), "NVDA", manyTags, longNote, nowMs = 500L)
        assertEquals(WatchlistNotesHelper.MAX_TAGS_PER_SYMBOL, map["NVDA"]?.tags?.size)
        assertEquals(WatchlistNotesHelper.MAX_NOTE_LEN, map["NVDA"]?.note?.length)

        // Clearing both tags and note removes the symbol cleanly
        map = WatchlistNotesHelper.upsertNote(map, "NVDA", emptyList(), "   ", nowMs = 600L)
        assertFalse(map.containsKey("NVDA"))
        assertEquals(0, WatchlistNotesHelper.countAnnotatedSymbols(map))

        // Symbol cap keeps newest entries
        var big: Map<String, WatchlistSymbolNote> = emptyMap()
        for (i in 1..WatchlistNotesHelper.MAX_SYMBOLS + 5) {
            big = WatchlistNotesHelper.upsertNote(big, "SYM$i", listOf("Watch"), "", nowMs = i.toLong())
        }
        assertEquals(WatchlistNotesHelper.MAX_SYMBOLS, big.size)
        assertFalse(big.containsKey("SYM1"))
        assertTrue(big.containsKey("SYM${WatchlistNotesHelper.MAX_SYMBOLS + 5}"))
    }

    @Test
    fun togglesTagsCaseInsensitivelyAndFormatsSnippetsAndLabels() {
        val added = WatchlistNotesHelper.toggleTag(listOf("SMC"), "#Breakout")
        assertEquals(listOf("SMC", "Breakout"), added)
        val removed = WatchlistNotesHelper.toggleTag(added, "smc")
        assertEquals(listOf("Breakout"), removed)
        val full = listOf("A", "B", "C", "D")
        assertEquals(full, WatchlistNotesHelper.toggleTag(full, "E"))

        assertEquals("Short", WatchlistNotesHelper.noteSnippet(WatchlistSymbolNote(note = "Short"), 10))
        assertEquals("Very long…", WatchlistNotesHelper.noteSnippet(WatchlistSymbolNote(note = "Very long note here"), 10))
        assertNull(WatchlistNotesHelper.noteSnippet(WatchlistSymbolNote(note = "   ")))

        for (lang in AppLang.entries) {
            assertTrue(WatchlistNotesHelper.editNoteCd(lang).isNotBlank())
        }
    }
}
