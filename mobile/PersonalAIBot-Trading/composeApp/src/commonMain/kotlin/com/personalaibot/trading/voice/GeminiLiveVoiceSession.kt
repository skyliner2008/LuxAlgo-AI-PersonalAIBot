package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.network.createVoiceHttpClient
import com.personalaibot.trading.network.currentTimeMillis
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlin.concurrent.Volatile
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

enum class VoiceLiveStatus {
    IDLE,
    CONNECTING,
    LISTENING,
    SPEAKING,
    ERROR,
}

data class VoiceLiveState(
    val active: Boolean = false,
    val status: VoiceLiveStatus = VoiceLiveStatus.IDLE,
    val muted: Boolean = false,
    val modelUsed: String = "gemini-4-live",
    val voiceName: String = "Fola",
    val transport: String = "Bidi Audio WS",
    val userTranscript: String = "",
    val aiTranscript: String = "",
    val lastUserTurn: String = "",
    val lastAiTurn: String = "",
    val micLevel: Float = 0f,
    val speakerLevel: Float = 0f,
    val turnsCount: Int = 0,
    val tokensUsed: Int = 0,
    val errorMessage: String? = null,
    val startedAtMs: Long = 0L,
)

/**
 * Pure KMP reliability helpers for `GeminiLiveVoiceSession` (transcript dedup,
 * graceful reconnect eligibility, and tiny zero-padding PCM filtering).
 */
object GeminiVoiceSessionHelper {
    const val MAX_RECONNECT_ATTEMPTS = 2
    const val PLAYBACK_DRAIN_MAX_MS = 6_000L
    const val TOOL_CALL_TIMEOUT_MS = 10_000L

    data class ToolTimeoutOutcome(
        val ok: Boolean,
        val timedOut: Boolean,
        val payloadJson: String,
    )

    data class BargeInFlushResult(
        val droppedChunks: Int,
        val remainingChunks: Int,
        val nextStatus: VoiceLiveStatus,
        val clearedAiTranscript: String,
    )

    /**
     * Executes a live voice tool call under a bounded timeout (`10s` default) returning a
     * structured JSON error payload on timeout or failure (exact parity with Web `executeToolWithTimeout`).
     */
    suspend fun runToolWithTimeout(
        toolName: String,
        timeoutMs: Long = TOOL_CALL_TIMEOUT_MS,
        block: suspend () -> String,
    ): ToolTimeoutOutcome {
        val safeTimeoutMs = if (timeoutMs > 0L) timeoutMs else TOOL_CALL_TIMEOUT_MS
        val escapedTool = toolName.replace("\"", "\\\"")
        return try {
            val res = withTimeoutOrNull(safeTimeoutMs) { block() }
            if (res == null) {
                ToolTimeoutOutcome(
                    ok = false,
                    timedOut = true,
                    payloadJson = """{"ok":false,"error":"tool_timeout","tool":"$escapedTool","timeoutMs":$safeTimeoutMs}""",
                )
            } else {
                ToolTimeoutOutcome(ok = true, timedOut = false, payloadJson = res)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val msg = (e.message ?: e::class.simpleName ?: "error").replace("\"", "\\\"")
            ToolTimeoutOutcome(
                ok = false,
                timedOut = false,
                payloadJson = """{"ok":false,"error":"tool_error","tool":"$escapedTool","message":"$msg"}""",
            )
        }
    }

    /** Deterministically drains buffered 24kHz PCM chunks on user barge-in and resets speaking state. */
    fun flushBargeInBuffer(queue: MutableList<ByteArray>): BargeInFlushResult {
        val dropped = queue.size
        queue.clear()
        return BargeInFlushResult(
            droppedChunks = dropped,
            remainingChunks = queue.size,
            nextStatus = VoiceLiveStatus.LISTENING,
            clearedAiTranscript = "",
        )
    }

    /** Filter leading tiny <=4-byte all-zero PCM padding chunks (Gemini Live API best practice). */
    fun isSilentTinyChunk(pcm: ByteArray): Boolean {
        if (pcm.isEmpty()) return true
        if (pcm.size <= 4 && pcm.all { it == 0.toByte() }) return true
        return false
    }

    /**
     * Merges cumulative or overlapping transcript chunks without duplicating
     * already-emitted text (e.g., when `output.transcript.stop` echoes a suffix/full sentence).
     */
    fun mergeTranscriptChunk(current: String, chunk: String): String {
        if (chunk.isEmpty()) return current
        if (current.isEmpty()) return chunk
        if (chunk.startsWith(current)) return chunk
        if (current.endsWith(chunk)) return current
        val maxOverlap = minOf(current.length, chunk.length)
        for (len in maxOverlap downTo 4) {
            if (current.regionMatches(current.length - len, chunk, 0, len)) {
                return current + chunk.substring(len)
            }
        }
        return current + chunk
    }

    /** Determines whether a closed live socket should gracefully reconnect before falling back. */
    fun shouldReconnect(
        reconnectRequested: Boolean,
        stopping: Boolean,
        attemptsUsed: Int,
        closeCode: Short?,
        maxAttempts: Int = MAX_RECONNECT_ATTEMPTS,
    ): Boolean {
        if (stopping || attemptsUsed >= maxAttempts) return false
        if (reconnectRequested) return true
        // 1001 Going Away, 1006 Abnormal Closure, 1011 Internal Error, 1012 Service Restart
        return closeCode == 1001.toShort() ||
            closeCode == 1006.toShort() ||
            closeCode == 1011.toShort() ||
            closeCode == 1012.toShort()
    }

    fun reconnectBackoffMs(attemptIndex: Int): Long = when {
        attemptIndex <= 0 -> 400L
        attemptIndex == 1 -> 900L
        else -> 1_600L
    }
}

/**
 * Real-time bidirectional voice Q&A engine powered by Gemini Live API (`v1beta`):
 *  - Primary: `gemini-4-live` over `BidiGenerateContent` WSS (Unlimited RPM · 65K TPM · Unlimited RPD on Free Tier!)
 *  - Auto-Fallback: `gemini-live-1` over `Live Interactions` WSS (`api-revision: 2026-05-20`, 20 RPD last resort)
 *
 * Audio specs:
 *  - Mic capture: 16 kHz, 16-bit signed LE mono PCM (streamed continuously with hardware AEC/NS)
 *  - AI playback: 24 kHz, 16-bit signed LE mono PCM (async queued + instant barge-in flush on `interrupted`)
 */
@OptIn(ExperimentalEncodingApi::class)
class GeminiLiveVoiceSession(
    private val scope: CoroutineScope,
    private val onTurnCompleted: (userText: String, aiText: String, modelUsed: String, tokensDelta: Int) -> Unit,
    private val onTokensUsed: (tokensDelta: Int) -> Unit,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }
    private val voiceClient: HttpClient = createVoiceHttpClient(json)

