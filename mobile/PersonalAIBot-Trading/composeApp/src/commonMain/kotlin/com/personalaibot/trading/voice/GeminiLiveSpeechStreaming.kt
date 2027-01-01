package com.personalaibot.trading.voice

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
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
import kotlinx.coroutines.isActive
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
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi

/**
 * Gemini Live WebSocket audio streaming protocol helpers for [GeminiLiveSpeechReader].
 * Extracted in Wave 95, Cycle 541 — strict acyclic DAG, zero API/behavior drift.
 */
@OptIn(ExperimentalEncodingApi::class)
internal object GeminiLiveSpeechStreaming {
    private const val GEMINI_API_REVISION = "2026-05-20"

    suspend fun streamBidiSummaryAudio(
        client: HttpClient,
        json: Json,
        apiKey: String,
        model: String,
        voiceName: String,
        systemInstruction: String,
        prompt: String,
        isStopping: () -> Boolean,
        isCurrentEpoch: () -> Boolean,
        onFirstAudio: () -> Unit,
        onTokensUsed: (Int) -> Unit,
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
                while (isActive && !isStopping() && isCurrentEpoch()) {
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
                        if (!b64.isNullOrEmpty() && !isStopping()) {
                            val pcm24k = runCatching { Base64.decode(b64) }.getOrNull()
                            if (pcm24k != null && !GeminiVoiceCascadeHelper.isSilentTinyChunk(pcm24k)) {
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
        if (totalTokens > 0 && isCurrentEpoch()) onTokensUsed(totalTokens)
        return audioChunks > 0
    }

    suspend fun streamLiveInteractionsSummaryAudio(
        client: HttpClient,
        json: Json,
        apiKey: String,
        model: String,
        voiceName: String,
        bcp47Lang: String,
        systemInstruction: String,
        prompt: String,
        isStopping: () -> Boolean,
        isCurrentEpoch: () -> Boolean,
        onFirstAudio: () -> Unit,
        onTokensUsed: (Int) -> Unit,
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
        val interactionId = (GeminiLiveProtocol.parseJsonObjectOrNull(json, createRaw)?.get("id") as? JsonPrimitive)
            ?.contentOrNull
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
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
                while (isActive && !isStopping() && !done && isCurrentEpoch()) {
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
                                if (!b64.isNullOrEmpty() && !isStopping()) {
                                    val pcm = runCatching { Base64.decode(b64) }.getOrNull()
                                    if (pcm != null && !GeminiVoiceCascadeHelper.isSilentTinyChunk(pcm)) {
                                        if (audioChunks == 0) {
                                            AppLog.i(LogTags.VOICE, "ReadAloud Live($model) first 24kHz chunk in ${currentTimeMillis() - t0}ms (${pcm.size}B)")
                                            onFirstAudio()
                                        }
                                        audioChunks++
                                        PlatformVoiceAudio.enqueuePlaybackPcm24k(pcm)
                                    }
                                }
                            }
                            "output.audio.stop" -> audioStopped = true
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
        if (totalTokens > 0 && isCurrentEpoch()) onTokensUsed(totalTokens)
        return audioChunks > 0
    }

    private fun decodeFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }
}
