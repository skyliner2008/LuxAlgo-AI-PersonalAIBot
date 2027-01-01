package com.personalaibot.trading.voice

import io.ktor.websocket.Frame
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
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
 * Pure WebSocket frame builders, JSON parsers, and loudspeaker echo-gate helper
 * extracted from `GeminiLiveVoiceSession` (`GeminiVoiceSessionHelper` split out
 * in Wave 111, Cycle 621).
 */
@OptIn(ExperimentalEncodingApi::class)
internal object GeminiLiveProtocol {
    const val GEMINI_API_REVISION = "2026-05-20"
    const val BIDI_WS_PREFIX =
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key="
    const val LIVE_INTERACTIONS_CREATE_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
    const val LIVE_INTERACTIONS_WS_URL = "wss://generativelanguage.googleapis.com/v1beta/interactions/live"
    const val LIVE_INTERACTION_COMPLETE_JSON = """{"event_type":"interaction.complete"}"""
    private val ZW_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
    private val WS_RE = Regex("\\s+")

    data class EchoGateResult(
        val frameToSend: ByteArray,
        val displayRms: Float,
        val nextLoudBargeInFrames: Int,
    )

    /**
     * Smart Loudspeaker Echo-Gate:
     * Gate residual speaker echo (< 0.26 RMS) to silent PCM while allowing loud sustained user
     * barge-in (>= 0.26 RMS for 3 frames / ~192ms).
     */
    fun applySpeakerEchoGate(
        pcm16k: ByteArray,
        rms: Float,
        aiSpeakingOnSpeaker: Boolean,
        loudBargeInFrames: Int,
    ): EchoGateResult {
        val safeRms = if (rms.isFinite() && rms >= 0f) rms else 0f
        if (!aiSpeakingOnSpeaker) {
            return EchoGateResult(frameToSend = pcm16k, displayRms = safeRms, nextLoudBargeInFrames = 0)
        }
        val nextLoud = if (safeRms >= 0.26f) maxOf(0, loudBargeInFrames) + 1 else 0
        return if (nextLoud >= 3) {
            EchoGateResult(frameToSend = pcm16k, displayRms = safeRms, nextLoudBargeInFrames = nextLoud)
        } else {
            EchoGateResult(frameToSend = ByteArray(pcm16k.size), displayRms = 0f, nextLoudBargeInFrames = nextLoud)
        }
    }

