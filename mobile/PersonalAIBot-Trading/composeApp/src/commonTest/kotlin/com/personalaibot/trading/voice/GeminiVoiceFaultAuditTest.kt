package com.personalaibot.trading.voice

import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalEncodingApi::class)
class GeminiVoiceFaultAuditTest {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    @Test
    fun midStreamAudioDrainBargeInAndToolTimeoutStayDeterministic(): Unit = runBlocking {
        // 1. Mid-stream drain progression: wait for turnComplete even after generationComplete
        var drain = AudioDrainState()
        assertEquals(15_000L, drain.receiveTimeoutMs())
        drain = drain.onAudioChunk().onAudioChunk()
        assertEquals(10_000L, drain.receiveTimeoutMs())
        drain = drain.onGenerationComplete()
        assertEquals(2_500L, drain.receiveTimeoutMs())
        assertFalse(drain.shouldFinishLoop())
        assertTrue(drain.shouldHardwareDrain())
        drain = drain.onTurnComplete()
        assertTrue(drain.shouldFinishLoop())
        drain = drain.onUserStop()
        assertFalse(drain.shouldHardwareDrain())

        // 2. Barge-in PCM queue flush & speaker echo gate (3 sustained frames >= 0.26 break through)
        val queue = mutableListOf(ByteArray(480) { 1 }, ByteArray(480) { 2 }, ByteArray(480) { 3 })
        val flushed = GeminiVoiceSessionHelper.flushBargeInBuffer(queue)
        assertEquals(3, flushed.droppedChunks)
        assertEquals(0, flushed.remainingChunks)
        assertTrue(queue.isEmpty())
        assertEquals(VoiceLiveStatus.LISTENING, flushed.nextStatus)

        val pcm = ByteArray(16) { 7 }
        val g1 = GeminiLiveProtocol.applySpeakerEchoGate(pcm, rms = 0.20f, aiSpeakingOnSpeaker = true, loudBargeInFrames = 0)
        assertTrue(g1.frameToSend.all { it == 0.toByte() })
        assertEquals(0, g1.nextLoudBargeInFrames)
        val g2 = GeminiLiveProtocol.applySpeakerEchoGate(pcm, rms = 0.30f, aiSpeakingOnSpeaker = true, loudBargeInFrames = 0)
        val g3 = GeminiLiveProtocol.applySpeakerEchoGate(pcm, rms = 0.30f, aiSpeakingOnSpeaker = true, loudBargeInFrames = g2.nextLoudBargeInFrames)
        val g4 = GeminiLiveProtocol.applySpeakerEchoGate(pcm, rms = 0.30f, aiSpeakingOnSpeaker = true, loudBargeInFrames = g3.nextLoudBargeInFrames)
        assertTrue(g3.frameToSend.all { it == 0.toByte() })
        assertEquals(3, g4.nextLoudBargeInFrames)
        assertTrue(g4.frameToSend.contentEquals(pcm))

        // 3. Tool timeout, thrown error, and CancellationException non-swallowing
        val timedOut = GeminiVoiceSessionHelper.runToolWithTimeout("market_get_bars", timeoutMs = 40L) {
            delay(500L)
            """{"ok":true}"""
        }
        assertFalse(timedOut.ok)
        assertTrue(timedOut.timedOut)
        assertTrue(timedOut.payloadJson.contains("tool_timeout"))

        val errored = GeminiVoiceSessionHelper.runToolWithTimeout("broker_submit", timeoutMs = 200L) {
            throw IllegalStateException("quoted \"boom\"")
        }
        assertFalse(errored.ok)
        assertFalse(errored.timedOut)
        assertTrue(errored.payloadJson.contains("tool_error"))
        assertTrue(errored.payloadJson.contains("broker_submit"))

        assertFailsWith<CancellationException> {
            GeminiVoiceSessionHelper.runToolWithTimeout("cancelled_tool", timeoutMs = 200L) {
                throw CancellationException("caller cancelled")
            }
        }
    }

