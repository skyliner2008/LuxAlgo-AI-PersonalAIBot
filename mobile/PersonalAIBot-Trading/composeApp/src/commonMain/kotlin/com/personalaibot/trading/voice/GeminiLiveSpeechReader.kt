package com.personalaibot.trading.voice

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.network.createVoiceHttpClient
import com.personalaibot.trading.network.currentTimeMillis
import io.ktor.client.HttpClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlin.concurrent.Volatile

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
        const val PREVIEW_MSG_ID = "__persona_voice_preview__"
        private val MARKDOWN_STRIP_RE = Regex("[#*`>]+")
        private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")
        private val WS_COLLAPSE_RE = Regex("\\s+")
        private const val MAX_SUMMARY_CHARS = 3_200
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

        val cleanedRaw = content
            .replace(HIDDEN_CHARS_RE, " ")
            .replace(MARKDOWN_STRIP_RE, " ")
            .replace(WS_COLLAPSE_RE, " ")
            .trim()
        var clipEnd = minOf(cleanedRaw.length, MAX_SUMMARY_CHARS)
        if (clipEnd in 1 until cleanedRaw.length && cleanedRaw[clipEnd - 1].isHighSurrogate()) {
            clipEnd -= 1
        }
        val cleanedText = cleanedRaw.substring(0, clipEnd)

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
                            GeminiLiveSpeechStreaming.streamBidiSummaryAudio(
                                client = client,
                                json = json,
                                apiKey = cleanKey,
                                model = model,
                                voiceName = safeVoice,
                                systemInstruction = sysPrompt,
                                prompt = userPrompt,
                                isStopping = { stoppingFlag },
                                isCurrentEpoch = { GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch) },
                                onFirstAudio = {
                                    if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                                        _state.value = SpeechReaderState(speakingMessageId = messageId, loading = false)
                                    }
                                },
                                onTokensUsed = onTokensUsed,
                            )
                        } else {
                            GeminiLiveSpeechStreaming.streamLiveInteractionsSummaryAudio(
                                client = client,
                                json = json,
                                apiKey = cleanKey,
                                model = model,
                                voiceName = safeVoice,
                                bcp47Lang = targetLang.bcp47,
                                systemInstruction = sysPrompt,
                                prompt = userPrompt,
                                isStopping = { stoppingFlag },
                                isCurrentEpoch = { GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch) },
                                onFirstAudio = {
                                    if (GeminiVoiceSessionHelper.isCurrentEpoch(sessionEpoch, myEpoch)) {
                                        _state.value = SpeechReaderState(speakingMessageId = messageId, loading = false)
                                    }
                                },
                                onTokensUsed = onTokensUsed,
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
}
