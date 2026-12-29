package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProfitLockGuardParityTest {
    private fun assertNear(expected: Double, actual: Double, eps: Double = 1e-6) {
        assertTrue(abs(expected - actual) <= eps, "Expected $expected, got $actual (diff=${abs(expected - actual)})")
    }

    @Test
    fun intradayProfitLockAndGivebackRatchetMatchesWebTs() {
        val belowTarget = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(
                dailyStartEquity = 100_000.0,
                currentEquity = 101_500.0,
                intradayPeakEquity = 101_999.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(belowTarget.allowed)
        assertEquals("CLEAR_BELOW_TARGET", belowTarget.band)
        assertNull(belowTarget.reason)
        assertNear(1.999, belowTarget.peakProfitPct)
        assertNear(0.8, belowTarget.riskMultiplier)

        val targetExact = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(
                dailyStartEquity = 100_000.0,
                currentEquity = 101_200.0,
                intradayPeakEquity = 102_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(targetExact.allowed)
        assertEquals("PROFIT_TARGET_TAPER_HALF", targetExact.band)
        assertEquals("PROFIT_TARGET_REACHED_TAPER", targetExact.reason)
        assertNear(2.0, targetExact.peakProfitPct)
        assertNear(1.2, targetExact.currentProfitPct)
        assertNear(0.40, targetExact.givebackFraction)
        assertNear(0.5, targetExact.scaleFactor)
        assertNear(0.4, targetExact.riskMultiplier)

        val givebackLocked = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(
                dailyStartEquity = 100_000.0,
                currentEquity = 101_199.0,
                intradayPeakEquity = 102_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(givebackLocked.allowed)
        assertEquals("PROFIT_GIVEBACK_LOCKED", givebackLocked.band)
        assertEquals("PROFIT_GIVEBACK_LOCKED", givebackLocked.reason)
        assertNear(0.4005, givebackLocked.givebackFraction)
        assertNear(0.0, givebackLocked.riskMultiplier)

        val losingDay = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(
                dailyStartEquity = 100_000.0,
                currentEquity = 98_500.0,
                intradayPeakEquity = 99_500.0,
            ),
        )
        assertTrue(losingDay.allowed)
        assertEquals("CLEAR_BELOW_TARGET", losingDay.band)
        assertNear(0.0, losingDay.peakProfitPct)
        assertNear(0.0, losingDay.givebackFraction)

        val capNoUp = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(
                dailyStartEquity = 100_000.0,
                currentEquity = 103_000.0,
                intradayPeakEquity = 103_000.0,
                taperScale = 1.8,
            ),
        )
        assertTrue(capNoUp.allowed)
        assertNear(1.0, capNoUp.scaleFactor)

        val invNan = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(Double.NaN, 100_000.0, 100_000.0),
        )
        val invZeroStart = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(0.0, 100_000.0, 100_000.0),
        )
        val invPeakBelowCurrent = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(100_000.0, 102_000.0, 101_000.0),
        )
        assertFalse(invNan.allowed)
        assertEquals("INVALID_PROFIT_LOCK_INPUT", invNan.band)
        assertEquals("INVALID_PROFIT_LOCK_PARAMS", invNan.reason)
        assertFalse(invZeroStart.allowed)
        assertEquals("INVALID_PROFIT_LOCK_INPUT", invZeroStart.band)
        assertFalse(invPeakBelowCurrent.allowed)
        assertEquals("INVALID_PROFIT_LOCK_INPUT", invPeakBelowCurrent.band)

        val reduceEx = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(Double.NaN, -1.0, -1.0, isReduceOnly = true),
        )
        val stopEx = QuantProfitLockGuard.evaluateProfitLockGuard(
            ProfitLockInput(100_000.0, 99_000.0, 104_000.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT")
        assertNear(1.0, reduceEx.riskMultiplier)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT")
        assertNear(1.0, stopEx.riskMultiplier)
    }
}
