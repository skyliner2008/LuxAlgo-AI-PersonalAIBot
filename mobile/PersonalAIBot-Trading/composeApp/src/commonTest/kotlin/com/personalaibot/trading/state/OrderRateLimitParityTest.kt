package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderRateLimitParityTest {

    @Test
    fun burstThrottleAndClientIntentDedupeMatchWeb() {
        val t0 = 1_700_000_000_000L
        val history = listOf(
            OrderIntentRecord("BTCUSDT", "buy", 50_000.0, t0),
            OrderIntentRecord("BTCUSDT", "buy", 50_100.0, t0 + 10_000L),
            OrderIntentRecord("BTCUSDT", "buy", 50_200.0, t0 + 20_000L, clientIntentId = "intent-abc"),
        )

        val dupPrice = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("BTCUSDT", "buy", 50_200.0, t0 + 30_000L, history)
        assertFalse(dupPrice.allowed)
        assertEquals("DUPLICATE_ORDER_INTENT", dupPrice.reason)
        assertEquals(5_000L, dupPrice.retryAfterMs)

        val dupId = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("BTCUSDT", "sell", 49_000.0, t0 + 25_000L, history, clientIntentId = "intent-abc")
        assertFalse(dupId.allowed)
        assertEquals("DUPLICATE_CLIENT_INTENT_ID", dupId.reason)
        assertEquals(10_000L, dupId.retryAfterMs)

        // Exchange prefix must not bypass per-symbol burst throttle
        val burst = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("BINANCE:BTCUSDT", "buy", 50_500.0, t0 + 40_000L, history)
        assertFalse(burst.allowed)
        assertEquals("ORDER_RATE_LIMIT_EXCEEDED", burst.reason)
        assertEquals(3, burst.symbolOrdersInWindow)
        assertEquals(20_000L, burst.retryAfterMs)

        val otherSym = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("ETHUSDT", "buy", 3_000.0, t0 + 40_000L, history)
        assertTrue(otherSym.allowed)
        assertNull(otherSym.reason)
        assertEquals(0, otherSym.symbolOrdersInWindow)

        val rolled = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("BTCUSDT", "buy", 50_500.0, t0 + 60_000L, history)
        assertTrue(rolled.allowed)
        assertEquals(2, rolled.symbolOrdersInWindow)

        val twoHistory = listOf(
            OrderIntentRecord("BTCUSDT", "buy", 50_000.0, t0),
            OrderIntentRecord("BTCUSDT", "buy", 50_200.0, t0 + 20_000L),
        )
        val afterDedupe = QuantPaperEngine.evaluateOrderRateLimitAndIdempotency("BTCUSDT", "buy", 50_200.0, t0 + 35_000L, twoHistory)
        assertTrue(afterDedupe.allowed)
    }
}