    fun buildBidiSetupJson(
        model: String,
        systemInstruction: String,
        voiceName: String,
        includeLowVadConfig: Boolean,
    ): String = buildJsonObject {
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

    fun buildBidiAudioFrame(pcm: ByteArray): String {
        val b64 = Base64.encode(pcm)
        return """{"realtimeInput":{"audio":{"data":"$b64","mimeType":"audio/pcm;rate=16000"}}}"""
    }

    fun buildBidiTextTurnJson(prompt: String): String = buildJsonObject {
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

    fun buildLiveCreateBody(
        model: String,
        systemInstruction: String,
        voiceName: String,
        bcp47Lang: String,
        includeAudioConfig: Boolean,
    ): String = buildJsonObject {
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

    fun buildLiveConnectJson(interactionId: String): String = buildJsonObject {
        put("event_type", "interaction.connect")
        put("id", interactionId)
    }.toString()

    fun buildLiveAudioAppendFrame(pcm: ByteArray): String {
        val b64 = Base64.encode(pcm)
        return """{"event_type":"input.audio.append","data":"$b64"}"""
    }

    fun buildLiveTextInputJson(prompt: String): String = buildJsonObject {
        put("event_type", "input")
        put("mode", "immediate")
        put("content", buildJsonArray {
            add(buildJsonObject {
                put("type", "text")
                put("text", prompt)
            })
        })
    }.toString()

    fun extractBidiTotalTokens(msg: JsonObject): Int? {
        val usage = msg["usageMetadata"] as? JsonObject
        return (usage?.get("totalTokenCount") as? JsonPrimitive)?.intOrNull?.takeIf { it >= 0 }
    }

    fun extractLiveTotalTokens(event: JsonObject): Int? {
        val usage = event["usage"] as? JsonObject
        return (usage?.get("total_tokens") as? JsonPrimitive)?.intOrNull?.takeIf { it >= 0 }
    }

    fun extractBidiAudioChunks(serverContent: JsonObject): List<ByteArray> {
        val parts = (serverContent["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray ?: return emptyList()
        val out = mutableListOf<ByteArray>()
        for (p in parts) {
            val po = p as? JsonObject ?: continue
            val inline = po["inlineData"] as? JsonObject
            val rawAudio = (inline?.get("data") as? JsonPrimitive)?.contentOrNull
            val b64Audio = if (rawAudio != null && rawAudio.contains(",")) rawAudio.substringAfter(",") else rawAudio
            if (!b64Audio.isNullOrEmpty()) {
                val pcm24k = runCatching { Base64.decode(b64Audio) }.getOrNull()
                if (pcm24k != null && !GeminiVoiceSessionHelper.isSilentTinyChunk(pcm24k)) {
                    out.add(pcm24k)
                }
            }
        }
        return out
    }

    fun decodeLiveAudioChunk(event: JsonObject): ByteArray? {
        val raw = (event["data"] as? JsonPrimitive)?.contentOrNull
        if (raw.isNullOrEmpty()) return null
        val b64 = if (raw.contains(",")) raw.substringAfter(",") else raw
        if (b64.isEmpty()) return null
        val pcm24k = runCatching { Base64.decode(b64) }.getOrNull() ?: return null
        return pcm24k.takeUnless { GeminiVoiceSessionHelper.isSilentTinyChunk(it) }
    }

    fun extractLiveError(event: JsonObject, defaultMessage: String = "Live error"): Pair<String, String> {
        val errObj = event["error"] as? JsonObject
        val code = (errObj?.get("code") as? JsonPrimitive)?.contentOrNull?.replace(ZW_RE, "")?.trim().orEmpty().ifEmpty { "error" }
        val msg = (errObj?.get("message") as? JsonPrimitive)?.contentOrNull?.replace(ZW_RE, " ")?.replace(WS_RE, " ")?.trim().orEmpty().ifEmpty { defaultMessage }
        return code to msg
    }

    /**
     * Normalizes any thrown Live Voice tool error or malformed non-JSON payload into safe bounded fields
     * matching Web `normalizeLiveToolErrorPayload` parity.
     */
    fun normalizeLiveToolErrorPayload(
        toolName: String,
        rawError: String?,
        maxLen: Int = 240,
    ): Map<String, String> {
        val safeTool = toolName.replace(ZW_RE, "").trim().ifEmpty { "unknown_tool" }
        val cleaned = (rawError ?: "")
            .replace(ZW_RE, " ")
            .replace(WS_RE, " ")
            .trim()
        val cap = if (maxLen > 0) maxLen else 240
        val src = cleaned.ifEmpty { "Tool execution failed" }
        var end = minOf(src.length, cap)
        if (end < src.length && end > 0 && src[end - 1].isHighSurrogate()) {
            end -= 1
        }
        val bounded = src.substring(0, end)
        val lower = bounded.lowercase()
        val timedOut = lower.contains("timed out") || lower.contains("timeout") || lower.contains("etimedout")
        return mapOf(
            "ok" to "false",
            "tool" to safeTool,
            "error" to bounded,
            "timedOut" to timedOut.toString(),
        )
    }

    fun parseJsonObjectOrNull(json: Json, raw: String): JsonObject? =
        runCatching { json.parseToJsonElement(raw).jsonObject }.getOrNull()

    fun unwrapLiveEvents(root: JsonObject): List<JsonObject> {
        val batch = root["events"] as? JsonArray
        if (batch != null) return batch.mapNotNull { it as? JsonObject }
        return listOf(root)
    }

    fun decodeFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }
}
