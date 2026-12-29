package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PositionHoldGuardParityTest {
    private fun assertNear(expected: Double, actual: Double, eps: Double = 1e-6) {
        assertTrue(abs(expected - actual) <= eps, "Expected $expected, got $actual (diff=${abs(expected - actual)})")
    }

    @Test
    fun positionHoldDurationAndAutoDecayMatchesWebTs() {
        val now = 1_784_152_320_000.0
        val hr = 3_600_000.0

        val freshExact = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput(
                symbol = "btcusdt",
                side = "long",
                nowMs = now,
                openPositions = listOf(
                    OpenPositionHoldRecord("BTCUSDT", "long", now - 48.0 * hr),
                    OpenPositionHoldRecord("BTCUSDT", "short", now - 120.0 * hr), // opposite side ignored
                    OpenPositionHoldRecord("ETHUSDT", "long", now - 150.0 * hr), // other symbol ignored
                ),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(freshExact.allowed)
        assertEquals("CLEAR_FRESH_HOLD", freshExact.band)
        assertNull(freshExact.reason)
        assertEquals(1, freshExact.matchingOpenCount)
        assertNear(48.0 * hr, freshExact.oldestHoldMs)
        assertNear(0.8, freshExact.riskMultiplier)

        val aging = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput(
                symbol = "BTCUSDT",
                side = "long",
                nowMs = now,
                openPositions = listOf(
                    OpenPositionHoldRecord("BTCUSDT", "long", now - 10.0 * hr),
                    OpenPositionHoldRecord("BTCUSDT", "long", now - 60.0 * hr),
                ),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(aging.allowed)
        assertEquals("HOLD_AGING_TAPER_HALF", aging.band)
        assertEquals("HOLD_AGING_TAPER", aging.reason)
        assertEquals(2, aging.matchingOpenCount)
        assertNear(60.0 * hr, aging.oldestHoldMs)
        assertNear(0.4, aging.riskMultiplier)

        val expired = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput(
                symbol = "BTCUSDT",
                side = "long",
                nowMs = now,
                openPositions = listOf(OpenPositionHoldRecord("BTCUSDT", "long", now - 96.0 * hr - 1.0)),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(expired.allowed)
        assertEquals("HOLD_EXPIRED_BLOCKED", expired.band)
        assertEquals("HOLD_DURATION_EXCEEDED", expired.reason)
        assertNear(0.0, expired.riskMultiplier)

        val capNoUp = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput(
                symbol = "BTCUSDT",
                side = "long",
                nowMs = now,
                openPositions = listOf(OpenPositionHoldRecord("BTCUSDT", "long", now - 60.0 * hr)),
                taperScale = 1.8,
            ),
        )
        assertTrue(capNoUp.allowed)
        assertNear(1.0, capNoUp.scaleFactor)

        val invFuture = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput(
                symbol = "BTCUSDT",
                side = "long",
                nowMs = now,
                openPositions = listOf(OpenPositionHoldRecord("BTCUSDT", "long", now + 1.0)),
            ),
        )
        val invBounds = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput("BTCUSDT", "long", now, emptyList(), taperAfterMs = 100.0 * hr, maxHoldMs = 96.0 * hr),
        )
        val invNan = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput("BTCUSDT", "long", Double.NaN, emptyList()),
        )
        assertFalse(invFuture.allowed)
        assertEquals("INVALID_HOLD_INPUT", invFuture.band)
        assertEquals("INVALID_HOLD_PARAMS", invFuture.reason)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_HOLD_INPUT", invBounds.band)
        assertFalse(invNan.allowed)
        assertEquals("INVALID_HOLD_INPUT", invNan.band)

        val reduceEx = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput("", "long", Double.NaN, listOf(OpenPositionHoldRecord("BTCUSDT", "long", Double.NaN)), isReduceOnly = true),
        )
        val stopEx = QuantPositionHoldGuard.evaluatePositionHoldGuard(
            PositionHoldInput("BTCUSDT", "long", now, listOf(OpenPositionHoldRecord("BTCUSDT", "long", now - 200.0 * hr)), isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT")
        assertNear(1.0, reduceEx.riskMultiplier)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT")
        assertNear(1.0, stopEx.riskMultiplier)
    }
}