    private val _voiceState = MutableStateFlow(VoiceLiveState())
    val voiceState: StateFlow<VoiceLiveState> = _voiceState.asStateFlow()

    private var sessionJob: Job? = null
    private var activeWs: DefaultClientWebSocketSession? = null
    private var activeIsLiveInteractions: Boolean = false
    private val micChannel = Channel<ByteArray>(capacity = 48, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val textPromptChannel = Channel<String>(capacity = 8, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    @Volatile
    private var mutedFlag: Boolean = false

    @Volatile
    private var stoppingFlag: Boolean = false

    @Volatile
    private var modelCooldowns: Map<String, Long> = emptyMap()

    companion object {
        private const val GEMINI_API_REVISION = "2026-05-20"
    }

    fun start(
        apiKey: String,
        systemInstruction: String,
        langCode: String,
        voiceName: String = "Fola",
        bcp47Lang: String = "th-TH",
    ) {
        val cleanKey = apiKey.trim()
        val safeVoice = voiceName.trim().ifBlank { "Fola" }
        if (cleanKey.isEmpty()) {
            AppLog.w(LogTags.VOICE, "Voice start aborted: no GEMINI_API_KEY")
            _voiceState.value = VoiceLiveState(
                active = true,
                status = VoiceLiveStatus.ERROR,
                voiceName = safeVoice,
                errorMessage = GeminiVoiceCascadeHelper.noApiKeyMessage(AppLang.fromCode(langCode), isLiveCall = true),
            )
            return
        }
        if (!PlatformVoiceAudio.isSupported()) {
            _voiceState.value = VoiceLiveState(
                active = true,
                status = VoiceLiveStatus.ERROR,
                voiceName = safeVoice,
                errorMessage = "Live Voice audio hardware is not supported on this platform",
            )
            return
        }

        // Request RECORD_AUDIO permission dynamically if not yet granted
        if (!PlatformVoiceAudio.hasRecordPermission()) {
            _voiceState.value = VoiceLiveState(
                active = true,
                status = VoiceLiveStatus.CONNECTING,
                modelUsed = "gemini-4-live",
                voiceName = safeVoice,
                transport = "Requesting Mic...",
                startedAtMs = currentTimeMillis(),
            )
            PlatformVoiceAudio.requestRecordPermission { granted ->
                if (granted) {
                    launchVoiceLoop(cleanKey, systemInstruction, langCode, safeVoice, bcp47Lang)
                } else {
                    AppLog.w(LogTags.VOICE, "User denied RECORD_AUDIO permission")
                    _voiceState.value = VoiceLiveState(
                        active = true,
                        status = VoiceLiveStatus.ERROR,
                        voiceName = safeVoice,
                        errorMessage = GeminiVoiceCascadeHelper.micDeniedMessage(AppLang.fromCode(langCode)),
                    )
                }
            }
            return
        }

        launchVoiceLoop(cleanKey, systemInstruction, langCode, safeVoice, bcp47Lang)
    }

    private fun launchVoiceLoop(
        apiKey: String,
        systemInstruction: String,
        langCode: String,
        voiceName: String,
        bcp47Lang: String,
    ) {
        stopInternal(resetUi = false)
        stoppingFlag = false
        mutedFlag = false
        drainChannels()

        _voiceState.value = VoiceLiveState(
            active = true,
            status = VoiceLiveStatus.CONNECTING,
            muted = false,
            modelUsed = "gemini-4-live",
            voiceName = voiceName,
            transport = "Bidi Audio WS (Free ∞)",
            startedAtMs = currentTimeMillis(),
        )

        sessionJob = scope.launch(Dispatchers.IO) {
            AppLog.i(LogTags.VOICE, "=== Starting Real-Time Gemini Live Voice === voice=$voiceName lang=$bcp47Lang key=${maskSecret(apiKey)} sysChars=${systemInstruction.length}")
            val candidates = GeminiVoiceCascadeHelper.orderedCandidates(
                cooldownUntilByModel = modelCooldowns,
                nowMs = currentTimeMillis(),
            )
            var lastErr: Throwable? = null
            var completedCleanly = false
            for ((idx, model) in candidates.withIndex()) {
                if (stoppingFlag) return@launch
                _voiceState.update {
                    it.copy(
                        status = VoiceLiveStatus.CONNECTING,
                        modelUsed = model,
                        voiceName = voiceName,
                        transport = when {
                            model == "gemini-4-live" -> "Bidi Audio WS (Free ∞)"
                            idx > 0 -> "Live Interactions WS (Fallback)"
                            else -> "Live Interactions WS"
                        },
                        errorMessage = null,
                    )
                }
                var modelSucceeded = false
                var attempts = 0
                var lastModelErr: Throwable? = null
                while (!stoppingFlag && attempts <= GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS) {
                    val outcome = runCatching {
                        if (model == "gemini-4-live") {
                            runBidiVoiceSession(apiKey, model, systemInstruction, voiceName)
                        } else {
                            runLiveInteractionsVoiceSession(apiKey, model, systemInstruction, voiceName, bcp47Lang)
                        }
                    }
                    val err = outcome.exceptionOrNull()
                    if (err == null) {
                        modelSucceeded = true
                        break
                    }
                    if (err is CancellationException || stoppingFlag) {
                        modelSucceeded = true
                        break
                    }
                    if (err is LiveReconnectSignal && attempts < GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS) {
                        attempts++
                        val backoff = GeminiVoiceSessionHelper.reconnectBackoffMs(attempts - 1)
                        AppLog.w(LogTags.VOICE, "$model graceful reconnect #$attempts/${GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS} after ${backoff}ms (${err.message})")
                        drainPlaybackBeforeRelease()
                        cleanupHardware()
                        delay(backoff)
                        continue
                    }
                    lastModelErr = err
                    break
                }

                if (modelSucceeded || stoppingFlag) {
                    modelCooldowns = GeminiVoiceCascadeHelper.recordSuccess(modelCooldowns, model)
                    drainPlaybackBeforeRelease()
                    completedCleanly = true
                    break
                }
                val err = lastModelErr ?: IllegalStateException("Live voice connection closed unexpectedly")
                lastErr = err
                modelCooldowns = GeminiVoiceCascadeHelper.recordFailure(modelCooldowns, model, err.message, currentTimeMillis())
                AppLog.w(LogTags.VOICE, "$model live voice failed (${err.message}) -> trying next candidate")
                cleanupHardware()
            }

            cleanupHardware()
            if (completedCleanly) {
                AppLog.i(LogTags.VOICE, "Gemini Live Voice session ended cleanly")
                if (!stoppingFlag) {
                    _voiceState.update { it.copy(active = false, status = VoiceLiveStatus.IDLE, micLevel = 0f, speakerLevel = 0f) }
                }
            } else if (!stoppingFlag && lastErr != null) {
                AppLog.e(LogTags.VOICE, "All Gemini Live Voice endpoints failed | last=${lastErr.message}")
                _voiceState.update {
                    it.copy(
                        active = true,
                        status = VoiceLiveStatus.ERROR,
                        micLevel = 0f,
                        speakerLevel = 0f,
                        errorMessage = GeminiVoiceCascadeHelper.liveConnectFailedMessage(
                            AppLang.fromCode(langCode),
                            lastErr.message ?: "Unknown error",
                        ),
                    )
                }
            }
        }
    }

    fun toggleMute() {
        mutedFlag = !mutedFlag
        AppLog.i(LogTags.VOICE, "Mic muted -> $mutedFlag")
        _voiceState.update { it.copy(muted = mutedFlag, micLevel = if (mutedFlag) 0f else it.micLevel) }
    }

    /** Instant manual barge-in: flushes buffered 24kHz AudioTrack playback immediately. */
    fun interruptSpeaking() {
        PlatformVoiceAudio.flushPlayback()
        _voiceState.update {
            if (it.status == VoiceLiveStatus.SPEAKING) {
                it.copy(status = VoiceLiveStatus.LISTENING, speakerLevel = 0f)
            } else it
        }
    }

    /** Send a quick text prompt directly into the active live voice session so Gemini responds by voice! */
    fun sendSpokenTextPrompt(text: String) {
        val clean = text.trim()
        if (clean.isEmpty() || !_voiceState.value.active) return
        AppLog.i(LogTags.VOICE, "Sending quick text turn into Live Voice session: '${clean.take(80)}'")
        PlatformVoiceAudio.flushPlayback()
        textPromptChannel.trySend(clean)
    }

    fun stop() {
        AppLog.i(LogTags.VOICE, "User requested Live Voice stop")
        stopInternal(resetUi = true)
    }

    private fun stopInternal(resetUi: Boolean) {
        stoppingFlag = true
        val ws = activeWs
        val isLive = activeIsLiveInteractions
        activeWs = null
        if (ws != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    if (isLive) {
                        ws.send(Frame.Text("""{"event_type":"interaction.complete"}"""))
                    }
                    ws.close(CloseReason(CloseReason.Codes.NORMAL, "User ended voice call"))
                }
            }
        }
        sessionJob?.cancel()
        sessionJob = null
        cleanupHardware()
        drainChannels()
        if (resetUi) {
            _voiceState.value = VoiceLiveState()
        }
    }

