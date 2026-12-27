package com.personalaibot.trading.network

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Cycle 296: Deterministic unit tests for Gemini Auto-Router cooldown classification,
 * RPD vs 429 vs 500/502/503/504 failover, all-cooling-down retry hints, TPM budget
 * gating, malformed tool-argument sanitization, and overlap-safe transcript merging.
 */
class GeminiAutoRouterHelperTest {

    @Test
    fun cooldownClassificationHandlesRpdRateLimitsTimeoutsAndServerErrors() {
        assertEquals(
            GeminiAutoRouterHelper.DAILY_RPD_COOLDOWN_MS,
            GeminiAutoRouterHelper.classifyErrorCooldownMs("429 Rate limit exceeded for model gemini-live-1 (limit: 20 requests per day on Free Tier)"),
        )
        assertEquals(
            GeminiAutoRouterHelper.RATE_LIMIT_COOLDOWN_MS,
            GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 429 RESOURCE_EXHAUSTED quota exceeded"),
        )
        assertEquals(
            GeminiAutoRouterHelper.TIMEOUT_COOLDOWN_MS,
            GeminiAutoRouterHelper.classifyErrorCooldownMs("Socket timed out waiting for response"),
        )
        assertEquals(
            GeminiAutoRouterHelper.TRANSIENT_SERVER_COOLDOWN_MS,
            GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 503 service_unavailable high demand"),
        )
        assertEquals(
            GeminiAutoRouterHelper.TRANSIENT_SERVER_COOLDOWN_MS,
            GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 502 Bad Gateway"),
        )
        assertEquals(0L, GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 401 API_KEY_INVALID"))
        assertTrue(GeminiAutoRouterHelper.isFatalAuthError("HTTP 403 permission_denied"))
        assertFalse(GeminiAutoRouterHelper.isFatalAuthError("HTTP 429 resource_exhausted"))
    }

    @Test
    fun cooldownExpiryAndAllCoolingDownRetryHintWorkAccurately() {
        val cascade = listOf("gemini-3.5-flash-lite", "gemini-4-live", "gemini-live-1")
        val now = 1_000_000L
        val map = mapOf(
            "gemini-3.5-flash-lite" to now + 12_500L,
            "gemini-4-live" to now + 45_000L,
            "gemini-live-1" to now + 900_000L,
        )
        assertEquals(13L, GeminiAutoRouterHelper.earliestCooldownRetrySec(cascade, map, now))
        assertNull(GeminiAutoRouterHelper.remainingCooldownMs(now - 1L, now))
        assertNull(GeminiAutoRouterHelper.earliestCooldownRetrySec(cascade, emptyMap(), now))
    }

    @Test
    fun tpmBudgetGovernorEnforcesCompact75AndHardGate90() {
        val normal = GeminiAutoRouterHelper.evaluateTpmBudget(usedTpm = 20_000, estTokens = 1_500, limitTpm = 65_000)
        assertFalse(normal.compactMode)
        assertFalse(normal.throttled)
        assertTrue(normal.allowLiveTurn)

        val compact = GeminiAutoRouterHelper.evaluateTpmBudget(usedTpm = 49_000, estTokens = 2_000, limitTpm = 65_000)
        assertTrue(compact.compactMode)
        assertFalse(compact.throttled)
        assertTrue(compact.allowLiveTurn)

        val blocked = GeminiAutoRouterHelper.evaluateTpmBudget(usedTpm = 58_000, estTokens = 1_000, limitTpm = 65_000)
        assertTrue(blocked.compactMode)
        assertFalse(blocked.allowLiveTurn)
        assertTrue(GeminiAutoRouterHelper.evaluateTpmBudget(59_000, 100, 65_000).throttled)
    }

    @Test
    fun toolArgumentSanitizerAndLiveTranscriptMergeHandleEdgeCases() {
        val clean = GeminiAutoRouterHelper.sanitizeToolArguments("prefix {\"symbol\":\"BTCUSDT\",\"qty\":0.5,\"nested\":{\"a\":1}} suffix")
        assertEquals(mapOf("symbol" to "BTCUSDT", "qty" to "0.5"), clean)
        assertTrue(GeminiAutoRouterHelper.sanitizeToolArguments("not-json-at-all").isEmpty())
        assertTrue(GeminiAutoRouterHelper.sanitizeToolArguments("{\"broken\":").isEmpty())
        assertTrue(GeminiAutoRouterHelper.sanitizeToolArguments("[1,2,3]").isEmpty())

        assertEquals(
            "Hello world trader",
            GeminiAutoRouterHelper.mergeLiveTranscript("Hello world", "world trader", isFinal = false),
        )
        assertEquals(
            "Complete final answer",
            GeminiAutoRouterHelper.mergeLiveTranscript("Complete", "Complete final answer", isFinal = true),
        )
    }
}
