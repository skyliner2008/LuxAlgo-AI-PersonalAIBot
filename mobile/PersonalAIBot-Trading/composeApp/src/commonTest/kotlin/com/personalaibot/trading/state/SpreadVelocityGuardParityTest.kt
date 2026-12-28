package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SpreadVelocityGuardParityTest {

    @Test
    fun spreadVelocityGuardMatchesWebGoldenVectors() {
        val clear = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 4.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0, 2.5, 3.0)),
        )
        assertTrue(clear.allowed && clear.band == "CLEAR")
        assertTrue(abs(clear.medianSpreadBps - 2.0) <= 1e-6)
        assertTrue(abs(clear.expansionRatio - 2.0) <= 1e-6)
        assertEquals(1.0, clear.riskMultiplier)

        val exactTaperBnd = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 5.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0)),
        )
        assertTrue(exactTaperBnd.allowed && exactTaperBnd.band == "CLEAR")

        val taper = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(
                liveSpreadBps = 6.0,
                baselineSpreadsBps = listOf(1.8, 2.0, 2.2, 2.0),
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper.allowed && taper.taperApplied)
        assertEquals("VELOCITY_SPIKE_TAPER", taper.band)
        assertEquals("SPREAD_VELOCITY_SPIKE_TAPER", taper.reason)
        assertTrue(abs(taper.riskMultiplier - 0.4) <= 1e-6)

        val exactBlockBnd = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 9.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0)),
        )
        assertTrue(exactBlockBnd.allowed && exactBlockBnd.band == "VELOCITY_SPIKE_TAPER")
        assertTrue(abs(exactBlockBnd.riskMultiplier - 0.5) <= 1e-6)

        val block = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 10.0, baselineSpreadsBps = listOf(1.5, 2.0, 2.5, 2.0, 2.0)),
        )
        assertFalse(block.allowed)
        assertEquals("VELOCITY_SPIKE_BLOCK", block.band)
        assertEquals("SPREAD_VELOCITY_SPIKE_BLOCK", block.reason)
        assertTrue(abs(block.expansionRatio - 5.0) <= 1e-6)
        assertEquals(0.0, block.riskMultiplier)

        val evenMed = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(
                liveSpreadBps = 7.0,
                baselineSpreadsBps = listOf(1.0, 2.0, 3.0, 4.0, Double.NaN, -1.0, 0.0),
            ),
        )
        assertTrue(evenMed.allowed && evenMed.band == "VELOCITY_SPIKE_TAPER")
        assertEquals(4, evenMed.baselineSamplesUsed)
        assertTrue(abs(evenMed.medianSpreadBps - 2.5) <= 1e-6)
        assertTrue(abs(evenMed.expansionRatio - 2.8) <= 1e-6)

        val warmup = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 20.0, baselineSpreadsBps = listOf(2.0, 2.0)),
        )
        assertTrue(warmup.allowed && warmup.band == "BASELINE_WARMUP")
        assertEquals(2, warmup.baselineSamplesUsed)
        assertEquals(1.0, warmup.riskMultiplier)

        val invalidLive = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = -1.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0)),
        )
        assertFalse(invalidLive.allowed)
        assertEquals("INVALID_SPREAD_BLOCK", invalidLive.band)
        assertEquals("INVALID_LIVE_SPREAD", invalidLive.reason)

        val reduceEx = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(
                liveSpreadBps = 20.0,
                baselineSpreadsBps = listOf(2.0, 2.0, 2.0),
                baseRiskMultiplier = 0.0,
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inSpikeBlock)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
            SpreadVelocityGuardInput(liveSpreadBps = 20.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0), isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.inSpikeBlock)
        assertEquals("EXIT_EXEMPT", stopEx.band)
    }
}
