package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.network.createVoiceHttpClient
import com.personalaibot.trading.network.currentTimeMillis
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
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
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlin.concurrent.Volatile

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
 * Real-time bidirectional voice Q&A engine powered by Gemini Live API (`v1beta`):
 *  - Primary: `gemini-4-live` over `BidiGenerateContent` WSS (Unlimited RPM · 65K TPM · Unlimited RPD on Free Tier!)
 *  - Auto-Fallback: `gemini-live-1` over `Live Interactions` WSS (`api-revision: 2026-05-20`, 20 RPD last resort)
 *
 * Audio specs:
 *  - Mic capture: 16 kHz, 16-bit signed LE mono PCM (streamed continuously with hardware AEC/NS)
 *  - AI playback: 24 kHz, 16-bit signed LE mono PCM (async queued + instant barge-in flush on `interrupted`)
 */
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
    private var sessionEpoch: Long = 0L

    @Volatile
    private var modelCooldowns: Map<String, Long> = emptyMap()

    private val transportHooks = VoiceTransportHooks(
        json = json,
        voiceClient = voiceClient,
        micChannel = micChannel,
        textPromptChannel = textPromptChannel,
        isStopping = { stoppingFlag },
        onWsOpened = { ws, isLive ->
            activeWs = ws
            activeIsLiveInteractions = isLive
        },
        startAudioHardware = ::startAudioHardware,
        updateState = { transform -> _voiceState.update(transform) },
        onTokensUsed = { delta -> onTokensUsed(delta) },
        commitTurn = ::commitVoiceTurn,
        appendTranscript = ::appendTranscript,
    )

    fun start(
        apiKey: String,
        systemInstruction: String,
        langCode: String,
        voiceName: String = "Fola",
        bcp47Lang: String = "th-TH",
    ) {
        val cleanKey = apiKey.replace(HIDDEN_CHARS_RE, "").trim()
        val safeVoice = voiceName.replace(HIDDEN_CHARS_RE, "").trim().ifBlank { "Fola" }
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
        val myEpoch = ++sessionEpoch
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
                if (stoppingFlag || !GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) return@launch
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
                while (!stoppingFlag && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch) && attempts <= GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS) {
                    val curSnap = _voiceState.value
                    val effectiveInstruction = if (attempts > 0) {
                        GeminiVoiceSessionHelper.buildReconnectSystemInstruction(
                            baseInstruction = systemInstruction,
                            lastUserTurn = curSnap.lastUserTurn,
                            lastAiTurn = curSnap.lastAiTurn,
                        )
                    } else {
                        systemInstruction
                    }
                    val outcome = runCatching {
                        if (model == "gemini-4-live") {
                            GeminiLiveTransportRunners.runBidiVoiceSession(transportHooks, apiKey, model, effectiveInstruction, voiceName)
                        } else {
                            GeminiLiveTransportRunners.runLiveInteractionsVoiceSession(transportHooks, apiKey, model, effectiveInstruction, voiceName, bcp47Lang)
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
                    val shouldRetry = err is LiveReconnectSignal || GeminiVoiceSessionHelper.isTransientNetworkDrop(err.message)
                    if (shouldRetry && attempts < GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS) {
                        attempts++
                        val backoff = GeminiVoiceSessionHelper.reconnectBackoffMs(attempts - 1)
                        AppLog.w(LogTags.VOICE, "$model graceful reconnect #$attempts/${GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS} after ${backoff}ms (${err.message})")
                        if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                            drainPlaybackBeforeRelease()
                            cleanupHardware()
                        }
                        delay(backoff)
                        continue
                    }
                    lastModelErr = err
                    break
                }

                if (modelSucceeded || stoppingFlag || !GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                        modelCooldowns = GeminiVoiceCascadeHelper.recordSuccess(modelCooldowns, model)
                        drainPlaybackBeforeRelease()
                    }
                    completedCleanly = true
                    break
                }
                val err = lastModelErr ?: IllegalStateException("Live voice connection closed unexpectedly")
                lastErr = err
                modelCooldowns = GeminiVoiceCascadeHelper.recordFailure(modelCooldowns, model, err.message, currentTimeMillis())
                AppLog.w(LogTags.VOICE, "$model live voice failed (${err.message}) -> trying next candidate")
                if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    cleanupHardware()
                }
            }

            if (!GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) return@launch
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
        val clean = text.replace(HIDDEN_CHARS_RE, "").trim()
        if (clean.isEmpty() || !_voiceState.value.active) return
        AppLog.i(LogTags.VOICE, "Sending quick text turn into Live Voice session: '${clean.take(80)}'")
        PlatformVoiceAudio.flushPlayback()
        textPromptChannel.trySend(clean)
    }

    private companion object {
        val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")
    }

    fun stop() {
        AppLog.i(LogTags.VOICE, "User requested Live Voice stop")
        stopInternal(resetUi = true)
    }

    private fun stopInternal(resetUi: Boolean) {
        sessionEpoch++
        stoppingFlag = true
        val ws = activeWs
        val isLive = activeIsLiveInteractions
        activeWs = null
        if (ws != null) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    if (isLive) {
                        ws.send(Frame.Text(GeminiLiveProtocol.LIVE_INTERACTION_COMPLETE_JSON))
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
        if (stoppingFlag || maxWaitMs <= 0L || !PlatformVoiceAudio.isPlaybackQueueActive()) return
        val started = currentTimeMillis()
        while (!stoppingFlag && PlatformVoiceAudio.isPlaybackQueueActive() && (currentTimeMillis() - started) < maxWaitMs) {
            delay(120L)
        }
    }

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
                val aiSpeakingOnSpeaker =
                    PlatformVoiceAudio.isPlaybackQueueActive() && PlatformVoiceAudio.isUsingBuiltinSpeaker()
                val gated = GeminiLiveProtocol.applySpeakerEchoGate(
                    pcm16k = pcm16k,
                    rms = rms,
                    aiSpeakingOnSpeaker = aiSpeakingOnSpeaker,
                    loudBargeInFrames = loudBargeInFrames,
                )
                loudBargeInFrames = gated.nextLoudBargeInFrames
                micChannel.trySend(gated.frameToSend)
                _voiceState.update { cur -> if (cur.active) cur.copy(micLevel = gated.displayRms) else cur }
            }
        }
        AppLog.i(LogTags.VOICE, "Audio hardware started | capture=$capOk playback=$playOk speakerMode=${PlatformVoiceAudio.isUsingBuiltinSpeaker()}")
        return capOk && playOk
    }

    private fun commitVoiceTurn(
        pendingUser: StringBuilder,
        pendingAi: StringBuilder,
        model: String,
        tokensDelta: Int,
    ) {
        val u = pendingUser.toString().replace(HIDDEN_CHARS_RE, "").trim()
        val a = pendingAi.toString().replace(HIDDEN_CHARS_RE, "").trim()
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
        val safeTokens = tokensDelta.coerceAtLeast(0)
        onTurnCompleted(u, a, model, safeTokens)
    }

    private fun appendTranscript(sb: StringBuilder, chunk: String) {
        if (chunk.isEmpty()) return
        val merged = GeminiVoiceSessionHelper.mergeTranscriptChunk(sb.toString(), chunk)
        if (merged.length == sb.length && merged == sb.toString()) return
        sb.clear()
        sb.append(merged)
    }
}
