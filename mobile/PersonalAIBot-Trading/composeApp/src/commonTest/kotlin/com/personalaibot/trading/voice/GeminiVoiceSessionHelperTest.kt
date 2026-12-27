package com.personalaibot.trading.voice

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GeminiVoiceSessionHelperTest {

    @Test
    fun mergeTranscriptChunkAvoidsCumulativeAndOverlapDuplication() {
        assertEquals("Hello world", GeminiVoiceSessionHelper.mergeTranscriptChunk("", "Hello world"))
        assertEquals("Hello world!", GeminiVoiceSessionHelper.mergeTranscriptChunk("Hello", "Hello world!"))
        assertEquals("BTC breakout above 95k", GeminiVoiceSessionHelper.mergeTranscriptChunk("BTC breakout above 95k", "above 95k"))
        assertEquals(
            "ทองคำมีแนวรับสำคัญที่ 2650",
            GeminiVoiceSessionHelper.mergeTranscriptChunk("ทองคำมีแนวรับ", "แนวรับสำคัญที่ 2650"),
        )
        assertEquals("AB CD", GeminiVoiceSessionHelper.mergeTranscriptChunk("AB", " CD"))
    }

    @Test
    fun shouldReconnectHandlesGoAwayAndTransientSocketDrops() {
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = true, stopping = false, attemptsUsed = 0, closeCode = 1000))
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = false, stopping = false, attemptsUsed = 0, closeCode = 1006))
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = false, stopping = false, attemptsUsed = 1, closeCode = 1011))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = false, stopping = false, attemptsUsed = 0, closeCode = 1000))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = true, stopping = true, attemptsUsed = 0, closeCode = 1006))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(reconnectRequested = true, stopping = false, attemptsUsed = 2, closeCode = 1006))
        assertEquals(400L, GeminiVoiceSessionHelper.reconnectBackoffMs(0))
        assertEquals(900L, GeminiVoiceSessionHelper.reconnectBackoffMs(1))
    }

    @Test
    fun silentTinyChunkFiltersOnlyTinyZeroPadding() {
        assertTrue(GeminiVoiceSessionHelper.isSilentTinyChunk(ByteArray(0)))
        assertTrue(GeminiVoiceSessionHelper.isSilentTinyChunk(byteArrayOf(0, 0, 0, 0)))
        assertFalse(GeminiVoiceSessionHelper.isSilentTinyChunk(byteArrayOf(0, 1, 0, 0)))
        assertFalse(GeminiVoiceSessionHelper.isSilentTinyChunk(ByteArray(8)))
    }
}
