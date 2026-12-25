package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GeminiVoiceCascadeHelperTest {

    @Test
    fun ordersCascadeWithCooldownSkipRecoveryAndSoonestFallback() {
        val t0 = 1_000_000L
        assertEquals(60_000L, GeminiVoiceCascadeHelper.cooldownMsForError("HTTP 429 RESOURCE_EXHAUSTED"))
        assertEquals(45_000L, GeminiVoiceCascadeHelper.cooldownMsForError("WebSocket timed out"))
        assertEquals(30_000L, GeminiVoiceCascadeHelper.cooldownMsForError("503 Service Unavailable"))
        assertEquals(300_000L, GeminiVoiceCascadeHelper.cooldownMsForError("404 NOT_FOUND"))
        assertEquals(0L, GeminiVoiceCascadeHelper.cooldownMsForError("socket reset"))

        var cooldowns = emptyMap<String, Long>()
        assertEquals(
            listOf("gemini-4-live", "gemini-live-1"),
            GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cooldowns, nowMs = t0),
        )

        // Primary hits 429 -> fallback moves to front
        cooldowns = GeminiVoiceCascadeHelper.recordFailure(cooldowns, "gemini-4-live", "429 quota", t0)
        assertEquals(
            listOf("gemini-live-1", "gemini-4-live"),
            GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cooldowns, nowMs = t0 + 10_000L),
        )

        // Both cooling down -> soonest expiry goes first (never deadlocks)
        cooldowns = GeminiVoiceCascadeHelper.recordFailure(cooldowns, "gemini-live-1", "404 not found", t0 + 10_000L)
        assertEquals(
            "gemini-4-live",
            GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cooldowns, nowMs = t0 + 20_000L).first(),
        )

        // After 60s expiry or recordSuccess, primary is immediately healthy again
        assertEquals(
            "gemini-4-live",
            GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cooldowns, nowMs = t0 + 61_000L).first(),
        )
        cooldowns = GeminiVoiceCascadeHelper.recordSuccess(cooldowns, "gemini-4-live")
        assertFalse("gemini-4-live" in cooldowns)
    }

    @Test
    fun audioDrainStateMachinePreventsMidSentenceCutoffAndRespectsStop() {
        var st = AudioDrainState()
        assertEquals(15_000L, st.receiveTimeoutMs())
        assertFalse(st.shouldHardwareDrain())

        st = st.onAudioChunk().onAudioChunk()
        assertEquals(10_000L, st.receiveTimeoutMs())
        assertFalse(st.shouldFinishLoop())

        // generationComplete alone must NOT terminate stream before turnComplete!
        st = st.onGenerationComplete()
        assertFalse(st.shouldFinishLoop(), "Must keep draining trailing PCM frames after generationComplete")
        assertEquals(2_500L, st.receiveTimeoutMs())
        assertTrue(st.shouldHardwareDrain())

        st = st.onTurnComplete()
        assertTrue(st.shouldFinishLoop(), "Cleanly finish after turnComplete when audio chunks played")
        assertTrue(st.shouldHardwareDrain())

        // Explicit user stop bypasses hardware drain for instant mute (<20ms)
        st = st.onUserStop()
        assertFalse(st.shouldHardwareDrain())

        // Silent tiny PCM chunks filtered safely
        assertTrue(GeminiVoiceCascadeHelper.isSilentTinyChunk(ByteArray(0)))
        assertTrue(GeminiVoiceCascadeHelper.isSilentTinyChunk(byteArrayOf(0, 0, 0, 0)))
        assertFalse(GeminiVoiceCascadeHelper.isSilentTinyChunk(byteArrayOf(12, 0, 0, 0)))

        // 5-language voice error messages non-blank
        for (lang in AppLang.entries) {
            assertTrue(GeminiVoiceCascadeHelper.noApiKeyMessage(lang, isLiveCall = true).isNotBlank())
            assertTrue(GeminiVoiceCascadeHelper.noApiKeyMessage(lang, isLiveCall = false).isNotBlank())
            assertTrue(GeminiVoiceCascadeHelper.micDeniedMessage(lang).isNotBlank())
            assertTrue(GeminiVoiceCascadeHelper.speakerInitFailMessage(lang).isNotBlank())
            assertTrue(GeminiVoiceCascadeHelper.readAloudFailedMessage(lang, "err").isNotBlank())
            assertTrue(GeminiVoiceCascadeHelper.liveConnectFailedMessage(lang, "err").isNotBlank())
        }
    }
}
