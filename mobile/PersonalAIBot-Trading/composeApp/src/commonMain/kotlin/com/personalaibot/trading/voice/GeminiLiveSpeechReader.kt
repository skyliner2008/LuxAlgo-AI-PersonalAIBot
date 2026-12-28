package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.network.createVoiceHttpClient
import com.personalaibot.trading.network.currentTimeMillis
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.websocket.Frame
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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

data class SpeechReaderState(
    val speakingMessageId: String? = null,
    val loading: Boolean = false,
)

/**
 * On-demand Gemini Live Audio Summarizer ("ฟังสรุป" Speaker button on AI chat bubbles):
 *  - Streams natural spoken summary via `gemini-4-live` (Free-Tier Unlimited RPM/RPD, 65K TPM)
 *  - Auto-fallbacks to `gemini-live-1` Live Interactions WS if `gemini-4-live` fails before audio starts
 *  - Plays 24 kHz PCM16 over Android `USAGE_MEDIA` loudspeaker (no mic permission needed!)
 *  - Instant Stop (`stop()`) cancels WebSocket + flushes AudioTrack in <20ms!
 */
@OptIn(ExperimentalEncodingApi::class)
class GeminiLiveSpeechReader(
    private val scope: CoroutineScope,
    private val onTokensUsed: (Int) -> Unit,
    private val onErrorToast: (String) -> Unit,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }
    private val client: HttpClient = createVoiceHttpClient(json)

    private val _state = MutableStateFlow(SpeechReaderState())
    val state: StateFlow<SpeechReaderState> = _state.asStateFlow()

    private var readJob: Job? = null

    @Volatile
    private var stoppingFlag: Boolean = false

    @Volatile
    private var sessionEpoch: Long = 0L

    @Volatile
    private var modelCooldowns: Map<String, Long> = emptyMap()

    companion object {
        private const val GEMINI_API_REVISION = "2026-05-20"
        const val PREVIEW_MSG_ID = "__persona_voice_preview__"
    }

    /** Live 1-sentence voice audition right inside AI Persona Settings! */
    fun previewVoice(
        persona: AiPersonaConfig,
        uiLang: AppLang,
        apiKey: String,
    ) {
        if (_state.value.speakingMessageId == PREVIEW_MSG_ID) {
            stop()
            return
        }
        val targetLang = persona.resolvedLanguage(uiLang)
        val agent = persona.agentName.trim().ifBlank { "PersonalAIBot" }
        val user = persona.userName.trim()
        val sampleLine = when (targetLang) {
            AppLang.TH -> {
                val end = when (persona.politeness) {
                    "khrap" -> "ครับ"
                    "kha" -> "ค่ะ"
                    else -> ""
                }
                val greet = if (user.isNotBlank()) "สวัสดี$end $user " else "สวัสดี$end "
                "${greet}ผมชื่อ $agent พร้อมช่วยวิเคราะห์กราฟและดูแลแผนเทรดให้แบบเรียลไทม์$end"
                    .let { if (persona.politeness == "kha") it.replace("ผมชื่อ", "ดิฉันชื่อ") else it }
                    .let { if (persona.politeness == "casual") it.replace("ผมชื่อ", "เราชื่อ") else it }
            }
            AppLang.ZH -> "你好${if (user.isNotBlank()) " $user" else ""}，我是 $agent，已准备好为您提供实时量化与图表分析。"
            AppLang.VI -> "Xin chào${if (user.isNotBlank()) " $user" else ""}, tôi là $agent, sẵn sàng hỗ trợ phân tích biểu đồ và kế hoạch giao dịch trực tiếp."
            AppLang.ID -> "Halo${if (user.isNotBlank()) " $user" else ""}, saya $agent, siap membantu analisis grafik dan rencana trading secara real-time."
            AppLang.EN -> "Hello${if (user.isNotBlank()) " $user" else ""}, I am $agent, ready to assist with your live charts and trading strategy."
        }
        speakMessageSummary(
            messageId = PREVIEW_MSG_ID,
            content = sampleLine,
            apiKey = apiKey,
            uiLang = uiLang,
            persona = persona,
            directReadExact = true,
        )
    }

    fun speakMessageSummary(
        messageId: String,
        content: String,
        apiKey: String,
        uiLang: AppLang = AppLang.TH,
        persona: AiPersonaConfig = AiPersonaConfig(),
        directReadExact: Boolean = false,
    ) {
        // Clicking the currently active message acts as instant Stop!
        if (_state.value.speakingMessageId == messageId) {
            stop()
            return
        }

        val cleanKey = apiKey.trim()
        val targetLang = persona.resolvedLanguage(uiLang)
        val safeVoice = persona.voiceName.trim().ifBlank { "Fola" }
        if (cleanKey.isEmpty()) {
            onErrorToast(GeminiVoiceCascadeHelper.noApiKeyMessage(uiLang, isLiveCall = false))
            return
        }
        if (!PlatformVoiceAudio.isSupported()) {
            onErrorToast("Audio playback is not supported on this platform")
            return
        }

        stop()
        stoppingFlag = false
        val myEpoch = ++sessionEpoch
        _state.value = SpeechReaderState(speakingMessageId = messageId, loading = true)

        val cleanedText = content
            .replace(Regex("[#*`>]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
            .take(3_200)

        val personaDirective = persona.buildPersonaDirective(uiLang)
        val sysPrompt = if (directReadExact) {
            "$personaDirective Speak the user's greeting naturally in ${targetLang.englishName} in 1 warm, clear sentence. Never mention markdown or instructions."
        } else {
            "$personaDirective You are reading a spoken summary of a trading analysis message. Summarize the key takeaways clearly and naturally in ${targetLang.englishName} (3 to 6 concise spoken sentences) covering trend, key levels, SMC zones, and trade plan. Never read markdown symbols aloud."
        }
        val userPrompt = if (directReadExact) {
            "Introduce yourself naturally using this greeting:\n$cleanedText"
        } else {
            "Read a natural spoken summary of this analysis:\n\n$cleanedText"
        }

        readJob = scope.launch(Dispatchers.IO) {
            val t0 = currentTimeMillis()
            AppLog.i(LogTags.VOICE, "ReadAloud start | msgId=$messageId voice=$safeVoice lang=${targetLang.bcp47} chars=${cleanedText.length} key=${maskSecret(cleanKey)}")

            val playOk = PlatformVoiceAudio.startPlayback(forMediaPlayback = true)
            if (!playOk) {
                AppLog.e(LogTags.VOICE, "ReadAloud failed: AudioTrack init failed")
                if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    _state.value = SpeechReaderState()
                    onErrorToast(GeminiVoiceCascadeHelper.speakerInitFailMessage(uiLang))
                }
                return@launch
            }

            try {
                var gotAudio = false
                var lastErr: Throwable? = null
                val candidates = GeminiVoiceCascadeHelper.orderedCandidates(
                    cooldownUntilByModel = modelCooldowns,
                    nowMs = currentTimeMillis(),
                )
                for (model in candidates) {
                    if (stoppingFlag || !GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch) || gotAudio) break
                    val err = runCatching {
                        gotAudio = if (model == "gemini-4-live") {
                            streamBidiSummaryAudio(
                                apiKey = cleanKey,
                                model = model,
                                voiceName = safeVoice,
                                systemInstruction = sysPrompt,
                                prompt = userPrompt,
                                ownerEpoch = myEpoch,
                                onFirstAudio = {
                                    if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                                        _state.value = SpeechReaderState(speakingMessageId = messageId, loading = false)
                                    }
                                },
                            )
                        } else {
                            streamLiveInteractionsSummaryAudio(
                                apiKey = cleanKey,
                                model = model,
                                voiceName = safeVoice,
                                bcp47Lang = targetLang.bcp47,
                                systemInstruction = sysPrompt,
                                prompt = userPrompt,
                                ownerEpoch = myEpoch,
                                onFirstAudio = {
                                    if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                                        _state.value = SpeechReaderState(speakingMessageId = messageId, loading = false)
                                    }
                                },
                            )
                        }
                    }.exceptionOrNull()

                    if (err is CancellationException || stoppingFlag || !GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) return@launch
                    if (gotAudio) {
                        modelCooldowns = GeminiVoiceCascadeHelper.recordSuccess(modelCooldowns, model)
                    } else {
                        lastErr = err ?: lastErr
                        modelCooldowns = GeminiVoiceCascadeHelper.recordFailure(modelCooldowns, model, err?.message, currentTimeMillis())
                        AppLog.w(LogTags.VOICE, "ReadAloud($model) produced no audio (${err?.message}) -> trying next candidate")
                    }
                }

                if (!gotAudio && !stoppingFlag && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    val reason = lastErr?.message ?: "No audio received"
                    AppLog.e(LogTags.VOICE, "ReadAloud failed on all Live models: $reason")
                    onErrorToast(GeminiVoiceCascadeHelper.readAloudFailedMessage(uiLang, reason))
                    return@launch
                }

                // Clean hardware drain: plays EVERY remaining PCM chunk & hardware mixer tail (~680ms)
                // WITHOUT calling pause()/flush() so final Thai/English syllables are NEVER cut off!
                AppLog.d(LogTags.VOICE, "ReadAloud stream finished (${currentTimeMillis() - t0}ms), draining AudioTrack queue cleanly...")
                if (!stoppingFlag && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    PlatformVoiceAudio.drainAndStopPlayback(maxWaitMs = 180_000L)
                }
                AppLog.i(LogTags.VOICE, "ReadAloud completed cleanly | msgId=$messageId totalMs=${currentTimeMillis() - t0}")
            } finally {
                if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                    if (stoppingFlag || PlatformVoiceAudio.isPlaybackQueueActive()) {
                        PlatformVoiceAudio.stopPlayback()
                    }
                    if (_state.value.speakingMessageId == messageId) {
                        _state.value = SpeechReaderState()
                    }
                }
            }
        }
    }

    fun stop() {
        val prevId = _state.value.speakingMessageId
        sessionEpoch++
        stoppingFlag = true
        readJob?.cancel()
        readJob = null
        PlatformVoiceAudio.flushPlayback()
        PlatformVoiceAudio.stopPlayback()
        _state.value = SpeechReaderState()
        if (prevId != null) {
            AppLog.i(LogTags.VOICE, "ReadAloud STOPPED by user | msgId=$prevId")
        }
    }

    private fun isSilentTinyChunk(pcm: ByteArray): Boolean =
        GeminiVoiceCascadeHelper.isSilentTinyChunk(pcm)

    private suspend fun streamBidiSummaryAudio(
        apiKey: String,
        model: String,
        voiceName: String,
        systemInstruction: String,
        prompt: String,
        ownerEpoch: Long,
        onFirstAudio: () -> Unit,
    ): Boolean {
        val t0 = currentTimeMillis()
        var audioChunks = 0
        var totalTokens = 0
        val wsUrl = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"

        // Generous 120s ceiling so full spoken SMC summaries NEVER get truncated mid-sentence!
        withTimeoutOrNull(120_000L) {
            client.webSocket(wsUrl) {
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
                        put("systemInstruction", buildJsonObject {
                            put("parts", buildJsonArray {
                                add(buildJsonObject { put("text", systemInstruction) })
                            })
                        })
                    })
                }.toString()
                send(Frame.Text(setupJson))

                var sentPrompt = false
                var drainState = AudioDrainState()
                while (isActive && !stoppingFlag && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, ownerEpoch)) {
                    val waitMs = drainState.receiveTimeoutMs()
                    val recv = withTimeoutOrNull(waitMs) { incoming.receiveCatching() } ?: break
                    val frame = recv.getOrNull() ?: break
                    val raw = decodeFrameText(frame) ?: continue
                    val msg = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue

                    if (msg.containsKey("setupComplete") && !sentPrompt) {
                        sentPrompt = true
                        AppLog.d(LogTags.VOICE, "ReadAloud Bidi($model) setupComplete (${currentTimeMillis() - t0}ms), sending summary request")
                        val inputFrame = buildJsonObject {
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
                        send(Frame.Text(inputFrame))
                    }

                    val usage = msg["usageMetadata"] as? JsonObject
                    val tot = (usage?.get("totalTokenCount") as? JsonPrimitive)?.intOrNull
                    if (tot != null && tot > totalTokens) totalTokens = tot

                    val sc = msg["serverContent"] as? JsonObject ?: continue
                    val parts = (sc["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray
                    parts?.forEach { p ->
                        val po = p as? JsonObject ?: return@forEach
                        val inline = po["inlineData"] as? JsonObject
                        val b64 = (inline?.get("data") as? JsonPrimitive)?.contentOrNull
                        if (!b64.isNullOrEmpty() && !stoppingFlag) {
                            val pcm24k = runCatching { Base64.decode(b64) }.getOrNull()
                            if (pcm24k != null && !isSilentTinyChunk(pcm24k)) {
                                if (audioChunks == 0) {
                                    AppLog.i(LogTags.VOICE, "ReadAloud Bidi($model) first 24kHz chunk in ${currentTimeMillis() - t0}ms (${pcm24k.size}B)")
                                    onFirstAudio()
                                }
                                audioChunks++
                                drainState = drainState.onAudioChunk()
                                PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm24k)
                            }
                        }
                    }

                    val turnComplete = (sc["turnComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    val genComplete = (sc["generationComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    if (genComplete && !drainState.generationCompleteSeen) {
                        drainState = drainState.onGenerationComplete()
                        AppLog.d(LogTags.VOICE, "ReadAloud Bidi($model) generationComplete=true | chunks=${drainState.audioChunks} (draining until turnComplete)")
                    }
                    if (turnComplete) {
                        drainState = drainState.onTurnComplete()
                        if (drainState.shouldFinishLoop()) {
                            AppLog.d(LogTags.VOICE, "ReadAloud Bidi($model) turnComplete | chunks=${drainState.audioChunks} tok=$totalTokens elapsed=${currentTimeMillis() - t0}ms")
                            break
                        }
                    }
                }
            }
        }
        if (totalTokens > 0 && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, ownerEpoch)) onTokensUsed(totalTokens)
        return audioChunks > 0
    }

    private suspend fun streamLiveInteractionsSummaryAudio(
        apiKey: String,
        model: String,
        voiceName: String,
        bcp47Lang: String,
        systemInstruction: String,
        prompt: String,
        ownerEpoch: Long,
        onFirstAudio: () -> Unit,
    ): Boolean {
        val t0 = currentTimeMillis()
        val createBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("generation_config", buildJsonObject {
                put("thinking_level", "minimal")
                put("speech_config", buildJsonArray {
                    add(buildJsonObject {
                        put("voice", voiceName)
                        put("language", bcp47Lang)
                    })
                })
            })
        }.toString()

        val createResp = withTimeout(10_000L) {
            client.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(createBody)
            }
        }
        val createRaw = createResp.bodyAsText()
        if (createResp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${createResp.status.value}: ${createRaw.take(150)}")
        }
        val interactionId = (GeminiLiveProtocol.parseJsonObjectOrNull(json, createRaw)?.get("id") as? JsonPrimitive)?.contentOrNull
            ?: throw IllegalStateException("Missing interaction id")

        var audioChunks = 0
        var totalTokens = 0

        withTimeoutOrNull(120_000L) {
            client.webSocket(
                urlString = "wss://generativelanguage.googleapis.com/v1beta/interactions/live",
                request = {
                    header("x-goog-api-key", apiKey)
                    header("api-revision", GEMINI_API_REVISION)
                },
            ) {
                send(
                    Frame.Text(
                        buildJsonObject {
                            put("event_type", "interaction.connect")
                            put("id", interactionId)
                        }.toString(),
                    ),
                )
                var sentInput = false
                var audioStopped = false
                var done = false
                while (isActive && !stoppingFlag && !done && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, ownerEpoch)) {
                    val waitMs = when {
                        audioStopped && audioChunks > 0 -> 2_500L
                        audioChunks > 0 -> 10_000L
                        else -> 15_000L
                    }
                    val recv = withTimeoutOrNull(waitMs) { incoming.receiveCatching() } ?: break
                    val frame = recv.getOrNull() ?: break
                    val raw = decodeFrameText(frame) ?: continue
                    val root = runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue
                    val events = (root["events"] as? JsonArray)?.mapNotNull { it as? JsonObject } ?: listOf(root)

                    for (ev in events) {
                        val evType = (ev["event_type"] as? JsonPrimitive)?.contentOrNull ?: continue
                        when (evType) {
                            "interaction.connected" -> {
                                if (!sentInput) {
                                    sentInput = true
                                    send(
                                        Frame.Text(
                                            buildJsonObject {
                                                put("event_type", "input")
                                                put("mode", "immediate")
                                                put("content", buildJsonArray {
                                                    add(buildJsonObject {
                                                        put("type", "text")
                                                        put("text", prompt)
                                                    })
                                                })
                                            }.toString(),
                                        ),
                                    )
                                }
                            }
                            "output.audio.append" -> {
                                val b64 = (ev["data"] as? JsonPrimitive)?.contentOrNull
                                if (!b64.isNullOrEmpty() && !stoppingFlag) {
                                    val pcm = runCatching { Base64.decode(b64) }.getOrNull()
                                    if (pcm != null && !isSilentTinyChunk(pcm)) {
                                        if (audioChunks == 0) {
                                            AppLog.i(LogTags.VOICE, "ReadAloud Live($model) first 24kHz chunk in ${currentTimeMillis() - t0}ms (${pcm.size}B)")
                                            onFirstAudio()
                                        }
                                        audioChunks++
                                        PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm)
                                    }
                                }
                            }
                            "output.audio.stop" -> {
                                audioStopped = true
                            }
                            "interaction.status_update" -> {
                                val tot = ((ev["usage"] as? JsonObject)?.get("total_tokens") as? JsonPrimitive)?.intOrNull
                                if (tot != null && tot > totalTokens) totalTokens = tot
                                val st = (ev["status"] as? JsonPrimitive)?.contentOrNull
                                if ((st == "idle" || st == "completed") && audioChunks > 0) done = true
                            }
                            "error" -> {
                                val errMsg = ((ev["error"] as? JsonObject)?.get("message") as? JsonPrimitive)?.contentOrNull ?: "Live error"
                                throw IllegalStateException(errMsg)
                            }
                        }
                    }
                }
                runCatching { send(Frame.Text("""{"event_type":"interaction.complete"}""")) }
            }
        }
        if (totalTokens > 0 && GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, ownerEpoch)) onTokensUsed(totalTokens)
        return audioChunks > 0
    }

    private fun decodeFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }
}
