package com.personalaibot.trading.network

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.websocket.Frame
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
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Gemini REST & Live WebSocket transport helpers extracted from `StandaloneMarketClient`.
 * Parsing & Bidi WS helpers extracted to `GeminiMarketRestParsing.kt` / `GeminiBidiWsClient.kt` (Wave 98 Cycle 556).
 */
internal class GeminiMarketRestClient(
    private val client: HttpClient,
    private val json: Json,
) {
    private val bidiWsClient = GeminiBidiWsClient(client, json)

    companion object {
        private const val GEMINI_API_REVISION = "2026-05-20"
    }

    suspend fun callLiveInteractionsWs(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        langCode: String,
        voiceName: String = "Fola",
        estTokens: Int,
    ): Pair<String, Int> {
        val createBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("generation_config", buildJsonObject {
                put("thinking_level", "minimal")
                put("speech_config", buildJsonArray {
                    add(buildJsonObject {
                        put("voice", voiceName.ifBlank { "Fola" })
                        put("language", GeminiMarketWsParsing.langCodeToBcp47(langCode))
                    })
                })
            })
        }.toString()

        val t0 = currentTimeMillis()
        val createResp = withTimeout(10_000L) {
            client.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(createBody)
            }
        }
        val createRaw = createResp.bodyAsText()
        AppLog.d(LogTags.GEMINI, "LiveWS($model) POST /v1beta/interactions -> HTTP ${createResp.status.value} (${currentTimeMillis() - t0}ms)")
        if (createResp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${createResp.status.value} ${GeminiMarketWsParsing.extractApiErrorMessage(json, createRaw)}")
        }
        val interactionId = (json.parseToJsonElement(createRaw).jsonObject["id"] as? JsonPrimitive)?.contentOrNull
            ?: throw IllegalStateException("No interaction id returned")
        AppLog.d(LogTags.GEMINI, "LiveWS($model) created interactionId=${interactionId.take(24)}..., opening WSS")

        val directText = StringBuilder()
        val transcriptMap = linkedMapOf<String, String>()
        var usageTokens = 0
        var fatalError: String? = null
        var frameCount = 0
        var firstChunkMs = -1L

        withTimeoutOrNull(75_000L) {
            client.webSocket(
                urlString = "wss://generativelanguage.googleapis.com/v1beta/interactions/live",
                request = {
                    header("x-goog-api-key", apiKey)
                    header("api-revision", GEMINI_API_REVISION)
                },
            ) {
                AppLog.d(LogTags.GEMINI, "LiveWS($model) WSS connected (${currentTimeMillis() - t0}ms), sending interaction.connect")
                send(
                    Frame.Text(
                        buildJsonObject {
                            put("event_type", "interaction.connect")
                            put("id", interactionId)
                        }.toString(),
                    ),
                )

                var sentTurn = false
                var audioStopped = false
                var finished = false
                while (!finished) {
                    val hasOutput = directText.isNotEmpty() || transcriptMap.isNotEmpty()
                    val frameWaitMs = when {
                        audioStopped && hasOutput -> 2_500L
                        hasOutput -> 8_000L
                        else -> 12_000L
                    }
                    val recv = withTimeoutOrNull(frameWaitMs) { incoming.receiveCatching() }
                    if (recv == null) {
                        AppLog.d(LogTags.GEMINI, "LiveWS($model) frameWait=${frameWaitMs}ms expired (audioStopped=$audioStopped, frames=$frameCount, chars=${directText.length + transcriptMap.values.sumOf { it.length }})")
                        break
                    }
                    val frame = recv.getOrNull()
                    if (frame == null) {
                        AppLog.d(LogTags.GEMINI, "LiveWS($model) incoming channel closed (frames=$frameCount)")
                        break
                    }
                    frameCount++
                    val rawTxt = GeminiMarketWsParsing.decodeWsFrameText(frame) ?: continue
                    val rootObj = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue
                    val events = (rootObj["events"] as? JsonArray)?.mapNotNull { it as? JsonObject } ?: listOf(rootObj)

                    for (ev in events) {
                        val evType = (ev["event_type"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                        if ((evType == "interaction.connected" || evType == "interaction.created") && !sentTurn) {
                            sentTurn = true
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) event=$evType -> sending text input (${prompt.length} chars)")
                            send(
                                Frame.Text(
                                    buildJsonObject {
                                        put("event_type", "input")
                                        put("content", buildJsonArray {
                                            add(buildJsonObject {
                                                put("type", "text")
                                                put("text", prompt)
                                            })
                                        })
                                        put("mode", "queue")
                                    }.toString(),
                                ),
                            )
                        } else if (evType == "error") {
                            val errObj = ev["error"] as? JsonObject
                            fatalError = (errObj?.get("message") as? JsonPrimitive)?.contentOrNull ?: rawTxt.take(180)
                            AppLog.w(LogTags.GEMINI, "LiveWS($model) server error event: $fatalError")
                            finished = true
                            break
                        } else if (evType == "output.transcript.delta" || evType == "output.transcript.stop") {
                            val src = (ev["source"] as? JsonPrimitive)?.contentOrNull ?: "model"
                            val tid = (ev["transcript_id"] as? JsonPrimitive)?.contentOrNull ?: "main"
                            val chunk = (ev["text"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            if (src == "model" && chunk.isNotEmpty()) {
                                if (firstChunkMs < 0L) {
                                    firstChunkMs = currentTimeMillis() - t0
                                    AppLog.d(LogTags.GEMINI, "LiveWS($model) first transcript chunk at ${firstChunkMs}ms")
                                }
                                val prev = transcriptMap[tid].orEmpty()
                                transcriptMap[tid] = GeminiAutoRouterHelper.mergeLiveTranscript(
                                    current = prev,
                                    chunk = chunk,
                                    isFinal = evType == "output.transcript.stop",
                                )
                            }
                        } else if (evType == "step.delta") {
                            val delta = ev["delta"] as? JsonObject
                            val dType = (delta?.get("type") as? JsonPrimitive)?.contentOrNull
                            val chunk = (delta?.get("text") as? JsonPrimitive)?.contentOrNull
                            if (dType == "text" && !chunk.isNullOrEmpty()) {
                                if (firstChunkMs < 0L) {
                                    firstChunkMs = currentTimeMillis() - t0
                                    AppLog.d(LogTags.GEMINI, "LiveWS($model) first text delta at ${firstChunkMs}ms")
                                }
                                directText.append(chunk)
                            }
                        } else if (evType == "output.audio.stop") {
                            audioStopped = true
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) output.audio.stop at ${currentTimeMillis() - t0}ms (draining transcript up to 2.5s)")
                        } else if (evType == "interaction.status_update") {
                            val u = ev["usage"] as? JsonObject
                            val tot = (u?.get("total_tokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                                ?: (u?.get("totalTokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                            if (tot != null && tot > 0) usageTokens = tot
                            val st = (ev["status"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) status_update=$st usage=$usageTokens")
                            if (st == "idle" || st == "completed") {
                                if (directText.isNotEmpty() || transcriptMap.isNotEmpty()) {
                                    finished = true
                                    break
                                }
                            } else if (st == "failed" || st == "cancelled") {
                                fatalError = "Live interaction status=$st"
                                finished = true
                                break
                            }
                        } else if (evType == "interaction.completed" || evType == "interaction.cancelled") {
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) terminal event=$evType")
                            finished = true
                            break
                        }
                    }
                }
            }
        }

        val finalText = directText.toString().trim().ifEmpty { transcriptMap.values.joinToString(" ").trim() }
        AppLog.d(LogTags.GEMINI, "LiveWS($model) done | frames=$frameCount firstChunkMs=$firstChunkMs finalChars=${finalText.length} elapsed=${currentTimeMillis() - t0}ms")
        if (finalText.isNotEmpty()) {
            return finalText to (if (usageTokens > 0) usageTokens else estTokens)
        }
        throw IllegalStateException(fatalError ?: "Live WS timed out / empty")
    }

    suspend fun callBidiGenerateContentWs(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        estTokens: Int,
        voiceName: String = "Fola",
        useTextModality: Boolean = false,
    ): Pair<String, Int> = bidiWsClient.callBidiGenerateContentWs(
        apiKey = apiKey,
        model = model,
        systemInstruction = systemInstruction,
        prompt = prompt,
        estTokens = estTokens,
        voiceName = voiceName,
        useTextModality = useTextModality,
    )

    suspend fun callInteractionsRest(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        estTokens: Int,
    ): Pair<String, Int> {
        val t0 = currentTimeMillis()
        val reqBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("input", prompt)
            if (model == "gemini-helium" || model == "gemini-4-hydrogen") {
                put("generation_config", buildJsonObject { put("thinking_level", "low") })
            }
        }.toString()
        val timeoutMs = if (model == "gemini-helium" || model == "gemini-4-hydrogen") 16_000L else 14_000L
        val resp = withTimeout(timeoutMs) {
            client.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(reqBody)
            }
        }
        val raw = resp.bodyAsText()
        AppLog.d(LogTags.GEMINI, "REST($model) HTTP ${resp.status.value} (${currentTimeMillis() - t0}ms, body=${raw.length}B)")
        if (resp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${resp.status.value} ${GeminiMarketWsParsing.extractApiErrorMessage(json, raw)}")
        }
        val root = json.parseToJsonElement(raw).jsonObject
        val text = GeminiMarketWsParsing.extractInteractionsText(root)
            ?: throw IllegalStateException("Could not parse text from Interactions response")
        val usage = root["usage"] as? JsonObject
        val tot = (usage?.get("total_tokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: (usage?.get("totalTokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: estTokens
        return text to tot
    }
}