    @Test
    fun malformedJsonFramesCorruptAudioAndCooldownCascadesNeverCrash() {
        // 1. Malformed / non-object JSON frames safely return null
        val badPayloads = listOf("", "   ", "{truncated", "<html>502 Bad Gateway</html>", "[1,2,3]", "\"hello\"", "42")
        for (raw in badPayloads) {
            assertNull(GeminiLiveProtocol.parseJsonObjectOrNull(json, raw), "Expected null for: $raw")
        }
        val good = GeminiLiveProtocol.parseJsonObjectOrNull(json, """{"events":[{"event_type":"error"}]}""")
        assertNotNull(good)
        assertEquals(1, GeminiLiveProtocol.unwrapLiveEvents(good).size)
        val (errCode, errMsg) = GeminiLiveProtocol.extractLiveError(
            GeminiLiveProtocol.unwrapLiveEvents(good).first(),
            defaultMessage = "fallback-msg",
        )
        assertEquals("error", errCode)
        assertEquals("fallback-msg", errMsg)

        // 2. Corrupt Base64 & silent padding chunks are dropped; valid 24kHz PCM passes through
        val validPcm = byteArrayOf(10, 20, 30, 40, 50, 60)
        val validB64 = Base64.encode(validPcm)
        val silentB64 = Base64.encode(byteArrayOf(0, 0, 0, 0))
        val bidiObj = GeminiLiveProtocol.parseJsonObjectOrNull(
            json,
            """{"modelTurn":{"parts":[{"inlineData":{"data":"!!!not-base64!!!"}},{"inlineData":{"data":"$silentB64"}},{"inlineData":{"data":"$validB64"}}]}}""",
        )!!
        val chunks = GeminiLiveProtocol.extractBidiAudioChunks(bidiObj)
        assertEquals(1, chunks.size)
        assertTrue(chunks.first().contentEquals(validPcm))

        val corruptLive = GeminiLiveProtocol.parseJsonObjectOrNull(json, """{"data":"***bad***"}""")!!
        assertNull(GeminiLiveProtocol.decodeLiveAudioChunk(corruptLive))
        val silentLive = GeminiLiveProtocol.parseJsonObjectOrNull(json, """{"data":"$silentB64"}""")!!
        assertNull(GeminiLiveProtocol.decodeLiveAudioChunk(silentLive))
        val validLive = GeminiLiveProtocol.parseJsonObjectOrNull(json, """{"data":"$validB64"}""")!!
        assertTrue(GeminiLiveProtocol.decodeLiveAudioChunk(validLive)!!.contentEquals(validPcm))

        // 3. Frame decoder handles Text, Binary, and ignores Close
        assertEquals("ok", GeminiLiveProtocol.decodeFrameText(Frame.Text("ok")))
        assertEquals("bin", GeminiLiveProtocol.decodeFrameText(Frame.Binary(true, "bin".encodeToByteArray())))
        assertNull(GeminiLiveProtocol.decodeFrameText(Frame.Close(CloseReason(CloseReason.Codes.NORMAL, "bye"))))

        // 4. 429 -> 503 -> 404 cooldown cascades never deadlock
        val t0 = 500_000L
        var cd = emptyMap<String, Long>()
        cd = GeminiVoiceCascadeHelper.recordFailure(cd, "gemini-4-live", "429 RESOURCE_EXHAUSTED", t0)
        assertEquals(listOf("gemini-live-1", "gemini-4-live"), GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cd, nowMs = t0 + 1_000L))
        cd = GeminiVoiceCascadeHelper.recordFailure(cd, "gemini-live-1", "503 overloaded", t0 + 1_000L)
        // gemini-live-1 expires at t0+31s, gemini-4-live at t0+60s -> soonest wins
        assertEquals("gemini-live-1", GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cd, nowMs = t0 + 5_000L).first())
        cd = GeminiVoiceCascadeHelper.recordFailure(cd, "gemini-live-1", "404 not found", t0 + 5_000L)
        // now gemini-4-live expires first (t0+60s vs t0+305s)
        assertEquals("gemini-4-live", GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cd, nowMs = t0 + 6_000L).first())
        cd = GeminiVoiceCascadeHelper.recordSuccess(cd, "gemini-4-live")
        assertEquals("gemini-4-live", GeminiVoiceCascadeHelper.orderedCandidates(cooldownUntilByModel = cd, nowMs = t0 + 6_000L).first())
    }

    @Test
    fun rapidStartStopLifecycleEpochGuardAndReconnectPolicyStayLeakFree(): Unit = runBlocking {
        // 1. Epoch guard prevents cancelled job teardown from killing newer session
        assertTrue(GeminiVoiceSessionHelper.isCurrentEpoch(activeEpoch = 4L, ownerEpoch = 4L))
        assertFalse(GeminiVoiceSessionHelper.isCurrentEpoch(activeEpoch = 5L, ownerEpoch = 4L))

        // 2. Reconnect eligibility & bounded backoff
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(false, stopping = false, attemptsUsed = 0, closeCode = 1006))
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(true, stopping = false, attemptsUsed = 1, closeCode = 1000))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(true, stopping = true, attemptsUsed = 0, closeCode = 1006))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(true, stopping = false, attemptsUsed = 2, closeCode = 1006))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(false, stopping = false, attemptsUsed = 0, closeCode = 1000))
        assertEquals(400L, GeminiVoiceSessionHelper.reconnectBackoffMs(0))
        assertEquals(900L, GeminiVoiceSessionHelper.reconnectBackoffMs(1))
        assertEquals(1_600L, GeminiVoiceSessionHelper.reconnectBackoffMs(2))

        // 3. Rapid transcript dedup & overlap merge
        assertEquals("BTC breakout above 95k", GeminiVoiceSessionHelper.mergeTranscriptChunk("BTC breakout ", "breakout above 95k"))
        assertEquals("Hold position", GeminiVoiceSessionHelper.mergeTranscriptChunk("Hold", "Hold position"))
        assertEquals("Hold position", GeminiVoiceSessionHelper.mergeTranscriptChunk("Hold position", "position"))

        // 4. Simulated rapid start/stop interleaving verifies stale job A cannot tear down session B
        var activeEpoch = 0L
        var audioHardwareAlive = false
        var activeMsgId: String? = null
        val staleTeardownsBlocked = mutableListOf<Long>()
        repeat(10) { idx ->
            val epochA = ++activeEpoch
            audioHardwareAlive = true
            activeMsgId = "msg-a-$idx"
            // User rapidly switches to session B before job A finishes its finally block
            val epochB = ++activeEpoch
            audioHardwareAlive = true
            activeMsgId = "msg-b-$idx"
            // Delayed finally from job A attempts teardown
            if (GeminiVoiceSessionHelper.isCurrentEpoch(activeEpoch, epochA)) {
                audioHardwareAlive = false
                activeMsgId = null
            } else {
                staleTeardownsBlocked.add(epochA)
            }
            assertTrue(audioHardwareAlive, "Stale job A must never release session B's audio hardware")
            assertEquals("msg-b-$idx", activeMsgId)
            // Normal completion from job B releases hardware cleanly
            assertTrue(GeminiVoiceSessionHelper.isCurrentEpoch(activeEpoch, epochB))
            audioHardwareAlive = false
            activeMsgId = null
        }
        assertEquals(10, staleTeardownsBlocked.size)
        assertFalse(audioHardwareAlive)
        assertNull(activeMsgId)
    }
}
