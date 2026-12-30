package com.personalaibot.trading.voice

import io.ktor.websocket.Frame
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import kotlinx.coroutines.CancellationException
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

    /** Prevents a cancelled earlier voice/reader job from tearing down a newer session's audio hardware. */
    fun isCurrentEpoch(activeEpoch: Long, ownerEpoch: Long): Boolean = activeEpoch == ownerEpoch

    /**
     * Detects transient mid-session network/socket drops eligible for bounded auto-reconnect,
     * while returning `false` for deterministic auth/quota/config failures (400/401/403/404/429).
     */
    fun isTransientNetworkDrop(message: String?): Boolean {
        val m = message?.lowercase()?.trim() ?: return false
        if (m.isEmpty()) return false
        if (
            m.contains("400") || m.contains("401") || m.contains("403") ||
            m.contains("404") || m.contains("429") || m.contains("quota") ||
            m.contains("api key") || m.contains("audiorecord") || m.contains("audiotrack")
        ) {
            return false
        }
        return m.contains("connection reset") ||
            m.contains("econnreset") ||
            m.contains("etimedout") ||
            m.contains("broken pipe") ||
            m.contains("eofexception") ||
            m.contains("socket") ||
            m.contains("network is unreachable") ||
            m.contains("software caused connection abort") ||
            m.contains("closed unexpectedly") ||
            m.contains("timed out")
    }

    const val LIVE_RECONNECT_BASE_MS = 1_000L
    const val LIVE_RECONNECT_MAX_MS = 30_000L
    const val LIVE_RECONNECT_MAX_ATTEMPTS = 5

    data class LiveReconnectPlan(
        val shouldReconnect: Boolean,
        val delayMs: Long,
        val attemptsRemaining: Int,
    )

    /**
     * Exact parity with Web `computeLiveReconnectDelayMs`: bounded exponential backoff
     * with symmetric jitter (`1s -> 30s`).
     */
    fun computeLiveReconnectDelayMs(
        attempt: Int,
        baseMs: Long = LIVE_RECONNECT_BASE_MS,
        maxMs: Long = LIVE_RECONNECT_MAX_MS,
        jitterFraction: Double = 0.2,
        randomValue: Double = 0.5,
    ): Long {
        val safeBase = if (baseMs > 0L) baseMs else LIVE_RECONNECT_BASE_MS
        val safeMax = if (maxMs >= safeBase) maxMs else LIVE_RECONNECT_MAX_MS
        val safeJitter = if (jitterFraction.isFinite() && jitterFraction >= 0.0) minOf(0.5, jitterFraction) else 0.2
        val safeRand = if (randomValue.isFinite()) randomValue.coerceIn(0.0, 1.0) else 0.5
        val safeAttempt = attempt.coerceIn(0, 10)
        val rawExp = minOf(safeMax.toDouble(), safeBase.toDouble() * (1L shl safeAttempt).toDouble())
        val jittered = rawExp * (1.0 + (safeRand * 2.0 - 1.0) * safeJitter)
        return kotlin.math.round(jittered.coerceIn(safeBase.toDouble(), safeMax.toDouble())).toLong()
    }

    /**
     * Exact parity with Web `computeLiveReconnectPlan`: blocks non-transient
     * auth/quota errors (400/401/403/404/429) and prevents infinite retry loops.
     */
    fun computeLiveReconnectPlan(
        attempt: Int,
        errorMessage: String?,
        maxAttempts: Int = LIVE_RECONNECT_MAX_ATTEMPTS,
        baseMs: Long = LIVE_RECONNECT_BASE_MS,
        maxMs: Long = LIVE_RECONNECT_MAX_MS,
        jitterFraction: Double = 0.2,
        randomValue: Double = 0.5,
    ): LiveReconnectPlan {
        val safeMaxAttempts = maxOf(0, maxAttempts)
        val safeAttempt = maxOf(0, attempt)
        if (safeAttempt >= safeMaxAttempts || !isTransientNetworkDrop(errorMessage)) {
            return LiveReconnectPlan(
                shouldReconnect = false,
                delayMs = 0L,
                attemptsRemaining = maxOf(0, safeMaxAttempts - safeAttempt),
            )
        }
        return LiveReconnectPlan(
            shouldReconnect = true,
            delayMs = computeLiveReconnectDelayMs(safeAttempt, baseMs, maxMs, jitterFraction, randomValue),
            attemptsRemaining = maxOf(0, safeMaxAttempts - safeAttempt - 1),
        )
    }

    /**
     * Appends a compact, bounded, **idempotent** continuity recap of the previous turn so a
     * reconnected Gemini Live Voice session resumes seamlessly without stacking duplicate blocks.
     */
    fun buildReconnectSystemInstruction(
        baseInstruction: String,
        lastUserTurn: String,
        lastAiTurn: String,
        maxCharsPerTurn: Int = 300,
    ): String {
        val cap = if (maxCharsPerTurn > 0) maxCharsPerTurn else 300
        val marker = "[Session Reconnect Context"
        val markerIdx = baseInstruction.indexOf(marker)
        val cleanBase = (if (markerIdx >= 0) baseInstruction.substring(0, markerIdx) else baseInstruction).trimEnd()
        fun sanitize(raw: String): String =
            raw.replace(Regex("[\\u0000-\\u001F\\u007F]"), " ").replace(Regex("\\s+"), " ").trim().take(cap)
        val u = sanitize(lastUserTurn)
        val a = sanitize(lastAiTurn)
        if (u.isEmpty() && a.isEmpty()) return cleanBase
        return buildString {
            append(cleanBase)
            append("\n\n[Session Reconnect Context — resume naturally without repeating the greeting]")
            if (u.isNotEmpty()) append("\n- Previous user turn: $u")
            if (a.isNotEmpty()) append("\n- Previous assistant turn: $a")
        }
    }
}

