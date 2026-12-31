package com.personalaibot.trading.voice

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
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
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

internal class LiveReconnectSignal(message: String) : RuntimeException(message)

internal class VoiceTransportHooks(
    val json: Json,
    val voiceClient: HttpClient,
    val micChannel: Channel<ByteArray>,
    val textPromptChannel: Channel<String>,
    val isStopping: () -> Boolean,
    val onWsOpened: (DefaultClientWebSocketSession, Boolean) -> Unit,
    val startAudioHardware: () -> Boolean,
    val updateState: ((VoiceLiveState) -> VoiceLiveState) -> Unit,
    val onTokensUsed: (Int) -> Unit,
    val commitTurn: (StringBuilder, StringBuilder, String, Int) -> Unit,
    val appendTranscript: (StringBuilder, String) -> Unit,
)

/**
 * WebSocket transport runners (`BidiGenerateContent` & `Live Interactions`) extracted from
 * `GeminiLiveVoiceSession.kt` (Wave 72, Cycle 422) so both files stay comfortably `< 650` lines.
 */
internal object GeminiLiveTransportRunners {

    suspend fun runBidiVoiceSession(
        hooks: VoiceTransportHooks,
        apiKey: String,
        model: String,
        systemInstruction: String,
        voiceName: String,
        includeLowVadConfig: Boolean = true,
    ) {
        val t0 = currentTimeMillis()
        val wsUrl = "${GeminiLiveProtocol.BIDI_WS_PREFIX}$apiKey"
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

        hooks.voiceClient.webSocket(wsUrl) {
            hooks.onWsOpened(this, false)
            AppLog.i(LogTags.VOICE, "BidiVoice($model/$voiceName) WSS connected (${currentTimeMillis() - t0}ms), sending AUDIO setup (lowVad=$includeLowVadConfig)")

            val setupJson = GeminiLiveProtocol.buildBidiSetupJson(model, systemInstruction, voiceName, includeLowVadConfig)
            send(Frame.Text(setupJson))

            // Wait up to 12s for `setupComplete` before enabling mic
            val setupFrame = withTimeoutOrNull(12_000L) {
                while (isActive && !hooks.isStopping()) {
                    val f = incoming.receiveCatching().getOrNull() ?: return@withTimeoutOrNull null
                    val raw = GeminiLiveProtocol.decodeFrameText(f) ?: continue
                    val obj = GeminiLiveProtocol.parseJsonObjectOrNull(hooks.json, raw) ?: continue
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

            if (!hooks.startAudioHardware()) {
                throw IllegalStateException("Failed to initialize Android AudioRecord / AudioTrack")
            }
            hooks.updateState {
                it.copy(
                    status = VoiceLiveStatus.LISTENING,
                    modelUsed = model,
                    transport = "Bidi Audio WS (Free ∞)",
                    errorMessage = null,
                )
            }

            // Coroutine 1: Stream 16kHz PCM mic audio chunks continuously -> `realtimeInput.audio`
            val micSenderJob = launch {
                for (pcm in hooks.micChannel) {
                    if (!isActive || hooks.isStopping()) break
                    send(Frame.Text(GeminiLiveProtocol.buildBidiAudioFrame(pcm)))
                    chunksSent++
                    if (chunksSent == 1) {
                        AppLog.d(LogTags.VOICE, "BidiVoice($model) first 16kHz mic PCM chunk sent (${pcm.size}B)")
                    }
                }
            }

            // Coroutine 2: Optional quick-tap text prompts inside the voice call -> `clientContent`
            val textSenderJob = launch {
                for (prompt in hooks.textPromptChannel) {
                    if (!isActive || hooks.isStopping()) break
                    pendingUser.clear()
                    pendingUser.append(prompt)
                    hooks.updateState { it.copy(userTranscript = prompt) }
                    send(Frame.Text(GeminiLiveProtocol.buildBidiTextTurnJson(prompt)))
                }
            }

            try {
                while (isActive && !hooks.isStopping()) {
                    val recv = incoming.receiveCatching()
                    val frame = recv.getOrNull() ?: break
                    val raw = GeminiLiveProtocol.decodeFrameText(frame) ?: continue
                    val msg = GeminiLiveProtocol.parseJsonObjectOrNull(hooks.json, raw) ?: continue

                    // Usage token tracking for 65K TPM governor
                    val tot = GeminiLiveProtocol.extractBidiTotalTokens(msg)
                    if (tot != null && tot > lastTotalTokens) {
                        val delta = tot - lastTotalTokens
                        lastTotalTokens = tot
                        hooks.onTokensUsed(delta)
                        hooks.updateState { it.copy(tokensUsed = tot) }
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
                        hooks.commitTurn(pendingUser, pendingAi, model, 0)
                        hooks.updateState { it.copy(status = VoiceLiveStatus.LISTENING, speakerLevel = 0f, aiTranscript = "") }
                        continue
                    }

                    // Live User speech-to-text captions
                    val inTr = ((sc["inputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!inTr.isNullOrEmpty()) {
                        hooks.appendTranscript(pendingUser, inTr)
                        hooks.updateState { it.copy(userTranscript = pendingUser.toString().trim()) }
                    }

                    // Live AI output captions
                    val outTr = ((sc["outputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!outTr.isNullOrEmpty()) {
                        hooks.appendTranscript(pendingAi, outTr)
                        hooks.updateState { it.copy(aiTranscript = pendingAi.toString().trim()) }
                    }

                    // 24kHz PCM16 AI Audio Output chunks -> AudioTrack playback queue!
                    for (pcm24k in GeminiLiveProtocol.extractBidiAudioChunks(sc)) {
                        audioFramesRecv++
                        if (!firstAudioRecvLogged) {
                            firstAudioRecvLogged = true
                            AppLog.i(LogTags.VOICE, "BidiVoice($model) first 24kHz AI audio chunk received (${pcm24k.size}B)!")
                        }
                        PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm24k)
                        hooks.updateState { it.copy(status = VoiceLiveStatus.SPEAKING) }
                    }

                    if ((sc["generationComplete"] as? JsonPrimitive)?.contentOrNull == "true") {
                        AppLog.d(LogTags.VOICE, "BidiVoice($model) generationComplete=true | audioChunks=$audioFramesRecv aiChars=${pendingAi.length}")
                    }

                    // Turn complete -> commit conversation to Quant Chat + 5-Layer Memory!
                    val turnComplete = (sc["turnComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    if (turnComplete) {
                        AppLog.i(LogTags.VOICE, "BidiVoice($model) turnComplete | user='${pendingUser.toString().take(60)}' ai='${pendingAi.toString().take(80)}' audioChunks=$audioFramesRecv")
                        hooks.commitTurn(pendingUser, pendingAi, model, 0)
                        firstAudioRecvLogged = false
                        // Switch back to LISTENING smoothly once queued audio drains
                        if (!PlatformVoiceAudio.isPlaybackQueueActive()) {
                            hooks.updateState { it.copy(status = VoiceLiveStatus.LISTENING) }
                        }
                    }
                }
            } finally {
                micSenderJob.cancel()
                textSenderJob.cancel()
                // Commit any pending partial conversation before closing
                hooks.commitTurn(pendingUser, pendingAi, model, 0)
                val reason = withTimeoutOrNull(500L) { closeReason.await() }
                AppLog.i(LogTags.VOICE, "BidiVoice($model) closed | setup=$setupDone sentChunks=$chunksSent audioRecv=$audioFramesRecv goAway=$goAwayReceived close=${reason?.code}:${reason?.message}")
                if (!hooks.isStopping() && setupDone && reason != null && reason.code != CloseReason.Codes.NORMAL.code) {
                    unexpectedCloseCode = reason.code
                    unexpectedCloseMsg = "WS closed ${reason.code}: ${reason.message}"
                }
            }
        }
        if (retryWithoutVad && !hooks.isStopping()) {
            runBidiVoiceSession(hooks, apiKey, model, systemInstruction, voiceName, includeLowVadConfig = false)
            return
        }
        if (
            setupDone &&
            GeminiVoiceSessionHelper.shouldReconnect(
                reconnectRequested = goAwayReceived,
                stopping = hooks.isStopping(),
                attemptsUsed = 0,
                closeCode = unexpectedCloseCode,
            )
        ) {
            throw LiveReconnectSignal(unexpectedCloseMsg ?: "server requested goAway rotation")
        }
        if (unexpectedCloseMsg != null && !hooks.isStopping()) {
            throw IllegalStateException(unexpectedCloseMsg)
        }
    }

    suspend fun runLiveInteractionsVoiceSession(
        hooks: VoiceTransportHooks,
        apiKey: String,
        model: String,
        systemInstruction: String,
        voiceName: String,
        bcp47Lang: String,
    ) {
        val t0 = currentTimeMillis()
        var createResp = withTimeout(10_000L) {
            hooks.voiceClient.post(GeminiLiveProtocol.LIVE_INTERACTIONS_CREATE_URL) {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(GeminiLiveProtocol.buildLiveCreateBody(model, systemInstruction, voiceName, bcp47Lang, includeAudioConfig = true))
            }
        }
        var createRaw = createResp.bodyAsText()
        if (createResp.status.value == 400 && createRaw.contains("audio_config", ignoreCase = true)) {
            AppLog.w(LogTags.VOICE, "LiveVoice($model) create rejected audio_config (400), retrying with default audio_config")
            createResp = withTimeout(10_000L) {
                hooks.voiceClient.post(GeminiLiveProtocol.LIVE_INTERACTIONS_CREATE_URL) {
                    contentType(ContentType.Application.Json)
                    header("x-goog-api-key", apiKey)
                    setBody(GeminiLiveProtocol.buildLiveCreateBody(model, systemInstruction, voiceName, bcp47Lang, includeAudioConfig = false))
                }
            }
            createRaw = createResp.bodyAsText()
        }
        AppLog.i(LogTags.VOICE, "LiveVoice($model) POST /v1beta/interactions -> HTTP ${createResp.status.value} (${currentTimeMillis() - t0}ms)")
        if (createResp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${createResp.status.value}: ${createRaw.take(180)}")
        }
        val interactionId = (GeminiLiveProtocol.parseJsonObjectOrNull(hooks.json, createRaw)?.get("id") as? JsonPrimitive)
            ?.contentOrNull
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: throw IllegalStateException("Missing interaction id")

        val pendingUser = StringBuilder()
        val pendingAi = StringBuilder()
        var lastTotalTokens = 0
        var chunksSent = 0
        var audioFramesRecv = 0
        var reconnectRequested = false
        var liveCloseCode: Short? = null

        hooks.voiceClient.webSocket(
            urlString = GeminiLiveProtocol.LIVE_INTERACTIONS_WS_URL,
            request = {
                header("x-goog-api-key", apiKey)
                header("api-revision", GeminiLiveProtocol.GEMINI_API_REVISION)
            },
        ) {
            hooks.onWsOpened(this, true)
            send(Frame.Text(GeminiLiveProtocol.buildLiveConnectJson(interactionId)))

            // Wait for interaction.connected
            val connected = withTimeoutOrNull(12_000L) {
                while (isActive && !hooks.isStopping()) {
                    val f = incoming.receiveCatching().getOrNull() ?: return@withTimeoutOrNull false
                    val raw = GeminiLiveProtocol.decodeFrameText(f) ?: continue
                    val root = GeminiLiveProtocol.parseJsonObjectOrNull(hooks.json, raw) ?: continue
                    val events = GeminiLiveProtocol.unwrapLiveEvents(root)
                    if (events.any { (it["event_type"] as? JsonPrimitive)?.contentOrNull == "interaction.connected" }) {
                        return@withTimeoutOrNull true
                    }
                    val errEv = events.firstOrNull { (it["event_type"] as? JsonPrimitive)?.contentOrNull == "error" }
                    if (errEv != null) {
                        val (_, msg) = GeminiLiveProtocol.extractLiveError(errEv, defaultMessage = "error")
                        throw IllegalStateException("LiveVoice connect error: $msg")
                    }
                }
                false
            } ?: false

            if (!connected) {
                throw IllegalStateException("LiveVoice($model) timed out waiting for interaction.connected")
            }

            if (!hooks.startAudioHardware()) {
                throw IllegalStateException("Failed to initialize Android AudioRecord / AudioTrack")
            }
            AppLog.i(LogTags.VOICE, "LiveVoice($model) CONNECTED (${currentTimeMillis() - t0}ms) -> mic + speaker active")
            hooks.updateState {
                it.copy(
                    status = VoiceLiveStatus.LISTENING,
                    modelUsed = model,
                    transport = "Live Interactions WS",
                    errorMessage = null,
                )
            }

            val micSenderJob = launch {
                for (pcm in hooks.micChannel) {
                    if (!isActive || hooks.isStopping()) break
                    send(Frame.Text(GeminiLiveProtocol.buildLiveAudioAppendFrame(pcm)))
                    chunksSent++
                }
            }

            val textSenderJob = launch {
                for (prompt in hooks.textPromptChannel) {
                    if (!isActive || hooks.isStopping()) break
                    pendingUser.clear()
                    pendingUser.append(prompt)
                    hooks.updateState { it.copy(userTranscript = prompt) }
                    send(Frame.Text(GeminiLiveProtocol.buildLiveTextInputJson(prompt)))
                }
            }

            try {
                while (isActive && !hooks.isStopping()) {
                    val f = incoming.receiveCatching().getOrNull() ?: break
                    val raw = GeminiLiveProtocol.decodeFrameText(f) ?: continue
                    val root = GeminiLiveProtocol.parseJsonObjectOrNull(hooks.json, raw) ?: continue
                    val events = GeminiLiveProtocol.unwrapLiveEvents(root)

                    for (ev in events) {
                        val evType = (ev["event_type"] as? JsonPrimitive)?.contentOrNull ?: continue
                        when (evType) {
                            "output.audio.append" -> {
                                val pcm24k = GeminiLiveProtocol.decodeLiveAudioChunk(ev)
                                if (pcm24k != null) {
                                    audioFramesRecv++
                                    PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm24k)
                                    hooks.updateState { it.copy(status = VoiceLiveStatus.SPEAKING) }
                                }
                            }
                            "interaction.requires_reconnection" -> {
                                reconnectRequested = true
                                AppLog.w(LogTags.VOICE, "LiveVoice($model) server requested reconnection")
                            }
                            "output.interrupted" -> {
                                AppLog.i(LogTags.VOICE, "LiveVoice($model) output.interrupted -> flushing playback")
                                PlatformVoiceAudio.flushPlayback()
                                hooks.commitTurn(pendingUser, pendingAi, model, 0)
                                hooks.updateState { it.copy(status = VoiceLiveStatus.LISTENING, speakerLevel = 0f, aiTranscript = "") }
                            }
                            "output.transcript.delta", "output.transcript.stop" -> {
                                val source = (ev["source"] as? JsonPrimitive)?.contentOrNull ?: "model"
                                val txt = (ev["text"] as? JsonPrimitive)?.contentOrNull
                                if (!txt.isNullOrEmpty()) {
                                    if (source == "user") {
                                        hooks.appendTranscript(pendingUser, txt)
                                        hooks.updateState { it.copy(userTranscript = pendingUser.toString().trim()) }
                                    } else {
                                        hooks.appendTranscript(pendingAi, txt)
                                        hooks.updateState { it.copy(aiTranscript = pendingAi.toString().trim()) }
                                    }
                                }
                            }
                            "interaction.status_update" -> {
                                val tot = GeminiLiveProtocol.extractLiveTotalTokens(ev)
                                if (tot != null && tot > lastTotalTokens) {
                                    val delta = tot - lastTotalTokens
                                    lastTotalTokens = tot
                                    hooks.onTokensUsed(delta)
                                    hooks.updateState { it.copy(tokensUsed = tot) }
                                }
                                val st = (ev["status"] as? JsonPrimitive)?.contentOrNull
                                if (st == "idle") {
                                    hooks.commitTurn(pendingUser, pendingAi, model, 0)
                                    if (!PlatformVoiceAudio.isPlaybackQueueActive()) {
                                        hooks.updateState { it.copy(status = VoiceLiveStatus.LISTENING) }
                                    }
                                }
                            }
                            "error" -> {
                                val (code, msg) = GeminiLiveProtocol.extractLiveError(ev)
                                throw IllegalStateException("$code: $msg")
                            }
                        }
                    }
                }
            } finally {
                micSenderJob.cancel()
                textSenderJob.cancel()
                hooks.commitTurn(pendingUser, pendingAi, model, 0)
                liveCloseCode = withTimeoutOrNull(500L) { closeReason.await() }?.code
                AppLog.i(LogTags.VOICE, "LiveVoice($model) closed | sentChunks=$chunksSent audioRecv=$audioFramesRecv reconnect=$reconnectRequested close=$liveCloseCode")
            }
        }
        if (
            GeminiVoiceSessionHelper.shouldReconnect(
                reconnectRequested = reconnectRequested,
                stopping = hooks.isStopping(),
                attemptsUsed = 0,
                closeCode = liveCloseCode,
            )
        ) {
            throw LiveReconnectSignal("LiveVoice($model) reconnect=$reconnectRequested close=$liveCloseCode")
        }
    }
}
