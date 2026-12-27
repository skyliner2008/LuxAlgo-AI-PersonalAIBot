package com.personalaibot.trading.network

import com.personalaibot.trading.voice.GeminiVoiceSessionHelper
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlin.math.ceil

data class TpmBudgetDecision(
    val usedTpm: Int,
    val limitTpm: Int,
    val remainingTpm: Int,
    val compactMode: Boolean,
    val throttled: Boolean,
    val allowLiveTurn: Boolean,
)

/**
 * Pure, deterministic helpers for Mobile's Auto Free-Tier Gemini Router (Cycle 296):
 * - Rate-limit cooldown classification (distinguishing Daily RPD exhaustion vs per-min 429 vs 500/502/503/504 vs timeout)
 * - Earliest cooldown retry computation when every candidate bucket is cooling down
 * - 65K TPM sliding-window budget gating (compact @ 75%, hard-gate @ 90%)
 * - Defensive malformed tool-call argument sanitization
 * - Overlap-deduplicated live transcript merging (reusing `GeminiVoiceSessionHelper`)
 */
internal object GeminiAutoRouterHelper {
    const val DAILY_RPD_COOLDOWN_MS = 15L * 60_000L
    const val RATE_LIMIT_COOLDOWN_MS = 60_000L
    const val TIMEOUT_COOLDOWN_MS = 45_000L
    const val TRANSIENT_SERVER_COOLDOWN_MS = 30_000L

    private val lenientJson = Json { ignoreUnknownKeys = true; isLenient = true }

    fun isFatalAuthError(message: String?): Boolean {
        val m = message?.lowercase().orEmpty()
        return m.contains("api_key_invalid") ||
            m.contains("api key not valid") ||
            m.contains("invalid api key") ||
            m.contains("http 401") ||
            m.contains("http 403") ||
            m.contains("permission_denied") ||
            m.contains("unauthenticated")
    }

    fun classifyErrorCooldownMs(errorMsg: String?): Long {
        if (isFatalAuthError(errorMsg)) return 0L
        val m = errorMsg?.lowercase().orEmpty()
        return when {
            m.contains("per day") || m.contains("perday") || m.contains("requests per day") || m.contains("daily limit") || m.contains(" rpd") ->
                DAILY_RPD_COOLDOWN_MS
            m.contains("429") || m.contains("quota") || m.contains("rate_limit") || m.contains("resource_exhausted") || m.contains("too_many_requests") ->
                RATE_LIMIT_COOLDOWN_MS
            m.contains("timed out") || m.contains("timeout") ->
                TIMEOUT_COOLDOWN_MS
            m.contains("503") || m.contains("service_unavailable") || m.contains("high demand") || m.contains("overloaded") ||
                m.contains("http 500") || m.contains("http 502") || m.contains("http 504") || m.contains("bad gateway") || m.contains("internal error") ->
                TRANSIENT_SERVER_COOLDOWN_MS
            else -> 0L
        }
    }

    fun remainingCooldownMs(untilMs: Long?, nowMs: Long): Long? {
        if (untilMs == null) return null
        val rem = untilMs - nowMs
        return if (rem > 0L) rem else null
    }

    /** Returns the earliest seconds until any model in `cascade` exits cooldown, or null if none are cooling. */
    fun earliestCooldownRetrySec(
        cascade: List<String>,
        cooldownUntil: Map<String, Long>,
        nowMs: Long,
    ): Long? {
        val rems = cascade.mapNotNull { remainingCooldownMs(cooldownUntil[it], nowMs) }
        val minMs = rems.minOrNull() ?: return null
        return ceil(minMs / 1000.0).toLong().coerceAtLeast(1L)
    }

    fun evaluateTpmBudget(usedTpm: Int, estTokens: Int, limitTpm: Int): TpmBudgetDecision {
        val safeLimit = limitTpm.coerceAtLeast(5_000)
        val safeUsed = usedTpm.coerceAtLeast(0)
        val safeEst = estTokens.coerceAtLeast(0)
        val compact = safeUsed >= (safeLimit * 0.75).toInt()
        val hardCap = (safeLimit * 0.90).toInt()
        val throttled = safeUsed >= hardCap
        val allowLive = (safeUsed + safeEst) <= hardCap
        return TpmBudgetDecision(
            usedTpm = safeUsed,
            limitTpm = safeLimit,
            remainingTpm = (safeLimit - safeUsed).coerceAtLeast(0),
            compactMode = compact,
            throttled = throttled,
            allowLiveTurn = allowLive,
        )
    }

    /**
     * Safely extracts primitive key/value args from arbitrary/malformed LLM tool-call JSON.
     * Never throws on truncated JSON, arrays, primitives, or empty strings.
     */
    fun sanitizeToolArguments(rawArgs: String?): Map<String, String> {
        val trimmed = rawArgs?.trim().orEmpty()
        if (trimmed.isEmpty()) return emptyMap()
        val start = trimmed.indexOf('{')
        val end = trimmed.lastIndexOf('}')
        if (start < 0 || end <= start) return emptyMap()
        val slice = trimmed.substring(start, end + 1)
        val obj = runCatching { lenientJson.parseToJsonElement(slice) as? JsonObject }.getOrNull() ?: return emptyMap()
        val out = linkedMapOf<String, String>()
        for ((k, v) in obj) {
            val cleanKey = k.trim()
            if (cleanKey.isEmpty() || cleanKey.length > 64) continue
            val prim = v as? JsonPrimitive ?: continue
            val text = prim.contentOrNull?.trim() ?: continue
            if (text.length <= 256) out[cleanKey] = text
        }
        return out
    }

    /** Merges incremental or final transcript chunks without duplicating overlapping text. */
    fun mergeLiveTranscript(current: String, chunk: String, isFinal: Boolean): String {
        if (chunk.isEmpty()) return current
        if (isFinal && chunk.length >= current.length) return chunk
        return GeminiVoiceSessionHelper.mergeTranscriptChunk(current, chunk)
    }
}
