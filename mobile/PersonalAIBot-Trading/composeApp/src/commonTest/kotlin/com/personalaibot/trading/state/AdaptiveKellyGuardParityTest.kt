package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AdaptiveKellyGuardParityTest {

    @Test
    fun adaptiveKellyDecayMatchesWebParityVectors() {
        val strongPeak = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.60, payoffRatio = 2.0, closedTrades = 25, drawdownPct = 0.0),
        )
        assertTrue(strongPeak.allowed)
        assertEquals("CLEAR_FULL", strongPeak.band)
        assertTrue(abs(strongPeak.fullKelly - 0.4) <= 1e-6)
        assertEquals(1.0, strongPeak.scaleFactor)

        val midEdgePeak = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.55, payoffRatio = 1.8, closedTrades = 20, drawdownPct = 0.0),
        )
        assertTrue(midEdgePeak.allowed)
        assertEquals("KELLY_DECAY_SCALED", midEdgePeak.band)
        assertTrue(abs(midEdgePeak.scaleFactor - 0.75) <= 1e-6)

        val ddDecay = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.60, payoffRatio = 2.0, closedTrades = 20, drawdownPct = 5.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(ddDecay.allowed)
        assertEquals("KELLY_DECAY_SCALED", ddDecay.band)
        assertEquals("KELLY_DRAWDOWN_DECAYED", ddDecay.reason)
        assertTrue(abs(ddDecay.drawdownDecay - 0.75) <= 1e-6)
        assertTrue(abs(ddDecay.riskMultiplier - 0.6) <= 1e-6)

        val comboDecay = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.55, payoffRatio = 1.8, closedTrades = 20, drawdownPct = 5.0),
        )
        assertTrue(comboDecay.allowed)
        assertEquals("KELLY_DECAY_SCALED", comboDecay.band)
        assertTrue(abs(comboDecay.scaleFactor - 0.5625) <= 1e-6)

        val floorClamp = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.60, payoffRatio = 2.0, closedTrades = 20, drawdownPct = 9.0),
        )
        assertTrue(floorClamp.allowed)
        assertEquals("KELLY_FLOOR_CLAMPED", floorClamp.band)
        assertEquals("KELLY_FLOOR_CLAMPED", floorClamp.reason)
        assertTrue(abs(floorClamp.drawdownDecay - 0.19) <= 1e-6)
        assertEquals(0.25, floorClamp.scaleFactor)

        val floorSat = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.60, payoffRatio = 2.0, closedTrades = 20, drawdownPct = 15.0),
        )
        assertTrue(floorSat.allowed)
        assertEquals("KELLY_FLOOR_CLAMPED", floorSat.band)
        assertEquals(0.0, floorSat.drawdownDecay)
        assertEquals(0.25, floorSat.scaleFactor)

        val negBlk = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.30, payoffRatio = 1.5, closedTrades = 15, drawdownPct = 0.0),
        )
        assertFalse(negBlk.allowed)
        assertEquals("NEGATIVE_EXPECTANCY_BLOCK", negBlk.band)
        assertEquals("NEGATIVE_KELLY_EXPECTANCY", negBlk.reason)
        assertEquals(0.0, negBlk.riskMultiplier)

        val negFloor = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(
                winRate = 0.30,
                payoffRatio = 1.5,
                closedTrades = 15,
                drawdownPct = 0.0,
                blockOnNegativeExpectancy = false,
            ),
        )
        assertTrue(negFloor.allowed)
        assertEquals("KELLY_FLOOR_CLAMPED", negFloor.band)
        assertEquals(0.25, negFloor.scaleFactor)

        val warmup = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.30, payoffRatio = 1.0, closedTrades = 9, drawdownPct = 2.0),
        )
        assertTrue(warmup.allowed)
        assertEquals("WARMUP_DEFAULT", warmup.band)
        assertEquals(1.0, warmup.scaleFactor)

        val capNoUp = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.80, payoffRatio = 4.0, closedTrades = 30, drawdownPct = 0.0, maxScale = 2.5),
        )
        assertTrue(capNoUp.allowed)
        assertEquals("CLEAR_FULL", capNoUp.band)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invWr = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 1.2, payoffRatio = 2.0, closedTrades = 15, drawdownPct = 0.0),
        )
        assertFalse(invWr.allowed)
        assertEquals("INVALID_KELLY_INPUT", invWr.band)
        assertEquals("INVALID_KELLY_PARAMS", invWr.reason)

        val invDd = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.60, payoffRatio = 2.0, closedTrades = 15, drawdownPct = -1.0),
        )
        assertFalse(invDd.allowed)
        assertEquals("INVALID_KELLY_INPUT", invDd.band)

        val reduceEx = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = -1.0, payoffRatio = 0.0, closedTrades = 20, drawdownPct = 15.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
            AdaptiveKellyInput(winRate = 0.2, payoffRatio = 1.0, closedTrades = 20, drawdownPct = 15.0, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