    private fun cleanupHardware() {
        PlatformVoiceAudio.releaseAll()
    }

    /** Anti-cutoff drain: allow buffered 24kHz AI speech to finish before tearing down AudioTrack. */
    private suspend fun drainPlaybackBeforeRelease(maxWaitMs: Long = GeminiVoiceSessionHelper.PLAYBACK_DRAIN_MAX_MS) {
        if (stoppingFlag || !PlatformVoiceAudio.isPlaybackQueueActive()) return
        val started = currentTimeMillis()
        while (!stoppingFlag && PlatformVoiceAudio.isPlaybackQueueActive() && (currentTimeMillis() - started) < maxWaitMs) {
            delay(120L)
        }
    }

    private class LiveReconnectSignal(message: String) : RuntimeException(message)

    private fun drainChannels() {
        while (micChannel.tryReceive().isSuccess) { /* drain */ }
        while (textPromptChannel.tryReceive().isSuccess) { /* drain */ }
    }

    private fun startAudioHardware(): Boolean {
        val playOk = PlatformVoiceAudio.startPlayback { rms ->
            _voiceState.update { cur ->
                if (!cur.active) cur
                else cur.copy(
                    speakerLevel = rms,
                    status = when {
                        cur.status == VoiceLiveStatus.SPEAKING && rms <= 0.01f && !PlatformVoiceAudio.isPlaybackQueueActive() -> VoiceLiveStatus.LISTENING
                        rms > 0.02f && cur.status == VoiceLiveStatus.LISTENING -> VoiceLiveStatus.SPEAKING
                        else -> cur.status
                    },
                )
            }
        }
        var loudBargeInFrames = 0
        val capOk = PlatformVoiceAudio.startCapture { pcm16k, rms ->
            if (!mutedFlag && !stoppingFlag) {
                // Smart Loudspeaker Echo-Gate:
                // When AI is actively speaking through the built-in phone loudspeaker (no headset),
                // low-level loudspeaker echo leaking into AudioRecord can trigger Gemini server VAD
                // `interrupted=true` and cut the AI off mid-sentence!
                // Gate residual echo (< 0.26 RMS) to silent PCM while allowing loud sustained user barge-in
                // (>= 0.26 RMS for 3 frames / ~192ms) OR the manual Interrupt button immediately!
                val aiSpeakingOnSpeaker =
                    PlatformVoiceAudio.isPlaybackQueueActive() && PlatformVoiceAudio.isUsingBuiltinSpeaker()
                val frameToSend: ByteArray
                val displayRms: Float
                if (aiSpeakingOnSpeaker) {
                    if (rms >= 0.26f) {
                        loudBargeInFrames++
                    } else {
                        loudBargeInFrames = 0
                    }
                    if (loudBargeInFrames >= 3) {
                        frameToSend = pcm16k
                        displayRms = rms
                    } else {
                        frameToSend = ByteArray(pcm16k.size) // quiet zero-PCM keeps stream alive without echo barge-in
                        displayRms = 0f
                    }
                } else {
                    loudBargeInFrames = 0
                    frameToSend = pcm16k
                    displayRms = rms
                }
                micChannel.trySend(frameToSend)
                _voiceState.update { cur -> if (cur.active) cur.copy(micLevel = displayRms) else cur }
            }
        }
        AppLog.i(LogTags.VOICE, "Audio hardware started | capture=$capOk playback=$playOk speakerMode=${PlatformVoiceAudio.isUsingBuiltinSpeaker()}")
        return capOk && playOk
    }