/**
 * Pure WebSocket frame builders, JSON parsers, and loudspeaker echo-gate helper
 * extracted from `GeminiLiveVoiceSession`.
 */
@OptIn(ExperimentalEncodingApi::class)
internal object GeminiLiveProtocol {
    const val GEMINI_API_REVISION = "2026-05-20"
    const val BIDI_WS_PREFIX =
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key="
    const val LIVE_INTERACTIONS_CREATE_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
    const val LIVE_INTERACTIONS_WS_URL = "wss://generativelanguage.googleapis.com/v1beta/interactions/live"
    const val LIVE_INTERACTION_COMPLETE_JSON = """{"event_type":"interaction.complete"}"""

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
        if (!aiSpeakingOnSpeaker) {
            return EchoGateResult(frameToSend = pcm16k, displayRms = rms, nextLoudBargeInFrames = 0)
        }
        val nextLoud = if (rms >= 0.26f) loudBargeInFrames + 1 else 0
        return if (nextLoud >= 3) {
            EchoGateResult(frameToSend = pcm16k, displayRms = rms, nextLoudBargeInFrames = nextLoud)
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
        return (usage?.get("totalTokenCount") as? JsonPrimitive)?.intOrNull
    }

    fun extractLiveTotalTokens(event: JsonObject): Int? {
        val usage = event["usage"] as? JsonObject
        return (usage?.get("total_tokens") as? JsonPrimitive)?.intOrNull
    }

    fun extractBidiAudioChunks(serverContent: JsonObject): List<ByteArray> {
        val parts = (serverContent["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray ?: return emptyList()
        val out = mutableListOf<ByteArray>()
        for (p in parts) {
            val po = p as? JsonObject ?: continue
            val inline = po["inlineData"] as? JsonObject
            val b64Audio = (inline?.get("data") as? JsonPrimitive)?.contentOrNull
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
        val code = (errObj?.get("code") as? JsonPrimitive)?.contentOrNull?.trim().orEmpty().ifEmpty { "error" }
        val msg = (errObj?.get("message") as? JsonPrimitive)?.contentOrNull?.trim().orEmpty().ifEmpty { defaultMessage }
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
        val safeTool = toolName.trim().ifEmpty { "unknown_tool" }
        val cleaned = (rawError ?: "")
            .replace(Regex("[\\u0000-\\u001F\\u007F]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        val cap = if (maxLen > 0) maxLen else 240
        val bounded = cleaned.ifEmpty { "Tool execution failed" }.take(cap)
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
