package com.personalaibot.trading.voice

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Pure KMP reliability helpers for `GeminiLiveVoiceSession` (transcript dedup,
 * graceful reconnect eligibility, and tiny zero-padding PCM filtering).
 * Extracted from `GeminiLiveProtocol.kt` (Wave 111, Cycle 621) — zero caller/behavior drift.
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

    /** Safely escapes a string value for embedding inside a hand-built JSON payload. */
    internal fun escapeJsonString(raw: String): String = buildString(raw.length + 8) {
        for (ch in raw) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                '\b' -> append("\\b")
                '\u000C' -> append("\\f")
                else -> when {
                    ch in '\u200B'..'\u200F' || ch in '\u202A'..'\u202E' || ch in '\u2060'..'\u206F' || ch == '\uFEFF' -> Unit
                    ch.code in 0x00..0x1F || ch.code == 0x7F -> append(' ')
                    else -> append(ch)
                }
            }
        }
    }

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
        val escapedTool = escapeJsonString(toolName).trim().ifBlank { "unknown_tool" }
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
            val msg = escapeJsonString((e.message ?: e::class.simpleName ?: "error").ifBlank { "error" })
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
        val zwRe = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
        val cleanCurrent = current.replace(zwRe, "")
        val cleanChunk = chunk.replace(zwRe, "")
        if (cleanChunk.isEmpty() || cleanChunk.isBlank()) return cleanCurrent
        if (cleanCurrent.isEmpty()) return cleanChunk
        if (cleanChunk.startsWith(cleanCurrent)) return cleanChunk
        if (cleanCurrent.endsWith(cleanChunk)) return cleanCurrent
        val maxOverlap = minOf(cleanCurrent.length, cleanChunk.length)
        for (len in maxOverlap downTo 4) {
            if (cleanCurrent.regionMatches(cleanCurrent.length - len, cleanChunk, 0, len)) {
                return cleanCurrent + cleanChunk.substring(len)
            }
        }
        return cleanCurrent + cleanChunk
    }

    /** Determines whether a closed live socket should gracefully reconnect before falling back. */
    fun shouldReconnect(
        reconnectRequested: Boolean,
        stopping: Boolean,
        attemptsUsed: Int,
        closeCode: Short?,
        maxAttempts: Int = MAX_RECONNECT_ATTEMPTS,
    ): Boolean {
        if (stopping || maxAttempts <= 0 || maxOf(0, attemptsUsed) >= maxAttempts) return false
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
        val m = message
            ?.replace(Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]"), "")
            ?.lowercase()
            ?.trim()
            ?: return false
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
            m.contains("timed out") ||
            m.contains("408") ||
            m.contains("502") ||
            m.contains("503") ||
            m.contains("504") ||
            m.contains("service unavailable") ||
            m.contains("bad gateway") ||
            m.contains("gateway timeout")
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
        val safeMax = maxOf(safeBase, if (maxMs > 0L) maxMs else LIVE_RECONNECT_MAX_MS)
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
        val strippedBase = baseInstruction.replace(
            Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]"),
            "",
        )
        val markerIdx = strippedBase.indexOf(marker)
        val cleanBase = (if (markerIdx >= 0) strippedBase.substring(0, markerIdx) else strippedBase).trimEnd()
        fun sanitize(raw: String): String {
            val cleaned = raw
                .replace(Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]"), " ")
                .replace(Regex("\\[Session Reconnect Context[^\\]]*]?", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("-\\s*Previous\\s+(?:user|assistant)\\s+turn\\s*:", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
            if (cleaned.length <= cap) return cleaned
            var cut = cleaned.substring(0, cap)
            if (cut.isNotEmpty() && cut.last().isHighSurrogate()) {
                cut = cut.dropLast(1)
            }
            return cut.trimEnd()
        }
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
