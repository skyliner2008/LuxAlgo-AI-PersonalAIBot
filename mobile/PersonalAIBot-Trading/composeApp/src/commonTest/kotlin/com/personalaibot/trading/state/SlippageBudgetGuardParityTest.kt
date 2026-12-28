package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SlippageBudgetGuardParityTest {

    @Test
    fun slippageBudgetGuardMatchesWebParityVectors() {
        val clrExact = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(10.0, 15.0, 100.0, roundTripFeeBps = 4.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(clrExact.allowed)
        assertEquals("CLEAR_FULL", clrExact.band)
        assertNull(clrExact.reason)
        assertTrue(abs(clrExact.slippageToEdgeRatio - 0.25) <= 1e-6)
        assertTrue(abs(clrExact.netEdgeBps - 71.0) <= 1e-6)
        assertTrue(abs(clrExact.riskMultiplier - 0.8) <= 1e-6)

        val tapJust = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(12.0, 14.0, 100.0, roundTripFeeBps = 4.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(tapJust.allowed)
        assertEquals("SLIPPAGE_TAPER_HALF", tapJust.band)
        assertEquals("SLIPPAGE_BUDGET_TAPER", tapJust.reason)
        assertTrue(abs(tapJust.slippageToEdgeRatio - 0.26) <= 1e-6)
        assertTrue(abs(tapJust.netEdgeBps - 70.0) <= 1e-6)
        assertTrue(abs(tapJust.riskMultiplier - 0.4) <= 1e-6)

        val tapExact45 = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(20.0, 25.0, 100.0, roundTripFeeBps = 4.0),
        )
        assertTrue(tapExact45.allowed)
        assertEquals("SLIPPAGE_TAPER_HALF", tapExact45.band)
        assertTrue(abs(tapExact45.slippageToEdgeRatio - 0.45) <= 1e-6)
        assertTrue(abs(tapExact45.scaleFactor - 0.5) <= 1e-6)
        assertTrue(abs(tapExact45.netEdgeBps - 51.0) <= 1e-6)

        val blkOver45 = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(21.0, 25.0, 100.0, roundTripFeeBps = 4.0),
        )
        assertFalse(blkOver45.allowed)
        assertEquals("SLIPPAGE_BUDGET_BLOCKED", blkOver45.band)
        assertEquals("SLIPPAGE_BUDGET_EXCEEDED", blkOver45.reason)
        assertTrue(abs(blkOver45.slippageToEdgeRatio - 0.46) <= 1e-6)
        assertEquals(0.0, blkOver45.riskMultiplier)

        val blkNegEdge = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(10.0, 10.0, 100.0, roundTripFeeBps = 85.0),
        )
        assertFalse(blkNegEdge.allowed)
        assertEquals("SLIPPAGE_BUDGET_BLOCKED", blkNegEdge.band)
        assertEquals("NEGATIVE_NET_EDGE_BLOCK", blkNegEdge.reason)
        assertTrue(abs(blkNegEdge.netEdgeBps - -5.0) <= 1e-6)

        val capNoUp = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(15.0, 15.0, 100.0, taperScale = 1.8),
        )
        assertTrue(capNoUp.allowed)
        assertEquals("SLIPPAGE_TAPER_HALF", capNoUp.band)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invNan = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(Double.NaN, 5.0, 100.0),
        )
        assertFalse(invNan.allowed)
        assertEquals("INVALID_SLIPPAGE_INPUT", invNan.band)
        assertEquals("INVALID_SLIPPAGE_PARAMS", invNan.reason)

        val invZeroEdge = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(5.0, 5.0, 0.0),
        )
        assertFalse(invZeroEdge.allowed)
        assertEquals("INVALID_SLIPPAGE_INPUT", invZeroEdge.band)

        val invNegSlip = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(-1.0, 5.0, 100.0),
        )
        assertFalse(invNegSlip.allowed)
        assertEquals("INVALID_SLIPPAGE_INPUT", invNegSlip.band)

        val invBadThr = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(5.0, 5.0, 100.0, taperRatioThreshold = 0.5, blockRatioThreshold = 0.4),
        )
        assertFalse(invBadThr.allowed)
        assertEquals("INVALID_SLIPPAGE_INPUT", invBadThr.band)

        val reduceEx = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(Double.NaN, -5.0, 0.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
            SlippageBudgetInput(50.0, 50.0, 100.0, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
