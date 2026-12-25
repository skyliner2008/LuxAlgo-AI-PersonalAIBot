package com.personalaibot.trading.voice

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class VoiceAutoReadHelperTest {

    @Test
    fun prefEncodingAndCorruptFallback() {
        assertFalse(VoiceAutoReadHelper.decodeAutoReadPref(null))
        assertFalse(VoiceAutoReadHelper.decodeAutoReadPref(""))
        assertFalse(VoiceAutoReadHelper.decodeAutoReadPref("corrupt"))
        assertFalse(VoiceAutoReadHelper.decodeAutoReadPref("false"))
        assertTrue(VoiceAutoReadHelper.decodeAutoReadPref("true"))
        assertTrue(VoiceAutoReadHelper.decodeAutoReadPref("TRUE"))
        assertTrue(VoiceAutoReadHelper.decodeAutoReadPref("1"))
        assertEquals("true", VoiceAutoReadHelper.encodeAutoReadPref(true))
        assertEquals("false", VoiceAutoReadHelper.encodeAutoReadPref(false))
    }

    @Test
    fun quotaSafeAutoReadGatingBlocksAllUnsafeCases() {
        // Happy path
        assertTrue(
            VoiceAutoReadHelper.shouldAutoReadReply(
                autoReadEnabled = true,
                hasApiKey = true,
                voiceLiveActive = false,
                providerUsed = "gemini-auto",
                replyContent = "Gold bullish above 2650.",
                usedTpm = 20_000,
                limitTpm = 65_000,
            ),
        )
        // Disabled
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(false, true, false, "gemini-auto", "ok", 1_000, 65_000))
        // Offline / missing key
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(true, false, false, "gemini-auto", "ok", 1_000, 65_000))
        // Active live voice call
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(true, true, true, "gemini-auto", "ok", 1_000, 65_000))
        // Local fallback reply
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(true, true, false, "local-quant", "ok", 1_000, 65_000))
        // Blank reply
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(true, true, false, "gemini-auto", "   ", 1_000, 65_000))
        // TPM >= 75% quota guard
        assertTrue(VoiceAutoReadHelper.isAutoReadQuotaGuarded(48_750, 65_000))
        assertFalse(VoiceAutoReadHelper.shouldAutoReadReply(true, true, false, "gemini-auto", "ok", 48_750, 65_000))
        assertTrue(VoiceAutoReadHelper.isAutoReadQuotaGuarded(100, 0))
    }

    @Test
    fun personaVoicePillLabelFormatsAndTruncates() {
        assertEquals("PersonalAIBot · Fola", VoiceAutoReadHelper.personaVoicePillLabel("", ""))
        assertEquals("Jarvis · Puck", VoiceAutoReadHelper.personaVoicePillLabel("Jarvis", "Puck"))
        assertEquals("SuperLongAgen… · Kore", VoiceAutoReadHelper.personaVoicePillLabel("SuperLongAgentNameHere", "Kore"))
    }
}
