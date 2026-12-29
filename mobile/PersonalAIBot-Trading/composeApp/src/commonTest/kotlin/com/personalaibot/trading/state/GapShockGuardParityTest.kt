package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GapShockGuardParityTest {

    @Test
    fun gapShockGuardMatchesWebParity() {
        val clear = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 101.0, prevClose = 100.0, atr = 1.0, baseRiskMultiplier = 0.8))
        assertTrue(clear.allowed)
        assertEquals("GAP_CLEAR", clear.band)
        assertNull(clear.reason)
        assertTrue(abs(clear.gapAtrMultiple - 1.0) <= 1e-6)
        assertTrue(abs(clear.riskMultiplier - 0.8) <= 1e-6)

        val boundary = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 101.5, prevClose = 100.0, atr = 1.0, baseRiskMultiplier = 0.8))
        assertTrue(boundary.allowed)
        assertEquals("GAP_CLEAR", boundary.band)
        assertTrue(abs(boundary.gapAtrMultiple - 1.5) <= 1e-6)

        val taper = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 98.0, prevClose = 100.0, atr = 1.0, baseRiskMultiplier = 0.8))
        assertTrue(taper.allowed)
        assertEquals("GAP_SHOCK_TAPER_HALF", taper.band)
        assertEquals("GAP_SHOCK_TAPER", taper.reason)
        assertTrue(abs(taper.gapAtrMultiple - 2.0) <= 1e-6)
        assertTrue(abs(taper.riskMultiplier - 0.4) <= 1e-6)

        val blocked = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 103.0, prevClose = 100.0, atr = 1.0, baseRiskMultiplier = 0.8))
        assertFalse(blocked.allowed)
        assertEquals("GAP_SHOCK_BLOCKED", blocked.band)
        assertEquals("GAP_SHOCK_BLOCKED", blocked.reason)
        assertTrue(abs(blocked.gapAtrMultiple - 3.0) <= 1e-6)
        assertEquals(0.0, blocked.riskMultiplier)

        val capped = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 102.0, prevClose = 100.0, atr = 1.0, taperScale = 1.8))
        assertTrue(capped.allowed)
        assertEquals(1.0, capped.scaleFactor)

        val invPrice = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 0.0, prevClose = 100.0, atr = 1.0))
        val invAtr = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 101.0, prevClose = 100.0, atr = -1.0))
        val invBounds = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 101.0, prevClose = 100.0, atr = 1.0, taperMultiple = 3.0, blockMultiple = 2.0))
        assertFalse(invPrice.allowed)
        assertEquals("INVALID_GAP_SHOCK_INPUT", invPrice.band)
        assertEquals("INVALID_GAP_SHOCK_PARAMS", invPrice.reason)
        assertFalse(invAtr.allowed)
        assertEquals("INVALID_GAP_SHOCK_INPUT", invAtr.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_GAP_SHOCK_INPUT", invBounds.band)

        val reduceEx = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 0.0, prevClose = 0.0, atr = 0.0, isReduceOnly = true))
        val stopEx = GapShockGuard.evaluate(GapShockGuard.Input(openPrice = 200.0, prevClose = 100.0, atr = 1.0, isStopExit = true))
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
