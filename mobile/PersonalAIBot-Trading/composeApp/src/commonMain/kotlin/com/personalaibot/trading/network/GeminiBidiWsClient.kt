package com.personalaibot.trading.network

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.websocket.Frame
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * BidiGenerateContent WebSocket transport helper extracted from `GeminiMarketRestClient` (Wave 98 Cycle 556).
 */
internal class GeminiBidiWsClient(
    private val client: HttpClient,
    private val json: Json,
) {
    suspend fun callBidiGenerateContentWs(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        estTokens: Int,
        voiceName: String = "Fola",
        useTextModality: Boolean = false,
    ): Pair<String, Int> {
        val t0 = currentTimeMillis()
        val modeLabel = if (useTextModality) "TEXT" else "AUDIO"
        val directText = StringBuilder()
        val transcriptText = StringBuilder()
        var usageTokens = 0
        var closeError: String? = null
        var frameCount = 0
        var firstChunkMs = -1L
        val wsUrl = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"

        withTimeoutOrNull(75_000L) {
            client.webSocket(wsUrl) {
                AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) connected (${currentTimeMillis() - t0}ms), sending setup")
                val setupFrame = buildJsonObject {
                    put("setup", buildJsonObject {
                        put("model", "models/$model")
                        put("generationConfig", buildJsonObject {
                            put("responseModalities", buildJsonArray { add(modeLabel) })
                            put("thinkingConfig", buildJsonObject { put("thinkingLevel", "MINIMAL") })
                            if (!useTextModality) {
                                put("speechConfig", buildJsonObject {
                                    put("voiceConfig", buildJsonObject {
                                        put("prebuiltVoiceConfig", buildJsonObject { put("voiceName", voiceName.ifBlank { "Fola" }) })
                                    })
                                })
                            }
                        })
                        if (!useTextModality) {
                            put("outputAudioTranscription", buildJsonObject {})
                        }
                        put("systemInstruction", buildJsonObject {
                            put("parts", buildJsonArray {
                                add(buildJsonObject { put("text", systemInstruction) })
                            })
                        })
                    })
                }.toString()
                send(Frame.Text(setupFrame))

                var sentInput = false
                var generationCompleteSeen = false
                while (true) {
                    val hasOutput = directText.isNotEmpty() || transcriptText.isNotEmpty()
                    val frameWaitMs = when {
                        generationCompleteSeen && hasOutput -> 2_500L
                        hasOutput -> 8_000L
                        else -> 12_000L
                    }
                    val recv = withTimeoutOrNull(frameWaitMs) { incoming.receiveCatching() }
                    if (recv == null) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) frameWait=${frameWaitMs}ms expired (genDone=$generationCompleteSeen, frames=$frameCount, direct=${directText.length}, transcript=${transcriptText.length})")
                        break
                    }
                    val frame = recv.getOrNull()
                    if (frame == null) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) channel closed (frames=$frameCount, direct=${directText.length}, transcript=${transcriptText.length})")
                        break
                    }
                    frameCount++

                    // CRITICAL: Google BidiGenerateContent sends UTF-8 JSON inside Frame.Binary!
                    val rawTxt = GeminiMarketWsParsing.decodeWsFrameText(frame) ?: continue
                    val msg = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue

                    if (msg.containsKey("setupComplete") && !sentInput) {
                        sentInput = true
                        val inputType = if (model == "gemini-4-live") "clientContent(turnComplete=true)" else "realtimeInput.text"
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) setupComplete (${currentTimeMillis() - t0}ms) -> sending $inputType (${prompt.length} chars)")
                        val inputFrame = if (model == "gemini-4-live") {
                            buildJsonObject {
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
                        } else {
                            buildJsonObject {
                                put("realtimeInput", buildJsonObject { put("text", prompt) })
                            }.toString()
                        }
                        send(Frame.Text(inputFrame))
                    }

                    val usage = msg["usageMetadata"] as? JsonObject
                    val tot = (usage?.get("totalTokenCount") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                    if (tot != null && tot > 0) usageTokens = tot

                    val sc = msg["serverContent"] as? JsonObject ?: continue
                    val parts = (sc["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray
                    parts?.forEach { p ->
                        val po = p as? JsonObject ?: return@forEach
                        if ((po["thought"] as? JsonPrimitive)?.contentOrNull == "true") return@forEach
                        val t = (po["text"] as? JsonPrimitive)?.contentOrNull
                        if (!t.isNullOrEmpty()) {
                            if (firstChunkMs < 0L) {
                                firstChunkMs = currentTimeMillis() - t0
                                AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) first direct text at ${firstChunkMs}ms")
                            }
                            directText.append(t)
                        }
                    }
                    val outTr = ((sc["outputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!outTr.isNullOrEmpty()) {
                        if (firstChunkMs < 0L) {
                            firstChunkMs = currentTimeMillis() - t0
                            AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) first transcript chunk at ${firstChunkMs}ms")
                        }
                        transcriptText.append(outTr)
                    }

                    if ((sc["generationComplete"] as? JsonPrimitive)?.contentOrNull == "true" && !generationCompleteSeen) {
                        generationCompleteSeen = true
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) generationComplete=true at ${currentTimeMillis() - t0}ms (chars=${directText.length + transcriptText.length})")
                    }
                    val turnComplete = (sc["turnComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    val interactionStatus = (sc["interactionStatus"] as? JsonPrimitive)?.contentOrNull
                    val turnDone = turnComplete || interactionStatus == "IDLE"
                    if (turnDone && (directText.isNotEmpty() || transcriptText.isNotEmpty())) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) turnDone (turnComplete=$turnComplete status=$interactionStatus) at ${currentTimeMillis() - t0}ms")
                        break
                    }
                }

                if (directText.isEmpty() && transcriptText.isEmpty()) {
                    val reason = withTimeoutOrNull(1_000L) { closeReason.await() }
                    if (reason != null) {
                        closeError = "WS closed ${reason.code}: ${reason.message}"
                        AppLog.w(LogTags.GEMINI, "BidiWS($model/$modeLabel) $closeError")
                    }
                }
            }
        }

        val finalText = directText.toString().trim().ifEmpty { transcriptText.toString().trim() }
        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) finished | frames=$frameCount firstChunkMs=$firstChunkMs directChars=${directText.length} transcriptChars=${transcriptText.length} tok=$usageTokens elapsed=${currentTimeMillis() - t0}ms")
        if (finalText.isNotEmpty()) {
            return finalText to (if (usageTokens > 0) usageTokens else estTokens)
        }
        throw IllegalStateException(closeError ?: "Timed out waiting for response")
    }
}