    /** Filter leading tiny <=4-byte all-zero PCM padding chunks (Gemini Live API best practice). */
    private fun isSilentTinyChunk(pcm: ByteArray): Boolean = GeminiVoiceSessionHelper.isSilentTinyChunk(pcm)

    // ─────────────────────────────────────────────────────────────────────────
    // Path A: `gemini-4-live` over `BidiGenerateContent` WebSocket (Unlimited Free Tier!)
    // ─────────────────────────────────────────────────────────────────────────
    private suspend fun runBidiVoiceSession(
        apiKey: String,
        model: String,
        systemInstruction: String,
        voiceName: String,
        includeLowVadConfig: Boolean = true,
    ) {
        val t0 = currentTimeMillis()
        val wsUrl = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"
        var setupDone = false
        var chunksSent = 0
        var audioFramesRecv = 0
        var firstAudioRecvLogged = false
        var lastTotalTokens = 0
        var retryWithoutVad = false
        var goAwayReceived = false
        var unexpectedCloseCode: Short? = null
        var unexpectedCloseMsg: String? = null
        val pendingUser = StringBuilder()
        val pendingAi = StringBuilder()

        voiceClient.webSocket(wsUrl) {
            activeWs = this
            activeIsLiveInteractions = false
            AppLog.i(LogTags.VOICE, "BidiVoice($model/$voiceName) WSS connected (${currentTimeMillis() - t0}ms), sending AUDIO setup (lowVad=$includeLowVadConfig)")

            val setupJson = buildJsonObject {
                put("setup", buildJsonObject {
                    put("model", "models/$model")
                    put("generationConfig", buildJsonObject {
                        put("responseModalities", buildJsonArray { add("AUDIO") })
                        put("thinkingConfig", buildJsonObject { put("thinkingLevel", "MINIMAL") })
                        put("speechConfig", buildJsonObject {
                            put("voiceConfig", buildJsonObject {
                                put("prebuiltVoiceConfig", buildJsonObject { put("voiceName", voiceName) })
                            })
                        })
                    })
                    if (includeLowVadConfig) {
                        put("realtimeInputConfig", buildJsonObject {
                            put("automaticActivityDetection", buildJsonObject {
                                put("startOfSpeechSensitivity", "START_SENSITIVITY_LOW")
                                put("prefixPaddingMs", 320)
                                put("endOfSpeechSensitivity", "END_SENSITIVITY_LOW")
                                put("silenceDurationMs", 1200)
                            })
                        })
                    }
                    put("inputAudioTranscription", buildJsonObject {})
                    put("outputAudioTranscription", buildJsonObject {})
                    put("systemInstruction", buildJsonObject {
                        put("parts", buildJsonArray {
                            add(buildJsonObject { put("text", systemInstruction) })
                        })
                    })
                })
            }.toString()
            send(Frame.Text(setupJson))

            // Wait up to 12s for `setupComplete` before enabling mic
            val setupFrame = withTimeoutOrNull(12_000L) {
                while (isActive && !stoppingFlag) {
                    val f = incoming.receiveCatching().getOrNull() ?: return@withTimeoutOrNull null
                    val raw = decodeFrameText(f) ?: continue
                    val obj = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue
                    if (obj.containsKey("setupComplete")) return@withTimeoutOrNull obj
                }
                null
            }
            if (setupFrame == null) {
                val reason = withTimeoutOrNull(800L) { closeReason.await() }
                if (includeLowVadConfig && reason?.code == 1007.toShort()) {
                    AppLog.w(LogTags.VOICE, "BidiVoice($model) rejected realtimeInputConfig (1007: ${reason.message}) -> retrying with default VAD")
                    retryWithoutVad = true
                    return@webSocket
                }
                throw IllegalStateException("BidiVoice setup failed (${reason?.code ?: "timeout"}: ${reason?.message ?: "no setupComplete"})")
            }
            setupDone = true
            AppLog.i(LogTags.VOICE, "BidiVoice($model) setupComplete (${currentTimeMillis() - t0}ms) -> starting 16kHz mic + 24kHz speaker!")

            if (!startAudioHardware()) {
                throw IllegalStateException("Failed to initialize Android AudioRecord / AudioTrack")
            }
            _voiceState.update {
                it.copy(
                    status = VoiceLiveStatus.LISTENING,
                    modelUsed = model,
                    transport = "Bidi Audio WS (Free ∞)",
                    errorMessage = null,
                )
            }

            // Coroutine 1: Stream 16kHz PCM mic audio chunks continuously -> `realtimeInput.audio`
            val micSenderJob = launch {
                for (pcm in micChannel) {
                    if (!isActive || stoppingFlag) break
                    val b64 = Base64.encode(pcm)
                    val frame = """{"realtimeInput":{"audio":{"data":"$b64","mimeType":"audio/pcm;rate=16000"}}}"""
                    send(Frame.Text(frame))
                    chunksSent++
                    if (chunksSent == 1) {
                        AppLog.d(LogTags.VOICE, "BidiVoice($model) first 16kHz mic PCM chunk sent (${pcm.size}B)")
                    }
                }
            }

            // Coroutine 2: Optional quick-tap text prompts inside the voice call -> `clientContent`
            val textSenderJob = launch {
                for (prompt in textPromptChannel) {
                    if (!isActive || stoppingFlag) break
                    pendingUser.clear()
                    pendingUser.append(prompt)
                    _voiceState.update { it.copy(userTranscript = prompt) }
                    val frame = buildJsonObject {
                        put("clientContent", buildJsonObject {
                            put("turns", buildJsonArray {
                                add(buildJsonObject {
                                    put("role", "user")
                                    put("parts", buildJsonArray {
                                        add(buildJsonObject { put("text", prompt) })
                                    })
                                })
                            })
                            put("turnComplete", true)
                        })
                    }.toString()
                    send(Frame.Text(frame))
                }
            }

            try {
                while (isActive && !stoppingFlag) {
                    val recv = incoming.receiveCatching()
                    val frame = recv.getOrNull() ?: break
                    val raw = decodeFrameText(frame) ?: continue
                    val msg = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue

                    // Usage token tracking for 65K TPM governor
                    val usage = msg["usageMetadata"] as? JsonObject
                    val tot = (usage?.get("totalTokenCount") as? JsonPrimitive)?.intOrNull
                    if (tot != null && tot > lastTotalTokens) {
                        val delta = tot - lastTotalTokens
                        lastTotalTokens = tot
                        onTokensUsed(delta)
                        _voiceState.update { it.copy(tokensUsed = tot) }
                    }

                    // Signal graceful reconnect if server announces impending session rotation
                    if (msg.containsKey("goAway")) {
                        goAwayReceived = true
                        AppLog.w(LogTags.VOICE, "BidiVoice($model) received goAway: ${msg["goAway"]}")
                    }

                    val sc = msg["serverContent"] as? JsonObject ?: continue

                    // Instant Barge-In handling!
                    if ((sc["interrupted"] as? JsonPrimitive)?.contentOrNull == "true") {
                        AppLog.i(LogTags.VOICE, "BidiVoice($model) BARGE-IN interrupted -> flushing 24kHz playback!")
                        PlatformVoiceAudio.flushPlayback()
                        commitVoiceTurn(pendingUser, pendingAi, model, 0)
                        _voiceState.update { it.copy(status = VoiceLiveStatus.LISTENING, speakerLevel = 0f, aiTranscript = "") }
                        continue
                    }

                    // Live User speech-to-text captions
                    val inTr = ((sc["inputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!inTr.isNullOrEmpty()) {
                        appendTranscript(pendingUser, inTr)
                        _voiceState.update { it.copy(userTranscript = pendingUser.toString().trim()) }
                    }

                    // Live AI output captions
                    val outTr = ((sc["outputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!outTr.isNullOrEmpty()) {
                        appendTranscript(pendingAi, outTr)
                        _voiceState.update { it.copy(aiTranscript = pendingAi.toString().trim()) }
                    }

                    // 24kHz PCM16 AI Audio Output chunks -> AudioTrack playback queue!
                    val parts = (sc["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray
                    parts?.forEach { p ->
                        val po = p as? JsonObject ?: return@forEach
                        val inline = po["inlineData"] as? JsonObject
                        val b64Audio = (inline?.get("data") as? JsonPrimitive)?.contentOrNull
                        if (!b64Audio.isNullOrEmpty()) {
                            val pcm24k = runCatching { Base64.decode(b64Audio) }.getOrNull()
                            if (pcm24k != null && !isSilentTinyChunk(pcm24k)) {
                                audioFramesRecv++
                                if (!firstAudioRecvLogged) {
                                    firstAudioRecvLogged = true
                                    AppLog.i(LogTags.VOICE, "BidiVoice($model) first 24kHz AI audio chunk received (${pcm24k.size}B)!")
                                }
                                PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm24k)
                                _voiceState.update { it.copy(status = VoiceLiveStatus.SPEAKING) }
                            }
                        }
                    }

                    if ((sc["generationComplete"] as? JsonPrimitive)?.contentOrNull == "true") {
                        AppLog.d(LogTags.VOICE, "BidiVoice($model) generationComplete=true | audioChunks=$audioFramesRecv aiChars=${pendingAi.length}")
                    }

                    // Turn complete -> commit conversation to Quant Chat + 5-Layer Memory!
                    val turnComplete = (sc["turnComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    if (turnComplete) {
                        AppLog.i(LogTags.VOICE, "BidiVoice($model) turnComplete | user='${pendingUser.toString().take(60)}' ai='${pendingAi.toString().take(80)}' audioChunks=$audioFramesRecv")
                        commitVoiceTurn(pendingUser, pendingAi, model, 0)
                        firstAudioRecvLogged = false
                        // Switch back to LISTENING smoothly once queued audio drains
                        if (!PlatformVoiceAudio.isPlaybackQueueActive()) {
                            _voiceState.update { it.copy(status = VoiceLiveStatus.LISTENING) }
                        }
                    }
                }
            } finally {
                micSenderJob.cancel()
                textSenderJob.cancel()
                // Commit any pending partial conversation before closing
                commitVoiceTurn(pendingUser, pendingAi, model, 0)
                val reason = withTimeoutOrNull(500L) { closeReason.await() }
                AppLog.i(LogTags.VOICE, "BidiVoice($model) closed | setup=$setupDone sentChunks=$chunksSent audioRecv=$audioFramesRecv goAway=$goAwayReceived close=${reason?.code}:${reason?.message}")
                if (!stoppingFlag && setupDone && reason != null && reason.code != CloseReason.Codes.NORMAL.code) {
                    unexpectedCloseCode = reason.code
                    unexpectedCloseMsg = "WS closed ${reason.code}: ${reason.message}"
                }
            }
        }
        if (retryWithoutVad && !stoppingFlag) {
            runBidiVoiceSession(apiKey, model, systemInstruction, voiceName, includeLowVadConfig = false)
            return
        }
        if (
            setupDone &&
            GeminiVoiceSessionHelper.shouldReconnect(
                reconnectRequested = goAwayReceived,
                stopping = stoppingFlag,
                attemptsUsed = 0,
                closeCode = unexpectedCloseCode,
            )
        ) {
            throw LiveReconnectSignal(unexpectedCloseMsg ?: "server requested goAway rotation")
        }
        if (unexpectedCloseMsg != null && !stoppingFlag) {
            throw IllegalStateException(unexpectedCloseMsg)
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Path B: `gemini-live-1` over Live Interactions API (`v1beta` — Auto-Fallback)
    // ─────────────────────────────────────────────────────────────────────────
    private suspend fun runLiveInteractionsVoiceSession(
        apiKey: String,
        model: String,
        systemInstruction: String,
        voiceName: String,
        bcp47Lang: String,
    ) {
        val t0 = currentTimeMillis()
        fun buildCreateBody(includeAudioConfig: Boolean): String = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("generation_config", buildJsonObject {
                put("thinking_level", "minimal") // lowercase on Live Interactions!
                put("speech_config", buildJsonArray {
                    add(buildJsonObject {
                        put("voice", voiceName)
                        put("language", bcp47Lang)
                    })
                })
                if (includeAudioConfig) {
                    put("audio_config", buildJsonObject {
                        put("input_stream", "audio/pcm;rate=16000")
                        put("vad_mode", "auto")
                        put("start_of_speech_sensitivity", "low")
                    })
                }
            })
        }.toString()

        var createResp = withTimeout(10_000L) {
            voiceClient.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(buildCreateBody(includeAudioConfig = true))
            }
        }
        var createRaw = createResp.bodyAsText()
        if (createResp.status.value == 400 && createRaw.contains("audio_config", ignoreCase = true)) {
            AppLog.w(LogTags.VOICE, "LiveVoice($model) create rejected audio_config (400), retrying with default audio_config")
            createResp = withTimeout(10_000L) {
                voiceClient.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                    contentType(ContentType.Application.Json)
                    header("x-goog-api-key", apiKey)
                    setBody(buildCreateBody(includeAudioConfig = false))
                }
            }
            createRaw = createResp.bodyAsText()
        }
        AppLog.i(LogTags.VOICE, "LiveVoice($model) POST /v1beta/interactions -> HTTP ${createResp.status.value} (${currentTimeMillis() - t0}ms)")
        if (createResp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${createResp.status.value}: ${createRaw.take(180)}")
        }
        val interactionId = (json.parseToJsonElement(createRaw).jsonObject["id"] as? JsonPrimitive)?.contentOrNull
            ?: throw IllegalStateException("Missing interaction id")

        val pendingUser = StringBuilder()
        val pendingAi = StringBuilder()
        var lastTotalTokens = 0
        var chunksSent = 0
        var audioFramesRecv = 0
        var reconnectRequested = false
        var liveCloseCode: Short? = null

        voiceClient.webSocket(
            urlString = "wss://generativelanguage.googleapis.com/v1beta/interactions/live",
            request = {
                header("x-goog-api-key", apiKey)
                header("api-revision", GEMINI_API_REVISION)
            },
        ) {
            activeWs = this
            activeIsLiveInteractions = true
            send(
                Frame.Text(
                    buildJsonObject {
                        put("event_type", "interaction.connect")
                        put("id", interactionId)
                    }.toString(),
                ),
            )

            // Wait for interaction.connected
            val connected = withTimeoutOrNull(12_000L) {
                while (isActive && !stoppingFlag) {
                    val f = incoming.receiveCatching().getOrNull() ?: return@withTimeoutOrNull false
                    val raw = decodeFrameText(f) ?: continue
                    val root = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue
                    val events = unwrapLiveEvents(root)
                    if (events.any { (it["event_type"] as? JsonPrimitive)?.contentOrNull == "interaction.connected" }) {
                        return@withTimeoutOrNull true
                    }
                    val errEv = events.firstOrNull { (it["event_type"] as? JsonPrimitive)?.contentOrNull == "error" }
                    if (errEv != null) {
                        val msg = ((errEv["error"] as? JsonObject)?.get("message") as? JsonPrimitive)?.contentOrNull ?: "error"
                        throw IllegalStateException("LiveVoice connect error: $msg")
                    }
                }
                false
            } ?: false

            if (!connected) {
                throw IllegalStateException("LiveVoice($model) timed out waiting for interaction.connected")
            }

            if (!startAudioHardware()) {
                throw IllegalStateException("Failed to initialize Android AudioRecord / AudioTrack")
            }
            AppLog.i(LogTags.VOICE, "LiveVoice($model) CONNECTED (${currentTimeMillis() - t0}ms) -> mic + speaker active")
            _voiceState.update {
                it.copy(
                    status = VoiceLiveStatus.LISTENING,
                    modelUsed = model,
                    transport = "Live Interactions WS",
                    errorMessage = null,
                )
            }

            val micSenderJob = launch {
                for (pcm in micChannel) {
                    if (!isActive || stoppingFlag) break
                    val b64 = Base64.encode(pcm)
                    send(Frame.Text("""{"event_type":"input.audio.append","data":"$b64"}"""))
                    chunksSent++
                }
            }

            val textSenderJob = launch {
                for (prompt in textPromptChannel) {
                    if (!isActive || stoppingFlag) break
                    pendingUser.clear()
                    pendingUser.append(prompt)
                    _voiceState.update { it.copy(userTranscript = prompt) }
                    val frame = buildJsonObject {
                        put("event_type", "input")
                        put("mode", "immediate")
                        put("content", buildJsonArray {
                            add(buildJsonObject {
                                put("type", "text")
                                put("text", prompt)
                            })
                        })
                    }.toString()
                    send(Frame.Text(frame))
                }
            }

            try {
                while (isActive && !stoppingFlag) {
                    val f = incoming.receiveCatching().getOrNull() ?: break
                    val raw = decodeFrameText(f) ?: continue
                    val root = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue
                    val events = unwrapLiveEvents(root)

                    for (ev in events) {
                        val evType = (ev["event_type"] as? JsonPrimitive)?.contentOrNull ?: continue
                        when (evType) {
                            "output.audio.append" -> {
                                val b64 = (ev["data"] as? JsonPrimitive)?.contentOrNull
                                if (!b64.isNullOrEmpty()) {
                                    val pcm24k = runCatching { Base64.decode(b64) }.getOrNull()
                                    if (pcm24k != null && !isSilentTinyChunk(pcm24k)) {
                                        audioFramesRecv++
                                        PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm24k)
                                        _voiceState.update { it.copy(status = VoiceLiveStatus.SPEAKING) }
                                    }
                                }
                            }
                            "interaction.requires_reconnection" -> {
                                reconnectRequested = true
                                AppLog.w(LogTags.VOICE, "LiveVoice($model) server requested reconnection")
                            }
                            "output.interrupted" -> {
                                AppLog.i(LogTags.VOICE, "LiveVoice($model) output.interrupted -> flushing playback")
                                PlatformVoiceAudio.flushPlayback()
                                commitVoiceTurn(pendingUser, pendingAi, model, 0)
                                _voiceState.update { it.copy(status = VoiceLiveStatus.LISTENING, speakerLevel = 0f, aiTranscript = "") }
                            }
                            "output.transcript.delta", "output.transcript.stop" -> {
                                val source = (ev["source"] as? JsonPrimitive)?.contentOrNull ?: "model"
                                val txt = (ev["text"] as? JsonPrimitive)?.contentOrNull
                                if (!txt.isNullOrEmpty()) {
                                    if (source == "user") {
                                        appendTranscript(pendingUser, txt)
                                        _voiceState.update { it.copy(userTranscript = pendingUser.toString().trim()) }
                                    } else {
                                        appendTranscript(pendingAi, txt)
                                        _voiceState.update { it.copy(aiTranscript = pendingAi.toString().trim()) }
                                    }
                                }
                            }
                            "interaction.status_update" -> {
                                val usage = ev["usage"] as? JsonObject
                                val tot = (usage?.get("total_tokens") as? JsonPrimitive)?.intOrNull
                                if (tot != null && tot > lastTotalTokens) {
                                    val delta = tot - lastTotalTokens
                                    lastTotalTokens = tot
                                    onTokensUsed(delta)
                                    _voiceState.update { it.copy(tokensUsed = tot) }
                                }
                                val st = (ev["status"] as? JsonPrimitive)?.contentOrNull
                                if (st == "idle") {
                                    commitVoiceTurn(pendingUser, pendingAi, model, 0)
                                    if (!PlatformVoiceAudio.isPlaybackQueueActive()) {
                                        _voiceState.update { it.copy(status = VoiceLiveStatus.LISTENING) }
                                    }
                                }
                            }
                            "error" -> {
                                val errObj = ev["error"] as? JsonObject
                                val code = (errObj?.get("code") as? JsonPrimitive)?.contentOrNull ?: "error"
                                val msg = (errObj?.get("message") as? JsonPrimitive)?.contentOrNull ?: "Live error"
                                throw IllegalStateException("$code: $msg")
                            }
                        }
                    }
                }
            } finally {
                micSenderJob.cancel()
                textSenderJob.cancel()
                commitVoiceTurn(pendingUser, pendingAi, model, 0)
                liveCloseCode = withTimeoutOrNull(500L) { closeReason.await() }?.code
                AppLog.i(LogTags.VOICE, "LiveVoice($model) closed | sentChunks=$chunksSent audioRecv=$audioFramesRecv reconnect=$reconnectRequested close=$liveCloseCode")
            }
        }
        if (
            GeminiVoiceSessionHelper.shouldReconnect(
                reconnectRequested = reconnectRequested,
                stopping = stoppingFlag,
                attemptsUsed = 0,
                closeCode = liveCloseCode,
            )
        ) {
            throw LiveReconnectSignal("LiveVoice($model) reconnect=$reconnectRequested close=$liveCloseCode")
        }
    }

    private fun commitVoiceTurn(
        pendingUser: StringBuilder,
        pendingAi: StringBuilder,
        model: String,
        tokensDelta: Int,
    ) {
        val u = pendingUser.toString().trim()
        val a = pendingAi.toString().trim()
        if (u.isEmpty() && a.isEmpty()) return
        pendingUser.clear()
        pendingAi.clear()
        _voiceState.update {
            it.copy(
                userTranscript = "",
                aiTranscript = "",
                lastUserTurn = u.ifEmpty { it.lastUserTurn },
                lastAiTurn = a.ifEmpty { it.lastAiTurn },
                turnsCount = it.turnsCount + 1,
            )
        }
        onTurnCompleted(u, a, model, tokensDelta)
    }

    private fun appendTranscript(sb: StringBuilder, chunk: String) {
        val merged = GeminiVoiceSessionHelper.mergeTranscriptChunk(sb.toString(), chunk)
        if (merged.length == sb.length && merged == sb.toString()) return
        sb.clear()
        sb.append(merged)
    }

    private fun unwrapLiveEvents(root: JsonObject): List<JsonObject> {
        val batch = root["events"] as? JsonArray
        if (batch != null) return batch.mapNotNull { it as? JsonObject }
        return listOf(root)
    }

    private fun decodeFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }
}
