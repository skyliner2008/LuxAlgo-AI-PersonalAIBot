package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FillLatencyGuardParityTest {

    @Test
    fun fillLatencyGuardMatchesWebParity() {
        val clear = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 250.0, realizedSlippageBps = 5.0, baseRiskMultiplier = 0.8))
        val boundary = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 500.0, realizedSlippageBps = 10.0, baseRiskMultiplier = 0.8))
        val taperLat = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 900.0, baseRiskMultiplier = 0.8))
        val taperSlip = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 150.0, realizedSlippageBps = 15.0, baseRiskMultiplier = 0.8))
        val blockedLat = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 2_500.0, baseRiskMultiplier = 0.8))
        val blockedSlip = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 150.0, realizedSlippageBps = 30.0))
        val capped = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 900.0, taperScale = 1.8))
        val invLat = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = -5.0))
        val invSlip = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 100.0, realizedSlippageBps = Double.NaN))
        val invBounds = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 100.0, taperLatencyMs = 1_500.0, blockLatencyMs = 1_000.0))
        val reduceEx = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = -10.0, isReduceOnly = true))
        val stopEx = FillLatencyGuard.evaluate(FillLatencyGuard.Input(fillLatencyMs = 9_999.0, realizedSlippageBps = 80.0, isStopExit = true))

        assertTrue(clear.allowed)
        assertEquals("FILL_LATENCY_CLEAR", clear.band)
        assertNull(clear.reason)
        assertTrue(abs(clear.riskMultiplier - 0.8) <= 1e-6)

        assertTrue(boundary.allowed)
        assertEquals("FILL_LATENCY_CLEAR", boundary.band)

        assertTrue(taperLat.allowed)
        assertEquals("FILL_LATENCY_TAPER_HALF", taperLat.band)
        assertEquals("FILL_LATENCY_TAPER", taperLat.reason)
        assertTrue(abs(taperLat.riskMultiplier - 0.4) <= 1e-6)

        assertTrue(taperSlip.allowed)
        assertEquals("FILL_LATENCY_TAPER_HALF", taperSlip.band)
        assertTrue(abs(taperSlip.riskMultiplier - 0.4) <= 1e-6)

        assertFalse(blockedLat.allowed)
        assertEquals("FILL_LATENCY_BLOCKED", blockedLat.band)
        assertEquals("FILL_LATENCY_BLOCKED", blockedLat.reason)
        assertEquals(0.0, blockedLat.riskMultiplier)

        assertFalse(blockedSlip.allowed)
        assertEquals("FILL_LATENCY_BLOCKED", blockedSlip.band)

        assertTrue(capped.allowed)
        assertEquals(1.0, capped.scaleFactor)

        assertFalse(invLat.allowed)
        assertEquals("INVALID_FILL_LATENCY_INPUT", invLat.band)
        assertEquals("INVALID_FILL_LATENCY_PARAMS", invLat.reason)

        assertFalse(invSlip.allowed)
        assertEquals("INVALID_FILL_LATENCY_INPUT", invSlip.band)

        assertFalse(invBounds.allowed)
        assertEquals("INVALID_FILL_LATENCY_INPUT", invBounds.band)

        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
