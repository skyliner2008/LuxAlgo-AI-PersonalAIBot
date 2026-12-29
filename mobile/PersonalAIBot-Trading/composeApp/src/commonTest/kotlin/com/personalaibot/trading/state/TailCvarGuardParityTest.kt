package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TailCvarGuardParityTest {
    @Test
    fun matchesWebTailCvarGuardParity() {
        // Warmup (< 5 samples) -> CVAR_WARMUP
        val warmup = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(-8.0, 1.0, 0.5), baseRiskMultiplier = 0.8),
        )
        assertTrue(warmup.allowed)
        assertEquals("CVAR_WARMUP", warmup.band)
        assertNull(warmup.reason)
        assertTrue(abs(warmup.riskMultiplier - 0.8) <= 1e-6)

        // Exact 3.0% loss -> CLEAR_TAIL_CVAR
        val clear3 = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -3.0, 0.5, 1.2, -1.0), baseRiskMultiplier = 0.8),
        )
        assertTrue(clear3.allowed)
        assertEquals("CLEAR_TAIL_CVAR", clear3.band)
        assertNull(clear3.reason)
        assertEquals(1, clear3.tailCount)
        assertTrue(abs(clear3.cvarLossPct - 3.0) <= 1e-6)
        assertTrue(abs(clear3.riskMultiplier - 0.8) <= 1e-6)

        // 4.0% loss -> CVAR_ELEVATED_TAPER_HALF (0.8 * 0.5 = 0.4)
        val taper4 = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -4.0, 0.5, 1.2, -1.0), baseRiskMultiplier = 0.8),
        )
        assertTrue(taper4.allowed)
        assertEquals("CVAR_ELEVATED_TAPER_HALF", taper4.band)
        assertEquals("CVAR_ELEVATED_TAPER", taper4.reason)
        assertTrue(abs(taper4.cvarLossPct - 4.0) <= 1e-6)
        assertTrue(abs(taper4.riskMultiplier - 0.4) <= 1e-6)

        // 6.0% loss -> CVAR_EXTREME_BLOCKED (0x)
        val block6 = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -6.0, 0.5, 1.2, -1.0), baseRiskMultiplier = 0.8),
        )
        assertFalse(block6.allowed)
        assertEquals("CVAR_EXTREME_BLOCKED", block6.band)
        assertEquals("CVAR_EXTREME_BLOCKED", block6.reason)
        assertTrue(abs(block6.cvarLossPct - 6.0) <= 1e-6)
        assertEquals(0.0, block6.riskMultiplier)

        // Cap taperScale <= 1.0
        val capped = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -4.0, 0.5, 1.2, -1.0), taperScale = 1.8),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        // Fail-closed invalid inputs
        val invRet = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, Double.NaN, 0.5, 1.2, -1.0)),
        )
        val invConf = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -2.0, 0.5, 1.2, -1.0), confidence = 1.0),
        )
        val invBounds = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(1.0, -2.0, 0.5, 1.2, -1.0), taperCvarPct = 6.0, blockCvarPct = 5.0),
        )
        assertFalse(invRet.allowed)
        assertEquals("INVALID_CVAR_INPUT", invRet.band)
        assertFalse(invConf.allowed)
        assertEquals("INVALID_CVAR_INPUT", invConf.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_CVAR_INPUT", invBounds.band)

        // Exit exemptions
        val reduceEx = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(Double.NaN), isReduceOnly = true),
        )
        val stopEx = QuantTailCvarGuard.evaluateTailCvarGuard(
            TailCvarInput(returnsPct = listOf(-9.0, -8.0, -7.0, -6.0, -5.0), isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
