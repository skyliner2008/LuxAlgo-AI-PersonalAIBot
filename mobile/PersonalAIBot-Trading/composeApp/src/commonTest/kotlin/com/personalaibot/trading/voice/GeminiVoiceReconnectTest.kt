package com.personalaibot.trading.voice

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GeminiVoiceReconnectTest {

    @Test
    fun isTransientNetworkDropDistinguishesNetworkFromQuotaOrAuth() {
        assertTrue(GeminiVoiceSessionHelper.isTransientNetworkDrop("java.net.SocketException: Connection reset"))
        assertTrue(GeminiVoiceSessionHelper.isTransientNetworkDrop("Broken pipe"))
        assertTrue(GeminiVoiceSessionHelper.isTransientNetworkDrop("Stream timed out"))
        assertTrue(GeminiVoiceSessionHelper.isTransientNetworkDrop("EOFException while reading frame"))

        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("HTTP 429 quota exceeded"))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("HTTP 401 invalid api key"))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("HTTP 403 forbidden"))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("HTTP 404 model not found"))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("Failed to initialize Android AudioRecord"))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop(null))
        assertFalse(GeminiVoiceSessionHelper.isTransientNetworkDrop("   "))
    }

    @Test
    fun buildReconnectSystemInstructionPreservesTurnContinuitySafely() {
        val base = "You are a disciplined quant trading assistant."
        assertEquals(base, GeminiVoiceSessionHelper.buildReconnectSystemInstruction(base, "", "   "))

        val withTurns = GeminiVoiceSessionHelper.buildReconnectSystemInstruction(
            baseInstruction = base,
            lastUserTurn = "Check   XAUUSD\n15m setup",
            lastAiTurn = "Gold is testing London high resistance with bullish sweep.",
        )
        assertTrue(withTurns.startsWith(base))
        assertTrue(withTurns.contains("Session Reconnect Context"))
        assertTrue(withTurns.contains("Check XAUUSD 15m setup"))
        assertTrue(withTurns.contains("Gold is testing London high resistance"))

        val longTurn = "A".repeat(450)
        val truncated = GeminiVoiceSessionHelper.buildReconnectSystemInstruction(base, longTurn, "", maxCharsPerTurn = 120)
        assertTrue(truncated.contains("A".repeat(120)))
        assertFalse(truncated.contains("A".repeat(121)))
    }
}
