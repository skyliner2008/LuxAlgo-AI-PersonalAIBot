package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Golden parity vectors for [DrawdownVelocityGuard] (TS == Kotlin <= 1e-6).
 * Historic 500th Mobile unit test (Wave 92, Cycle 521 — Chaos Check 103).
 */
class DrawdownVelocityGuardParityTest {
    @Test
    fun matchesWebDrawdownVelocityGuardVectors() {
        val clear = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 97_000.0, elapsedHours = 2.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(clear.allowed)
        assertEquals("CLEAR_DD_VELOCITY", clear.band)
        assertNull(clear.reason)
        assertTrue(abs(clear.drawdownPct - 3.0) <= 1e-6)
        assertTrue(abs(clear.velocityPctPerHour - 1.5) <= 1e-6)
        assertTrue(abs(clear.riskMultiplier - 0.8) <= 1e-6)

        val profit = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 102_500.0, elapsedHours = 1.0),
        )
        assertTrue(profit.allowed)
        assertEquals("CLEAR_DD_VELOCITY", profit.band)
        assertEquals(0.0, profit.drawdownPct)
        assertEquals(0.0, profit.velocityPctPerHour)

        val taper = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 96_000.0, elapsedHours = 2.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(taper.allowed)
        assertEquals("DD_VELOCITY_TAPER_HALF", taper.band)
        assertEquals("DD_VELOCITY_TAPER", taper.reason)
        assertTrue(abs(taper.velocityPctPerHour - 2.0) <= 1e-6)
        assertTrue(abs(taper.riskMultiplier - 0.4) <= 1e-6)

        val blocked = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 93_000.0, elapsedHours = 2.0, baseRiskMultiplier = 0.8),
        )
        assertFalse(blocked.allowed)
        assertEquals("DD_VELOCITY_BLOCKED", blocked.band)
        assertEquals("DD_VELOCITY_BLOCKED", blocked.reason)
        assertTrue(abs(blocked.velocityPctPerHour - 3.5) <= 1e-6)
        assertEquals(0.0, blocked.riskMultiplier)

        val capped = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 96_000.0, elapsedHours = 2.0, taperScale = 1.8),
        )
        assertTrue(capped.allowed)
        assertEquals(1.0, capped.scaleFactor)

        val invPeak = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 0.0, currentEquity = 90_000.0, elapsedHours = 1.0),
        )
        val invWindow = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 98_000.0, elapsedHours = 0.0),
        )
        val invBounds = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(
                peakEquity = 100_000.0,
                currentEquity = 98_000.0,
                elapsedHours = 1.0,
                taperPctPerHour = 4.0,
                blockPctPerHour = 3.0,
            ),
        )
        assertFalse(invPeak.allowed)
        assertEquals("INVALID_DD_VELOCITY_INPUT", invPeak.band)
        assertFalse(invWindow.allowed)
        assertEquals("INVALID_DD_VELOCITY_INPUT", invWindow.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_DD_VELOCITY_INPUT", invBounds.band)

        val reduceEx = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = Double.NaN, currentEquity = -1.0, elapsedHours = 0.0, isReduceOnly = true),
        )
        val stopEx = DrawdownVelocityGuard.evaluate(
            DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 80_000.0, elapsedHours = 0.5, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
