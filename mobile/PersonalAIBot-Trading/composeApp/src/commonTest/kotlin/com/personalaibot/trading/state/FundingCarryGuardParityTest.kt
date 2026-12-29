package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Golden parity vectors for [FundingCarryGuard] (TS == Kotlin <= 1e-6).
 * Wave 95, Cycle 536 — Chaos Check 109 (Mobile test #506).
 */
class FundingCarryGuardParityTest {
    @Test
    fun matchesWebFundingCarryGuardVectors() {
        val longClear = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 5.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(longClear.allowed && longClear.band == "CARRY_CLEAR" && longClear.reason == null)
        assertTrue(abs(longClear.adverseCarryBps - 5.0) <= 1e-6)
        assertTrue(abs(longClear.riskMultiplier - 0.8) <= 1e-6)

        val shortEarned = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "short", signedRateBpsPer8h = 25.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(shortEarned.allowed && shortEarned.band == "CARRY_CLEAR" && shortEarned.reason == null)
        assertTrue(abs(shortEarned.adverseCarryBps - (-25.0)) <= 1e-6)
        assertTrue(abs(shortEarned.riskMultiplier - 0.8) <= 1e-6)

        val longTaper = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 15.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(longTaper.allowed && longTaper.band == "ADVERSE_CARRY_TAPER_HALF" && longTaper.reason == "ADVERSE_CARRY_TAPER")
        assertTrue(abs(longTaper.adverseCarryBps - 15.0) <= 1e-6)
        assertTrue(abs(longTaper.riskMultiplier - 0.4) <= 1e-6)

        val shortBlocked = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "short", signedRateBpsPer8h = -35.0, baseRiskMultiplier = 0.8),
        )
        assertFalse(shortBlocked.allowed)
        assertEquals("EXTREME_CARRY_BLOCKED", shortBlocked.band)
        assertEquals("EXTREME_CARRY_BLOCKED", shortBlocked.reason)
        assertTrue(abs(shortBlocked.adverseCarryBps - 35.0) <= 1e-6)
        assertEquals(0.0, shortBlocked.riskMultiplier)

        val capped = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 20.0, taperScale = 1.8),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        val invSide = FundingCarryGuard.evaluate(FundingCarryGuard.Input(side = "flat", signedRateBpsPer8h = 5.0))
        val invRate = FundingCarryGuard.evaluate(FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = Double.NaN))
        val invBounds = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 5.0, taperBps = 40.0, blockBps = 20.0),
        )
        assertFalse(invSide.allowed)
        assertEquals("INVALID_FUNDING_CARRY_INPUT", invSide.band)
        assertEquals("INVALID_FUNDING_CARRY_PARAMS", invSide.reason)
        assertFalse(invRate.allowed)
        assertEquals("INVALID_FUNDING_CARRY_INPUT", invRate.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_FUNDING_CARRY_INPUT", invBounds.band)

        val reduceEx = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "", signedRateBpsPer8h = Double.NaN, isReduceOnly = true),
        )
        val stopEx = FundingCarryGuard.evaluate(
            FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 50.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
        assertNull(reduceEx.reason)
    }
}
