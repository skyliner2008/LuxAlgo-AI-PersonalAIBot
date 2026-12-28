package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MarginBufferGuardParityTest {

    @Test
    fun marginBufferGuardMatchesWebParityVectors() {
        val clrExact = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(60_000.0, 100_000.0, 50_000.0, 48_000.0, 49_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(clrExact.allowed)
        assertEquals("CLEAR_FULL", clrExact.band)
        assertNull(clrExact.reason)
        assertTrue(abs(clrExact.utilizationPct - 60.0) <= 1e-6)
        assertTrue(abs(clrExact.liqBufferMultiple - 2.0) <= 1e-6)
        assertTrue(abs(clrExact.riskMultiplier - 0.8) <= 1e-6)

        val tapUtil = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(61_000.0, 100_000.0, 50_000.0, 47_500.0, 49_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(tapUtil.allowed)
        assertEquals("MARGIN_BUFFER_TAPER_HALF", tapUtil.band)
        assertEquals("MARGIN_UTILIZATION_TAPER", tapUtil.reason)
        assertTrue(abs(tapUtil.utilizationPct - 61.0) <= 1e-6)
        assertTrue(abs(tapUtil.riskMultiplier - 0.4) <= 1e-6)

        val tapLiq = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(40_000.0, 100_000.0, 50_000.0, 48_500.0, 49_000.0, side = "long", baseRiskMultiplier = 0.8),
        )
        assertTrue(tapLiq.allowed)
        assertEquals("MARGIN_BUFFER_TAPER_HALF", tapLiq.band)
        assertEquals("LIQUIDATION_BUFFER_TAPER", tapLiq.reason)
        assertTrue(abs(tapLiq.liqBufferMultiple - 1.5) <= 1e-6)
        assertTrue(abs(tapLiq.riskMultiplier - 0.4) <= 1e-6)

        val tapShort = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(40_000.0, 100_000.0, 50_000.0, 51_500.0, 51_000.0, side = "short"),
        )
        assertTrue(tapShort.allowed)
        assertEquals("MARGIN_BUFFER_TAPER_HALF", tapShort.band)
        assertTrue(abs(tapShort.liqBufferMultiple - 1.5) <= 1e-6)
        assertTrue(abs(tapShort.scaleFactor - 0.5) <= 1e-6)

        val blkUtil = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(81_000.0, 100_000.0, 50_000.0, 47_000.0, 49_000.0),
        )
        assertFalse(blkUtil.allowed)
        assertEquals("MARGIN_BUFFER_BLOCKED", blkUtil.band)
        assertEquals("MARGIN_UTILIZATION_EXCEEDED", blkUtil.reason)
        assertEquals(0.0, blkUtil.riskMultiplier)

        val blkLiq = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(40_000.0, 100_000.0, 50_000.0, 48_800.0, 49_000.0),
        )
        assertFalse(blkLiq.allowed)
        assertEquals("MARGIN_BUFFER_BLOCKED", blkLiq.band)
        assertEquals("LIQUIDATION_BUFFER_TOO_TIGHT", blkLiq.reason)
        assertTrue(abs(blkLiq.liqBufferMultiple - 1.2) <= 1e-6)

        val blkWrongSide = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(20_000.0, 100_000.0, 50_000.0, 50_500.0, 49_000.0, side = "long"),
        )
        assertFalse(blkWrongSide.allowed)
        assertEquals("MARGIN_BUFFER_BLOCKED", blkWrongSide.band)
        assertEquals("LIQUIDATION_BUFFER_TOO_TIGHT", blkWrongSide.reason)
        assertEquals(0.0, blkWrongSide.liqBufferMultiple)

        val capNoUp = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(65_000.0, 100_000.0, 50_000.0, 47_000.0, 49_000.0, taperScale = 1.8),
        )
        assertTrue(capNoUp.allowed)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invNan = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(Double.NaN, 100_000.0, 50_000.0, 47_000.0, 49_000.0),
        )
        assertFalse(invNan.allowed)
        assertEquals("INVALID_MARGIN_INPUT", invNan.band)
        assertEquals("INVALID_MARGIN_PARAMS", invNan.reason)

        val invEqZero = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(10_000.0, 0.0, 50_000.0, 47_000.0, 49_000.0),
        )
        assertFalse(invEqZero.allowed)
        assertEquals("INVALID_MARGIN_INPUT", invEqZero.band)

        val invStopEq = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(10_000.0, 100_000.0, 50_000.0, 47_000.0, 50_000.0),
        )
        assertFalse(invStopEq.allowed)
        assertEquals("INVALID_MARGIN_INPUT", invStopEq.band)

        val reduceEx = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(Double.NaN, 0.0, 50_000.0, 50_500.0, 50_000.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantMarginBufferGuard.evaluateMarginBufferGuard(
            MarginBufferInput(95_000.0, 100_000.0, 50_000.0, 49_500.0, 49_000.0, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
