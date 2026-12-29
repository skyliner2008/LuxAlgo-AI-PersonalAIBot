package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class QuoteStalenessGuardParityTest {

    @Test
    fun quoteStalenessGuardMatchesWebParity() {
        val clear = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 10_000.0, quoteMs = 9_000.0, baseRiskMultiplier = 0.8))
        assertTrue(clear.allowed)
        assertEquals("QUOTE_FRESH_CLEAR", clear.band)
        assertNull(clear.reason)
        assertTrue(abs(clear.ageMs - 1_000.0) <= 1e-6)
        assertTrue(abs(clear.riskMultiplier - 0.8) <= 1e-6)

        val taperAge = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 15_000.0, quoteMs = 11_000.0, baseRiskMultiplier = 0.8))
        assertTrue(taperAge.allowed)
        assertEquals("STALE_QUOTE_TAPER_HALF", taperAge.band)
        assertEquals("STALE_QUOTE_TAPER", taperAge.reason)
        assertTrue(abs(taperAge.ageMs - 4_000.0) <= 1e-6)
        assertTrue(abs(taperAge.riskMultiplier - 0.4) <= 1e-6)

        val taperDrift = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 10_000.0, quoteMs = 9_500.0, venuePriceA = 100.0, venuePriceB = 100.3, baseRiskMultiplier = 0.8))
        assertTrue(taperDrift.allowed)
        assertEquals("STALE_QUOTE_TAPER_HALF", taperDrift.band)
        assertTrue(taperDrift.driftBps > 20.0 && taperDrift.driftBps < 50.0)

        val blockedAge = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 25_000.0, quoteMs = 10_000.0, baseRiskMultiplier = 0.8))
        assertFalse(blockedAge.allowed)
        assertEquals("STALE_QUOTE_BLOCKED", blockedAge.band)
        assertEquals("STALE_QUOTE_BLOCKED", blockedAge.reason)
        assertEquals(0.0, blockedAge.riskMultiplier)

        val blockedDrift = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 10_000.0, quoteMs = 9_500.0, venuePriceA = 100.0, venuePriceB = 101.0))
        assertFalse(blockedDrift.allowed)
        assertEquals("STALE_QUOTE_BLOCKED", blockedDrift.band)

        val capped = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 15_000.0, quoteMs = 11_000.0, taperScale = 1.8))
        assertTrue(capped.allowed)
        assertEquals(1.0, capped.scaleFactor)

        val invNegAge = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 5_000.0, quoteMs = 9_000.0))
        val invVenue = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 10_000.0, quoteMs = 9_000.0, venuePriceA = 100.0, venuePriceB = null))
        val invBounds = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 10_000.0, quoteMs = 9_000.0, taperMs = 5_000.0, blockMs = 2_000.0))
        assertFalse(invNegAge.allowed)
        assertEquals("INVALID_QUOTE_STALENESS_INPUT", invNegAge.band)
        assertFalse(invVenue.allowed)
        assertEquals("INVALID_QUOTE_STALENESS_INPUT", invVenue.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_QUOTE_STALENESS_INPUT", invBounds.band)

        val reduceEx = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 1_000.0, quoteMs = 5_000.0, isReduceOnly = true))
        val stopEx = QuoteStalenessGuard.evaluate(QuoteStalenessGuard.Input(nowMs = 50_000.0, quoteMs = 1_000.0, isStopExit = true))
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.riskMultiplier == 1.0)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.riskMultiplier == 1.0)
        assertEquals("EXIT_EXEMPT", stopEx.band)
    }
}
