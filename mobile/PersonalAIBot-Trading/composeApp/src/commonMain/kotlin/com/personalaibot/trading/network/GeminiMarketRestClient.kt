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
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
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
 * Keeps `StandaloneMarketClient` focused on market feeds, TPM governing, and router orchestration.
 */
internal class GeminiMarketRestClient(
    private val client: HttpClient,
    private val json: Json,
) {
    companion object {
        private const val GEMINI_API_REVISION = "2026-05-20"
    }

    private fun extractInteractionsText(root: JsonObject): String? {
        // 1. Direct `output_text` if present
        (root["output_text"] as? JsonPrimitive)?.content?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }

        val collected = StringBuilder()

        // 2. Standard Interactions REST wire format: `outputs` array (skip `thought`, read `text`)
        (root["outputs"] as? JsonArray)?.forEach { el ->
            val item = el as? JsonObject ?: return@forEach
            val type = (item["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought") return@forEach
            val txt = (item["text"] as? JsonPrimitive)?.content
            if (!txt.isNullOrBlank()) {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(txt.trim())
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 3. Modern Interactions `steps` wire format (`model_output` -> `content` parts, or `text` step)
        (root["steps"] as? JsonArray)?.forEach { el ->
            val step = el as? JsonObject ?: return@forEach
            val type = (step["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought" || type == "user_input") return@forEach
            (step["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(it.trim())
            }
            (step["content"] as? JsonArray)?.forEach { partEl ->
                val part = partEl as? JsonObject ?: return@forEach
                val pType = (part["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
                if (pType != "thought") {
                    (part["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                        if (collected.isNotEmpty()) collected.append("\n")
                        collected.append(it.trim())
                    }
                }
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 4. Standard generateContent fallback shape (`candidates[0].content.parts[].text`)
        val cands = root["candidates"] as? JsonArray
        val firstCand = cands?.firstOrNull() as? JsonObject
        val parts = (firstCand?.get("content") as? JsonObject)?.get("parts") as? JsonArray
        parts?.forEach { p ->
            val po = p as? JsonObject ?: return@forEach
            if ((po["thought"] as? JsonPrimitive)?.content == "true") return@forEach
            (po["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let { collected.append(it) }
        }
        return collected.toString().trim().takeIf { it.isNotEmpty() }
    }

    private fun extractApiErrorMessage(raw: String): String {
        return runCatching {
            val obj = json.parseToJsonElement(raw).jsonObject
            val errObj = obj["error"] as? JsonObject
            val code = (errObj?.get("code") as? JsonPrimitive)?.content
            val msg = (errObj?.get("message") as? JsonPrimitive)?.content
            if (!msg.isNullOrBlank()) "${code ?: "ERR"}: $msg" else raw.take(180)
        }.getOrElse { raw.take(180) }
    }

    private fun decodeWsFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }

    private fun langCodeToBcp47(langCode: String): String = when (langCode.lowercase()) {
        "th" -> "th-TH"
        "zh" -> "zh-CN"
        "vi" -> "vi-VN"
        "id" -> "id-ID"
        else -> "en-US"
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
        // Step A: Create live interaction (`store: false`, `v1beta`, lowercase `thinking_level`, array `speech_config`)
        val createBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("generation_config", buildJsonObject {
                put("thinking_level", "minimal")
                put("speech_config", buildJsonArray {
                    add(buildJsonObject {
                        put("voice", voiceName.ifBlank { "Fola" })
                        put("language", langCodeToBcp47(langCode))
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
            throw IllegalStateException("HTTP ${createResp.status.value} ${extractApiErrorMessage(createRaw)}")
        }
        val interactionId = (json.parseToJsonElement(createRaw).jsonObject["id"] as? JsonPrimitive)?.contentOrNull
            ?: throw IllegalStateException("No interaction id returned")
        AppLog.d(LogTags.GEMINI, "LiveWS($model) created interactionId=${interactionId.take(24)}..., opening WSS")

        // Step B: Connect WebSocket to `/v1beta/interactions/live` with `api-revision` header & unwrap `{ "events": [...] }` batches!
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
                    val rawTxt = decodeWsFrameText(frame) ?: continue
                    val rootObj = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue
                    // CRITICAL: Live Interactions WS can wrap server events inside `{ "events": [ ... ] }` batches!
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
                            // Do NOT break immediately — trailing output.transcript.stop may arrive right after!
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
                    // Smart per-frame timeout:
                    //  - Fail fast (12s) if stalled before first token
                    //  - Allow uninterrupted streaming (8s/frame) while model is generating long Quant analysis
                    //  - After `generationComplete: true`, drain trailing `outputTranscription` chunks for 2.5s
                    //    so sentences are NEVER cut off mid-word while avoiding 20s+ playback waits!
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
                    val rawTxt = decodeWsFrameText(frame) ?: continue
                    val msg = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue

                    if (msg.containsKey("setupComplete") && !sentInput) {
                        sentInput = true
                        val inputType = if (model == "gemini-4-live") "clientContent(turnComplete=true)" else "realtimeInput.text"
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) setupComplete (${currentTimeMillis() - t0}ms) -> sending $inputType (${prompt.length} chars)")
                        // On gemini-4-live, clientContent with turnComplete=true triggers generation immediately without VAD delay;
                        // on gemini-live-1, realtimeInput.text triggers an immediate text turn.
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
            throw IllegalStateException("HTTP ${resp.status.value} ${extractApiErrorMessage(raw)}")
        }
        val root = json.parseToJsonElement(raw).jsonObject
        val text = extractInteractionsText(root)
            ?: throw IllegalStateException("Could not parse text from Interactions response")
        val usage = root["usage"] as? JsonObject
        val tot = (usage?.get("total_tokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: (usage?.get("totalTokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: estTokens
        return text to tot
    }
}
