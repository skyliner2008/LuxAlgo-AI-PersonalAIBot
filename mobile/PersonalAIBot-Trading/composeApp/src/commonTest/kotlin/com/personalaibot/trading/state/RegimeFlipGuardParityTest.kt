package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RegimeFlipGuardParityTest {

    @Test
    fun regimeFlipGuardMatchesWebGoldenVectors() {
        val t0 = 1_784_160_000_000L
        val min = 60_000L
        fun ev(offsetMin: Long, dir: String) = RegimeFlipEvent(t0 + offsetMin * min, dir)

        val clear = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(listOf(ev(-30, "bull"), ev(-20, "bear"), ev(-10, "bull")), t0),
        )
        assertTrue(clear.allowed && clear.band == "CLEAR")
        assertEquals(2, clear.flipCount)
        assertEquals(1.0, clear.riskMultiplier)

        val neutralSkip = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(
                listOf(ev(-40, "bull"), ev(-30, "neutral"), ev(-20, "bull"), ev(-15, "chop"), ev(-5, "bear")),
                t0,
            ),
        )
        assertTrue(neutralSkip.allowed && neutralSkip.band == "CLEAR")
        assertEquals(1, neutralSkip.flipCount)
        assertEquals(3, neutralSkip.samplesInWindow)
        assertEquals("bear", neutralSkip.lastDirection)

        val taper3 = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(
                listOf(ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "short")),
                t0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper3.allowed && taper3.taperApplied)
        assertEquals("WHIPSAW_TAPER", taper3.band)
        assertEquals("REGIME_FLIP_WHIPSAW_TAPER", taper3.reason)
        assertEquals(3, taper3.flipCount)
        assertTrue(abs(taper3.riskMultiplier - 0.4) <= 1e-6)

        val block5Events = listOf(ev(-40, "bull"), ev(-35, "bear"), ev(-25, "bull"), ev(-18, "bear"), ev(-12, "bull"), ev(-5, "bear"))
        val block5 = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(RegimeFlipGuardInput(block5Events, t0))
        assertFalse(block5.allowed)
        assertEquals("WHIPSAW_COOLDOWN_BLOCK", block5.band)
        assertEquals("REGIME_FLIP_COOLDOWN_BLOCK", block5.reason)
        assertEquals(5, block5.flipCount)
        assertEquals(25L * min, block5.cooldownRemainingMs)
        assertEquals(0.0, block5.riskMultiplier)

        val expiredBlock = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(
                listOf(ev(-55, "bull"), ev(-50, "bear"), ev(-46, "bull"), ev(-42, "bear"), ev(-38, "bull"), ev(-35, "bear")),
                t0,
            ),
        )
        assertTrue(expiredBlock.allowed && expiredBlock.taperApplied)
        assertEquals("WHIPSAW_TAPER", expiredBlock.band)
        assertEquals(0L, expiredBlock.cooldownRemainingMs)
        assertTrue(abs(expiredBlock.riskMultiplier - 0.5) <= 1e-6)

        val pruned = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(
                listOf(ev(-95, "bull"), ev(-90, "bear"), ev(-85, "bull"), ev(-80, "bear"), ev(-20, "bull"), ev(-5, "bear")),
                t0,
            ),
        )
        assertTrue(pruned.allowed && pruned.band == "CLEAR")
        assertEquals(1, pruned.flipCount)
        assertEquals(2, pruned.samplesInWindow)

        val unsorted = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(listOf(ev(-10, "bear"), ev(-40, "bull"), ev(-20, "bull"), ev(-30, "bear")), t0),
        )
        assertTrue(unsorted.allowed && unsorted.band == "WHIPSAW_TAPER")
        assertEquals(3, unsorted.flipCount)

        val reduceEx = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(block5Events, t0, baseRiskMultiplier = 0.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inCooldownBlock)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
            RegimeFlipGuardInput(block5Events, t0, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.inCooldownBlock)
        assertEquals("EXIT_EXEMPT", stopEx.band)
    }
}
