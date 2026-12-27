package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionBlackoutGuardParityTest {

    @Test
    fun newsBlackoutAndFxRolloverMatchWeb() {
        val fomcMs = 1_798_048_800_000L // 2026-12-23T18:00:00Z
        val events = listOf(fomcMs)

        val exactStart = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs - 900_000L, events)
        assertFalse(exactStart.allowed)
        assertEquals("NEWS_BLACKOUT_WINDOW", exactStart.reason)
        assertEquals(1_800_000L, exactStart.remainingBlackoutMs)

        val beforeStart = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs - 900_001L, events)
        assertTrue(beforeStart.allowed)
        assertNull(beforeStart.reason)

        val insideAfter = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 300_000L, events)
        assertFalse(insideAfter.allowed)
        assertEquals(600_000L, insideAfter.remainingBlackoutMs)

        val reduceExempt = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 300_000L, events, isReduceOnly = true)
        assertTrue(reduceExempt.allowed)
        assertTrue(reduceExempt.exemptedReduceOnly)
        assertTrue(reduceExempt.inNewsBlackout)

        val afterEnd = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 900_001L, events)
        assertTrue(afterEnd.allowed)

        // FX 21:55-22:05 UTC rollover exclusion
        val fxRollMs = 1_798_063_080_000L // 2026-12-23T21:58:00Z
        val fxBlocked = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxRollMs)
        assertFalse(fxBlocked.allowed)
        assertEquals("FX_ROLLOVER_BLACKOUT", fxBlocked.reason)
        assertEquals(420_000L, fxBlocked.remainingBlackoutMs)

        val btc247 = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fxRollMs)
        assertTrue(btc247.allowed)

        val fxReduce = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxRollMs, isReduceOnly = true)
        assertTrue(fxReduce.allowed)
        assertTrue(fxReduce.exemptedReduceOnly)
        assertTrue(fxReduce.inFxRollover)

        val fxAfterMs = 1_798_063_501_000L // 2026-12-23T22:05:01Z
        assertTrue(QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxAfterMs).allowed)
    }
}
