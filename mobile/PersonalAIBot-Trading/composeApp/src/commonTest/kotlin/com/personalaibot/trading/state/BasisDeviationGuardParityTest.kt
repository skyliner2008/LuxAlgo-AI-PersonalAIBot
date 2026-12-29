package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Golden parity vectors for [BasisDeviationGuard] (TS == Kotlin <= 1e-6).
 * Wave 94, Cycle 531 — Chaos Check 107 (Mobile test #504).
 */
class BasisDeviationGuardParityTest {
    @Test
    fun matchesWebBasisDeviationGuardVectors() {
        val clear = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 50_100.0, markPrice = 50_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(clear.allowed && clear.band == "BASIS_ALIGNED_CLEAR" && clear.reason == null)
        assertTrue(abs(clear.basisBps - 20.0) <= 1e-6)
        assertTrue(abs(clear.riskMultiplier - 0.8) <= 1e-6)

        val exactBoundary = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 50_125.0, markPrice = 50_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(exactBoundary.allowed && exactBoundary.band == "BASIS_ALIGNED_CLEAR")
        assertTrue(abs(exactBoundary.basisBps - 25.0) <= 1e-6)

        val taper = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 49_750.0, markPrice = 50_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(taper.allowed && taper.band == "BASIS_DEVIATION_TAPER_HALF" && taper.reason == "BASIS_DEVIATION_TAPER")
        assertTrue(abs(taper.basisBps - 50.0) <= 1e-6)
        assertTrue(abs(taper.riskMultiplier - 0.4) <= 1e-6)

        val blocked = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 50_450.0, markPrice = 50_000.0, baseRiskMultiplier = 0.8),
        )
        assertFalse(blocked.allowed)
        assertEquals("BASIS_DISLOCATION_BLOCKED", blocked.band)
        assertEquals("BASIS_DISLOCATION_BLOCKED", blocked.reason)
        assertTrue(abs(blocked.basisBps - 90.0) <= 1e-6)
        assertEquals(0.0, blocked.riskMultiplier)

        val capped = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 50_250.0, markPrice = 50_000.0, taperScale = 1.8),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        val invPrice = BasisDeviationGuard.evaluate(BasisDeviationGuard.Input(lastPrice = Double.NaN, markPrice = 50_000.0))
        val invMark = BasisDeviationGuard.evaluate(BasisDeviationGuard.Input(lastPrice = 50_000.0, markPrice = 0.0))
        val invBounds = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 50_000.0, markPrice = 50_000.0, taperBps = 80.0, blockBps = 50.0),
        )
        assertFalse(invPrice.allowed)
        assertEquals("INVALID_BASIS_DEVIATION_INPUT", invPrice.band)
        assertEquals("INVALID_BASIS_DEVIATION_PARAMS", invPrice.reason)
        assertFalse(invMark.allowed)
        assertEquals("INVALID_BASIS_DEVIATION_INPUT", invMark.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_BASIS_DEVIATION_INPUT", invBounds.band)

        val reduceEx = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 0.0, markPrice = 0.0, isReduceOnly = true),
        )
        val stopEx = BasisDeviationGuard.evaluate(
            BasisDeviationGuard.Input(lastPrice = 51_000.0, markPrice = 50_000.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
        assertNull(reduceEx.reason)
    }
}
