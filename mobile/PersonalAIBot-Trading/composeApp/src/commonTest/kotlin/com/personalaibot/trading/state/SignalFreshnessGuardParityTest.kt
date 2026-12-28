package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SignalFreshnessGuardParityTest {

    @Test
    fun signalFreshnessGuardMatchesWebParityVectors() {
        val tNow = 1_784_152_320_000.0

        val freshExact = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 120_000.0, tNow, baseRiskMultiplier = 0.8),
        )
        assertTrue(freshExact.allowed)
        assertEquals("CLEAR_FRESH", freshExact.band)
        assertNull(freshExact.reason)
        assertEquals(120_000.0, freshExact.ageMs)
        assertEquals(180_000.0, freshExact.remainingTtlMs)
        assertTrue(abs(freshExact.riskMultiplier - 0.8) <= 1e-6)

        val skewMild = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow + 5_000.0, tNow, baseRiskMultiplier = 0.8),
        )
        assertTrue(skewMild.allowed)
        assertEquals("CLEAR_FRESH", skewMild.band)
        assertEquals(0.0, skewMild.ageMs)
        assertEquals(300_000.0, skewMild.remainingTtlMs)

        val skewBlk = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow + 5_001.0, tNow),
        )
        assertFalse(skewBlk.allowed)
        assertEquals("SIGNAL_FRESHNESS_BLOCKED", skewBlk.band)
        assertEquals("FUTURE_SIGNAL_TIMESTAMP", skewBlk.reason)
        assertEquals(-5_001.0, skewBlk.ageMs)
        assertEquals(0.0, skewBlk.riskMultiplier)

        val agingTap = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 120_001.0, tNow, baseRiskMultiplier = 0.8),
        )
        assertTrue(agingTap.allowed)
        assertEquals("SIGNAL_AGING_TAPER_HALF", agingTap.band)
        assertEquals("SIGNAL_STALE_TAPER", agingTap.reason)
        assertEquals(179_999.0, agingTap.remainingTtlMs)
        assertTrue(abs(agingTap.riskMultiplier - 0.4) <= 1e-6)

        val ttlExact = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 300_000.0, tNow),
        )
        assertTrue(ttlExact.allowed)
        assertEquals("SIGNAL_AGING_TAPER_HALF", ttlExact.band)
        assertEquals(0.0, ttlExact.remainingTtlMs)

        val ttlBlk = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 300_001.0, tNow),
        )
        assertFalse(ttlBlk.allowed)
        assertEquals("SIGNAL_EXPIRED_BLOCKED", ttlBlk.band)
        assertEquals("SIGNAL_TTL_EXCEEDED", ttlBlk.reason)
        assertEquals(0.0, ttlBlk.remainingTtlMs)
        assertEquals(0.0, ttlBlk.riskMultiplier)

        val capNoUp = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 180_000.0, tNow, taperScale = 1.8),
        )
        assertTrue(capNoUp.allowed)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invNan = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(Double.NaN, tNow),
        )
        assertFalse(invNan.allowed)
        assertEquals("INVALID_SIGNAL_INPUT", invNan.band)
        assertEquals("INVALID_SIGNAL_PARAMS", invNan.reason)

        val invNeg = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(-1.0, tNow),
        )
        assertFalse(invNeg.allowed)
        assertEquals("INVALID_SIGNAL_INPUT", invNeg.band)

        val invBounds = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 10_000.0, tNow, taperAfterMs = 400_000.0, maxTtlMs = 300_000.0),
        )
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_SIGNAL_INPUT", invBounds.band)

        val reduceEx = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(Double.NaN, -1.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
            SignalFreshnessInput(tNow - 900_000.0, tNow, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
