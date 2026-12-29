package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AtrShockGuardParityTest {
    @Test
    fun matchesWebAtrShockGuardParity() {
        val warmup = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 500.0, baselineAtrs = listOf(100.0, 120.0), baseRiskMultiplier = 0.8),
        )
        assertTrue(warmup.allowed)
        assertEquals("BASELINE_WARMUP", warmup.band)
        assertNull(warmup.reason)
        assertEquals(2, warmup.sampleCount)
        assertTrue(abs(warmup.riskMultiplier - 0.8) <= 1e-6)

        // Odd baseline median = 100.0, 2.0x exact -> CLEAR_NORMAL_ATR
        val clear2x = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 200.0, baselineAtrs = listOf(150.0, 80.0, 100.0), baseRiskMultiplier = 0.8),
        )
        assertTrue(clear2x.allowed)
        assertEquals("CLEAR_NORMAL_ATR", clear2x.band)
        assertNull(clear2x.reason)
        assertTrue(abs(clear2x.baselineMedian - 100.0) <= 1e-6)
        assertTrue(abs(clear2x.expansionRatio - 2.0) <= 1e-6)
        assertTrue(abs(clear2x.riskMultiplier - 0.8) <= 1e-6)

        // Even baseline median = (100+120)/2 = 110.0, 275/110 = 2.5x -> ATR_EXPANSION_TAPER_HALF
        val taper = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 275.0, baselineAtrs = listOf(120.0, 90.0, 140.0, 100.0), baseRiskMultiplier = 0.8),
        )
        assertTrue(taper.allowed)
        assertEquals("ATR_EXPANSION_TAPER_HALF", taper.band)
        assertEquals("ATR_EXPANSION_TAPER", taper.reason)
        assertTrue(abs(taper.baselineMedian - 110.0) <= 1e-6)
        assertTrue(abs(taper.expansionRatio - 2.5) <= 1e-6)
        assertTrue(abs(taper.riskMultiplier - 0.4) <= 1e-6)

        // Block > 3.5x median (360/100 = 3.6x)
        val blocked = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 360.0, baselineAtrs = listOf(100.0, 100.0, 100.0), baseRiskMultiplier = 0.8),
        )
        assertFalse(blocked.allowed)
        assertEquals("ATR_SHOCK_BLOCKED", blocked.band)
        assertEquals("ATR_SHOCK_BLOCKED", blocked.reason)
        assertEquals(0.0, blocked.riskMultiplier)

        // Cap taperScale <= 1.0
        val capped = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 250.0, baselineAtrs = listOf(100.0, 100.0, 100.0), taperScale = 1.8),
        )
        assertTrue(capped.allowed)
        assertEquals(1.0, capped.scaleFactor)

        // Fail-closed invalid inputs
        val invAtr = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 0.0, baselineAtrs = listOf(100.0, 100.0, 100.0)),
        )
        val invSample = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 100.0, baselineAtrs = listOf(100.0, Double.NaN, 100.0)),
        )
        val invBounds = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 100.0, baselineAtrs = listOf(100.0, 100.0, 100.0), taperRatio = 4.0, blockRatio = 3.0),
        )
        assertFalse(invAtr.allowed)
        assertEquals("INVALID_ATR_INPUT", invAtr.band)
        assertEquals("INVALID_ATR_PARAMS", invAtr.reason)
        assertFalse(invSample.allowed)
        assertEquals("INVALID_ATR_INPUT", invSample.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_ATR_INPUT", invBounds.band)

        // Reduce-only & stop exits exempt 1.0x
        val reduceEx = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = Double.NaN, baselineAtrs = emptyList(), isReduceOnly = true),
        )
        val stopEx = QuantAtrShockGuard.evaluateAtrShockGuard(
            AtrShockInput(currentAtr = 999.0, baselineAtrs = listOf(100.0, 100.0, 100.0), isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
