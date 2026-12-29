package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VolumeParticipationGuardParityTest {
    @Test
    fun matchesWebVolumeParticipationGuardParity() {
        // Exact 2.0% -> CLEAR_VOLUME_PARTICIPATION
        val clear2 = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(
                orderNotionalUsd = 20_000.0,
                rollingBarDollarVolumeUsd = 1_000_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(clear2.allowed)
        assertEquals("CLEAR_VOLUME_PARTICIPATION", clear2.band)
        assertNull(clear2.reason)
        assertTrue(abs(clear2.participationPct - 2.0) <= 1e-6)
        assertTrue(abs(clear2.riskMultiplier - 0.8) <= 1e-6)

        // 3.5% -> VOLUME_IMPACT_TAPER_HALF (0.8 * 0.5 = 0.4)
        val taper35 = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(
                orderNotionalUsd = 35_000.0,
                rollingBarDollarVolumeUsd = 1_000_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper35.allowed)
        assertEquals("VOLUME_IMPACT_TAPER_HALF", taper35.band)
        assertEquals("VOLUME_IMPACT_TAPER", taper35.reason)
        assertTrue(abs(taper35.participationPct - 3.5) <= 1e-6)
        assertTrue(abs(taper35.riskMultiplier - 0.4) <= 1e-6)

        // 6.0% -> VOLUME_IMPACT_BLOCKED (0x)
        val block6 = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(
                orderNotionalUsd = 60_000.0,
                rollingBarDollarVolumeUsd = 1_000_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(block6.allowed)
        assertEquals("VOLUME_IMPACT_BLOCKED", block6.band)
        assertEquals("VOLUME_IMPACT_BLOCKED", block6.reason)
        assertTrue(abs(block6.participationPct - 6.0) <= 1e-6)
        assertEquals(0.0, block6.riskMultiplier)

        // Cap taperScale <= 1.0
        val capped = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(
                orderNotionalUsd = 30_000.0,
                rollingBarDollarVolumeUsd = 1_000_000.0,
                taperScale = 1.8,
            ),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        // Fail-closed invalid / illiquid inputs
        val invVol = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(10_000.0, 0.0),
        )
        val invNotional = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(Double.NaN, 1_000_000.0),
        )
        val invBounds = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(10_000.0, 1_000_000.0, taperParticipationPct = 6.0, blockParticipationPct = 5.0),
        )
        assertFalse(invVol.allowed)
        assertEquals("INVALID_VOLUME_INPUT", invVol.band)
        assertFalse(invNotional.allowed)
        assertEquals("INVALID_VOLUME_INPUT", invNotional.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_VOLUME_INPUT", invBounds.band)

        // Exit exemptions
        val reduceEx = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(-1.0, 0.0, isReduceOnly = true),
        )
        val stopEx = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
            VolumeParticipationInput(500_000.0, 100_000.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
