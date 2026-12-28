package com.personalaibot.trading.network

import com.personalaibot.trading.memory.ArchivalFactRow
import com.personalaibot.trading.memory.MemoryCurationHelper
import com.personalaibot.trading.voice.GeminiVoiceSessionHelper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Offline-Resilience & Network-Flap Failover Audit:
 *  - Circuit-breaker failover ordering across Crypto (`BINANCE -> YAHOO -> []`) & FX/Metals/SET (`YAHOO -> []`)
 *  - Bounded live-voice reconnect backoff (`400 -> 900 -> 1600ms`) & close-code gating
 *  - Gemini Free-Tier cooldown classification & earliest retry hint
 *  - Rapid symbol-switch cancellation safety (zero false breaker trips, zero leaked child jobs)
 *  - Full offline 5-Layer Memory recall continuity (raw-backup exclusion, dedupe, core decay exemption)
 */
class NetworkResilienceAuditTest {

    @Test
    fun circuitBreakerFailoverOrderingAndRecoveryWorkAcrossAssetClasses() {
        val cb = MarketProviderCircuitBreaker(failureThreshold = 3, cooldownMs = 45_000L)
        val client = StandaloneMarketClient()
        val t0 = 1_800_000_000_000L

        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_BINANCE, MarketProviderCircuitBreaker.PROVIDER_YAHOO),
            client.resolveBarProviderOrder("BINANCE:BTCUSDT", cb, t0),
        )
        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_YAHOO),
            client.resolveBarProviderOrder("OANDA:XAUUSD", cb, t0),
        )
        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_YAHOO),
            client.resolveBarProviderOrder("SET:PTT", cb, t0),
        )

        // Trip Binance -> Crypto seamlessly fails over to Yahoo; Yahoo stays isolated
        repeat(3) { cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0) }
        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_YAHOO),
            client.resolveBarProviderOrder("BTCUSDT", cb, t0 + 10_000L),
        )

        // Trip Yahoo too -> empty provider list (zero network thrash during outage)
        repeat(3) { cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0 + 1_000L) }
        assertTrue(client.resolveBarProviderOrder("BTCUSDT", cb, t0 + 10_000L).isEmpty())
        assertTrue(client.resolveBarProviderOrder("FX:EURUSD", cb, t0 + 10_000L).isEmpty())

        // After 45s cooldown -> Binance recovers first, then Yahoo
        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_BINANCE),
            client.resolveBarProviderOrder("BTCUSDT", cb, t0 + 45_000L),
        )
        assertEquals(
            listOf(MarketProviderCircuitBreaker.PROVIDER_BINANCE, MarketProviderCircuitBreaker.PROVIDER_YAHOO),
            client.resolveBarProviderOrder("BTCUSDT", cb, t0 + 46_000L),
        )
        client.httpClient.close()
    }

    @Test
    fun boundedBackoffCooldownsAndCancellationSafetyPreventFlapStorms() = runBlocking {
        // Bounded voice reconnect backoff (400 -> 900 -> 1600 -> capped 1600)
        assertEquals(400L, GeminiVoiceSessionHelper.reconnectBackoffMs(0))
        assertEquals(900L, GeminiVoiceSessionHelper.reconnectBackoffMs(1))
        assertEquals(1_600L, GeminiVoiceSessionHelper.reconnectBackoffMs(2))
        assertEquals(1_600L, GeminiVoiceSessionHelper.reconnectBackoffMs(9))

        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(false, false, 0, 1006.toShort()))
        assertTrue(GeminiVoiceSessionHelper.shouldReconnect(false, false, 1, 1012.toShort()))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(false, false, 0, 1000.toShort()))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(true, true, 0, 1006.toShort()))
        assertFalse(GeminiVoiceSessionHelper.shouldReconnect(true, false, GeminiVoiceSessionHelper.MAX_RECONNECT_ATTEMPTS, 1006.toShort()))

        // Cooldown classification + earliest retry across exhausted cascade
        val t0 = 1_800_000_000_000L
        assertEquals(GeminiAutoRouterHelper.DAILY_RPD_COOLDOWN_MS, GeminiAutoRouterHelper.classifyErrorCooldownMs("Quota per day RPD"))
        assertEquals(GeminiAutoRouterHelper.RATE_LIMIT_COOLDOWN_MS, GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 429 rate_limit"))
        assertEquals(GeminiAutoRouterHelper.TIMEOUT_COOLDOWN_MS, GeminiAutoRouterHelper.classifyErrorCooldownMs("Request timed out"))
        assertEquals(GeminiAutoRouterHelper.TRANSIENT_SERVER_COOLDOWN_MS, GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 503 overloaded"))
        assertEquals(0L, GeminiAutoRouterHelper.classifyErrorCooldownMs("HTTP 401 API_KEY_INVALID"))

        val cascade = listOf("gemini-3.5-flash-lite", "gemini-3.1-flash-lite")
        val cooling = mapOf("gemini-3.5-flash-lite" to t0 + 60_000L, "gemini-3.1-flash-lite" to t0 + 30_000L)
        assertEquals(20L, GeminiAutoRouterHelper.earliestCooldownRetrySec(cascade, cooling, t0 + 10_000L))
        assertNull(GeminiAutoRouterHelper.earliestCooldownRetrySec(cascade, cooling, t0 + 61_000L))

        // Rapid symbol-switch cancellation never records false circuit-breaker failures or leaks jobs
        val cb = MarketProviderCircuitBreaker(failureThreshold = 3, cooldownMs = 45_000L)
        var cancelledCount = 0
        val jobs = (1..25).map { idx ->
            async(start = CoroutineStart.UNDISPATCHED) {
                try {
                    delay(500L + idx)
                    cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0)
                } catch (ce: CancellationException) {
                    cancelledCount += 1
                    throw ce
                }
            }
        }
        jobs.forEach { it.cancel() }
        jobs.forEach { it.join() }

        assertEquals(25, cancelledCount)
        assertEquals(0, cb.consecutiveFailures(MarketProviderCircuitBreaker.PROVIDER_BINANCE))
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0))
        assertTrue(jobs.all { it.isCancelled && !it.isActive })
    }

    @Test
    fun offlineFiveLayerMemoryContinuityPreservesCoreRulesWithoutCloud() {
        val nowMs = 1_800_000_000_000L
        val dayMs = 86_400_000L
        val facts = listOf(
            ArchivalFactRow(1L, "Raw Transcript (pre-sleep): BTCUSDT order block note", embeddingModel = "none", sourceRole = "raw-backup", importance = 1.0, timestamp = nowMs),
            ArchivalFactRow(2L, "BTCUSDT 15m max risk 1% stop discipline rule", embeddingModel = "none", sourceRole = "core", importance = 0.95, timestamp = nowMs - 45L * dayMs),
            ArchivalFactRow(3L, "BTCUSDT 15m order block breakout setup confirmed", embeddingModel = "none", sourceRole = "sleep-cycle", importance = 0.85, timestamp = nowMs - 3_600_000L),
            ArchivalFactRow(4L, "BTCUSDT 15m order block breakout setup confirmed!", embeddingModel = "none", sourceRole = "sleep-cycle", importance = 0.80, timestamp = nowMs - 7_200_000L),
            ArchivalFactRow(5L, "BTCUSDT 15m order block note", embeddingModel = "none", sourceRole = "sleep-cycle", importance = 0.85, timestamp = nowMs - 21L * dayMs),
        )

        val keywordHits = MemoryCurationHelper.rankKeywordMatches(facts, "BTCUSDT 15m order block risk rule", limit = 10, nowMs = nowMs)
        val merged = MemoryCurationHelper.mergeSemanticAndKeyword(semanticHits = emptyList(), keywordHits = keywordHits, limit = 10)
        val deduped = MemoryCurationHelper.deduplicateHits(merged, limit = 10)

        assertFalse(deduped.any { it.id == 1L }, "Raw pre-sleep backups must stay excluded offline")
        assertTrue(deduped.any { it.id == 2L }, "45-day core rule must survive offline recall")
        assertEquals(1, deduped.count { it.id == 3L || it.id == 4L }, "Near-duplicate offline hits must collapse")
        assertTrue(deduped.first().id == 2L, "Core rule (decay-exempt) should outrank stale/noise offline notes")
    }
}
