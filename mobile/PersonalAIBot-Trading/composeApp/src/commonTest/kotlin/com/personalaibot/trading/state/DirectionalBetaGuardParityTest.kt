package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DirectionalBetaGuardParityTest {
    @Test
    fun matchesWebDirectionalBetaGuardParity() {
        // Exact 120% -> CLEAR_BETA_BALANCE
        val clear120 = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(
                equity = 100_000.0,
                existingPositions = listOf(DirectionalBetaPosition(80_000.0, "long", 1.0)),
                candidateNotionalUsd = 40_000.0,
                candidateSide = "long",
                candidateBeta = 1.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(clear120.allowed)
        assertEquals("CLEAR_BETA_BALANCE", clear120.band)
        assertNull(clear120.reason)
        assertTrue(abs(clear120.postNetBetaPct - 120.0) <= 1e-6)
        assertTrue(abs(clear120.riskMultiplier - 0.8) <= 1e-6)

        // 150% -> BETA_SKEW_TAPER_HALF (0.8 * 0.5 = 0.4)
        val taper150 = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(
                equity = 100_000.0,
                existingPositions = listOf(DirectionalBetaPosition(100_000.0, "long", 1.0)),
                candidateNotionalUsd = 25_000.0,
                candidateSide = "long",
                candidateBeta = 2.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper150.allowed)
        assertEquals("BETA_SKEW_TAPER_HALF", taper150.band)
        assertEquals("BETA_SKEW_TAPER", taper150.reason)
        assertTrue(abs(taper150.postNetBetaPct - 150.0) <= 1e-6)
        assertTrue(abs(taper150.riskMultiplier - 0.4) <= 1e-6)

        // 200% -> BETA_SKEW_BLOCKED
        val block200 = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(
                equity = 100_000.0,
                existingPositions = listOf(DirectionalBetaPosition(150_000.0, "short", 1.0)),
                candidateNotionalUsd = 50_000.0,
                candidateSide = "short",
                candidateBeta = 1.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(block200.allowed)
        assertEquals("BETA_SKEW_BLOCKED", block200.band)
        assertEquals("BETA_SKEW_BLOCKED", block200.reason)
        assertTrue(abs(block200.postNetBetaPct - (-200.0)) <= 1e-6)
        assertEquals(0.0, block200.riskMultiplier)

        // Hedge reducing |netBetaPct| (200% -> 160%) -> HEDGE_BETA_RELIEF 1.0x
        val hedge = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(
                equity = 100_000.0,
                existingPositions = listOf(DirectionalBetaPosition(200_000.0, "long", 1.0)),
                candidateNotionalUsd = 40_000.0,
                candidateSide = "short",
                candidateBeta = 1.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(hedge.allowed)
        assertEquals("HEDGE_BETA_RELIEF", hedge.band)
        assertNull(hedge.reason)
        assertTrue(abs(hedge.riskMultiplier - 0.8) <= 1e-6)

        // Cap taperScale <= 1.0
        val capped = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(
                equity = 100_000.0,
                existingPositions = listOf(DirectionalBetaPosition(100_000.0, "long", 1.0)),
                candidateNotionalUsd = 40_000.0,
                candidateSide = "long",
                taperScale = 1.8,
            ),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        // Fail-closed invalid inputs
        val invEq = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(0.0, emptyList(), 10_000.0, "long"),
        )
        val invBeta = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(100_000.0, listOf(DirectionalBetaPosition(10_000.0, "long", Double.NaN)), 10_000.0, "long"),
        )
        val invBounds = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(100_000.0, emptyList(), 10_000.0, "long", taperNetBetaPct = 200.0, blockNetBetaPct = 150.0),
        )
        assertFalse(invEq.allowed)
        assertEquals("INVALID_BETA_INPUT", invEq.band)
        assertFalse(invBeta.allowed)
        assertEquals("INVALID_BETA_INPUT", invBeta.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_BETA_INPUT", invBounds.band)

        // Exit exemptions
        val reduceEx = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(Double.NaN, emptyList(), -1.0, "invalid", isReduceOnly = true),
        )
        val stopEx = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
            DirectionalBetaInput(100_000.0, listOf(DirectionalBetaPosition(300_000.0, "long", 1.0)), 10_000.0, "long", isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
