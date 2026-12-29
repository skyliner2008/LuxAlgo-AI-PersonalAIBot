package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderChurnGuardParityTest {
    private fun assertNear(expected: Double, actual: Double, eps: Double = 1e-6) {
        assertTrue(abs(expected - actual) <= eps, "Expected $expected, got $actual (diff=${abs(expected - actual)})")
    }

    @Test
    fun slidingWindowChurnGuardMatchesWebTs() {
        val now = 1_784_152_320_000.0
        val min = 60_000.0
        fun entry(offsetMin: Double, sym: String = "BTCUSDT", isExit: Boolean = false) =
            OrderChurnEntry(symbol = sym, timestampMs = now + offsetMin * min, isExit = isExit)

        val clear3 = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput(
                symbol = "btcusdt",
                nowMs = now,
                recentEntries = listOf(
                    entry(-50.0), entry(-30.0), entry(-10.0),
                    entry(-61.0), // outside 60m window
                    entry(-5.0, isExit = true), // exit ignored
                    entry(-2.0, sym = "ETHUSDT"), // other symbol ignored
                ),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(clear3.allowed)
        assertEquals("CLEAR_FREQUENCY", clear3.band)
        assertNull(clear3.reason)
        assertEquals(3, clear3.recentEntryCount)
        assertNear(0.8, clear3.riskMultiplier)

        val taper4 = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput(
                symbol = "BTCUSDT",
                nowMs = now,
                recentEntries = listOf(entry(-60.0), entry(-40.0), entry(-20.0), entry(-10.0)),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper4.allowed)
        assertEquals("CHURN_TAPER_HALF", taper4.band)
        assertEquals("CHURN_FREQUENCY_TAPER", taper4.reason)
        assertEquals(4, taper4.recentEntryCount)
        assertNear(0.5, taper4.scaleFactor)
        assertNear(0.4, taper4.riskMultiplier)

        val block6 = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput(
                symbol = "BTCUSDT",
                nowMs = now,
                recentEntries = listOf(entry(-50.0), entry(-45.0), entry(-35.0), entry(-25.0), entry(-15.0), entry(-5.0)),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(block6.allowed)
        assertEquals("CHURN_RATE_BLOCKED", block6.band)
        assertEquals("CHURN_RATE_BLOCKED", block6.reason)
        assertEquals(6, block6.recentEntryCount)
        assertNear(10.0 * min, block6.retryAfterMs)
        assertNear(0.0, block6.riskMultiplier)

        val capNoUp = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput(
                symbol = "BTCUSDT",
                nowMs = now,
                recentEntries = listOf(entry(-40.0), entry(-30.0), entry(-20.0), entry(-10.0)),
                taperScale = 1.8,
            ),
        )
        assertTrue(capNoUp.allowed)
        assertNear(1.0, capNoUp.scaleFactor)

        val invSym = QuantOrderChurnGuard.evaluateOrderChurnGuard(OrderChurnInput("  ", now, emptyList()))
        val invTs = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput("BTCUSDT", now, listOf(OrderChurnEntry("BTCUSDT", Double.NaN))),
        )
        val invBounds = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput("BTCUSDT", now, emptyList(), taperCount = 5, blockCount = 3),
        )
        assertFalse(invSym.allowed)
        assertEquals("INVALID_CHURN_INPUT", invSym.band)
        assertEquals("INVALID_CHURN_PARAMS", invSym.reason)
        assertFalse(invTs.allowed)
        assertEquals("INVALID_CHURN_INPUT", invTs.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_CHURN_INPUT", invBounds.band)

        val reduceEx = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput("", Double.NaN, listOf(OrderChurnEntry("BTCUSDT", Double.NaN)), isReduceOnly = true),
        )
        val stopEx = QuantOrderChurnGuard.evaluateOrderChurnGuard(
            OrderChurnInput("BTCUSDT", now, listOf(entry(-5.0), entry(-4.0), entry(-3.0), entry(-2.0), entry(-1.0), entry(0.0)), isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT")
        assertNear(1.0, reduceEx.riskMultiplier)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT")
        assertNear(1.0, stopEx.riskMultiplier)
    }
}
