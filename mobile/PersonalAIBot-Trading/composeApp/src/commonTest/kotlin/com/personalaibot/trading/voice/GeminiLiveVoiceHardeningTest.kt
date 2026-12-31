package com.personalaibot.trading.voice

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class GeminiLiveVoiceHardeningTest {

    @Test
    fun toolCallTimeoutReturnsStructuredErrorPayloadWithoutHanging() = runBlocking {
        assertEquals(10_000L, GeminiVoiceSessionHelper.TOOL_CALL_TIMEOUT_MS)

        val ok = GeminiVoiceSessionHelper.runToolWithTimeout("market_get_snapshot", timeoutMs = 200L) {
            """{"price":50000}"""
        }
        assertTrue(ok.ok)
        assertFalse(ok.timedOut)
        assertEquals("""{"price":50000}""", ok.payloadJson)

        val timedOut = GeminiVoiceSessionHelper.runToolWithTimeout("pine_run_strategy", timeoutMs = 40L) {
            delay(250L)
            """{"late":true}"""
        }
        assertFalse(timedOut.ok)
        assertTrue(timedOut.timedOut)
        assertTrue(timedOut.payloadJson.contains(""""error":"tool_timeout""""))
        assertTrue(timedOut.payloadJson.contains(""""tool":"pine_run_strategy""""))

        val failed = GeminiVoiceSessionHelper.runToolWithTimeout("whale_summary", timeoutMs = 200L) {
            error("boom")
        }
        assertFalse(failed.ok)
        assertFalse(failed.timedOut)
        assertTrue(failed.payloadJson.contains(""""error":"tool_error""""))
        assertTrue(failed.payloadJson.contains("boom"))

        val hiddenTool = GeminiVoiceSessionHelper.runToolWithTimeout("\u200B\u2060\u202E", timeoutMs = 40L) {
            delay(250L)
            """{"late":true}"""
        }
        assertTrue(hiddenTool.timedOut)
        assertTrue(hiddenTool.payloadJson.contains(""""tool":"unknown_tool""""))
    }

    @Test
    fun bargeInBufferFlushDropsAllQueuedPcmAndResetsListeningState() {
        val queue = mutableListOf(
            ByteArray(320) { 1 },
            ByteArray(320) { 2 },
            ByteArray(320) { 3 },
            ByteArray(320) { 4 },
        )
        val flushed = GeminiVoiceSessionHelper.flushBargeInBuffer(queue)
        assertEquals(4, flushed.droppedChunks)
        assertEquals(0, flushed.remainingChunks)
        assertTrue(queue.isEmpty())
        assertEquals(VoiceLiveStatus.LISTENING, flushed.nextStatus)
        assertEquals("", flushed.clearedAiTranscript)
    }
}
