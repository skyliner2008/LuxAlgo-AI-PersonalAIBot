package com.personalaibot.trading.network

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Cycle 304: Per-Provider Circuit Breaker (3 failures -> 45s cooldown) & Yahoo ticker mapping.
 */
class MarketProviderCircuitBreakerTest {

    @Test
    fun breakerTripsOnThirdConsecutiveFailureAndClosesAfter45s() {
        val cb = MarketProviderCircuitBreaker()
        val t0 = 1_704_067_200_000L

        assertFalse(cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0))
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0))
        assertFalse(cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 1_000L))
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 1_000L))

        val tripped = cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 2_000L)
        assertTrue(tripped, "3rd consecutive failure must trip circuit OPEN")
        assertTrue(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 10_000L))
        assertEquals(37_000L, cb.remainingCooldownMs(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 10_000L))

        // Provider isolation: Yahoo stays CLOSED while Binance is OPEN
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0 + 10_000L))

        // After 45s cooldown elapses, circuit closes cleanly and streak resets
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 47_000L))
        assertEquals(0L, cb.remainingCooldownMs(MarketProviderCircuitBreaker.PROVIDER_BINANCE, t0 + 47_000L))
        assertEquals(0, cb.consecutiveFailures(MarketProviderCircuitBreaker.PROVIDER_BINANCE))
    }

    @Test
    fun successResetsFailureStreakBeforeTrip() {
        val cb = MarketProviderCircuitBreaker()
        val t0 = 1_704_067_200_000L
        assertFalse(cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0))
        assertFalse(cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0 + 500L))
        cb.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
        assertEquals(0, cb.consecutiveFailures(MarketProviderCircuitBreaker.PROVIDER_YAHOO))
        assertFalse(cb.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0 + 1_000L))
        assertFalse(cb.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO, t0 + 1_000L))
    }

    @Test
    fun yahooTickerMappingCoversMetalsFxThaiSetAndCryptoFallback() {
        assertEquals("GC=F", YahooMarketProvider.mapToYahooTicker("OANDA:XAUUSD"))
        assertEquals("SI=F", YahooMarketProvider.mapToYahooTicker("XAGUSD"))
        assertEquals("EURUSD=X", YahooMarketProvider.mapToYahooTicker("FX:EURUSD"))
        assertEquals("PTT.BK", YahooMarketProvider.mapToYahooTicker("SET:PTT"))
        assertEquals("BTC-USD", YahooMarketProvider.mapToYahooTicker("BINANCE:BTCUSDT"))
        assertEquals("NVDA", YahooMarketProvider.mapToYahooTicker("NASDAQ:NVDA"))
        assertEquals("GC=F", YahooMarketProvider.mapToYahooTicker(" oanda:xau\u200B\u2060usd "))
        assertEquals("EURUSD=X", YahooMarketProvider.mapToYahooTicker("fx\u202E:eurusd"))
        assertEquals("60m", YahooMarketProvider.yahooIntervalFor("4h"))
        assertEquals("60m", YahooMarketProvider.yahooIntervalFor(" 4\u200BH "))
    }

    @Test
    fun breakerNormalizesHiddenCharsAndClampsNonPositiveThreshold() {
        val cb = MarketProviderCircuitBreaker(failureThreshold = 0, cooldownMs = -1_000L)
        val t0 = 1_704_067_200_000L
        assertTrue(cb.recordFailure(" bi\u200B\u2060nance ", t0))
        assertEquals(1, cb.consecutiveFailures("BINANCE"))
        assertFalse(cb.isOpen("BINANCE", t0))
    }
}
