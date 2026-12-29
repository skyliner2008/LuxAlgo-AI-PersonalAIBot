package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SectorClusterGuardParityTest {
    @Test
    fun matchesWebSectorClusterGuardParity() {
        // Exact 40% (other cluster ignored) -> CLEAR_CLUSTER_BALANCE
        val clear40 = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(
                equity = 100_000.0,
                activeCluster = "crypto_major",
                existingPositions = listOf(
                    SectorClusterPosition("CRYPTO_MAJOR", 20_000.0),
                    SectorClusterPosition("FX_G10", 50_000.0),
                ),
                candidateNotionalUsd = 20_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(clear40.allowed)
        assertEquals("CLEAR_CLUSTER_BALANCE", clear40.band)
        assertNull(clear40.reason)
        assertTrue(abs(clear40.postClusterPct - 40.0) <= 1e-6)
        assertTrue(abs(clear40.riskMultiplier - 0.8) <= 1e-6)

        // 50% -> CLUSTER_CAP_TAPER_HALF (0.8 * 0.5 = 0.4)
        val taper50 = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(
                equity = 100_000.0,
                activeCluster = "METALS",
                existingPositions = listOf(SectorClusterPosition("metals", 30_000.0)),
                candidateNotionalUsd = 20_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(taper50.allowed)
        assertEquals("CLUSTER_CAP_TAPER_HALF", taper50.band)
        assertEquals("CLUSTER_CAP_TAPER", taper50.reason)
        assertTrue(abs(taper50.postClusterPct - 50.0) <= 1e-6)
        assertTrue(abs(taper50.riskMultiplier - 0.4) <= 1e-6)

        // 65% -> CLUSTER_CAP_BLOCKED (0x)
        val block65 = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(
                equity = 100_000.0,
                activeCluster = "US_EQUITY",
                existingPositions = listOf(SectorClusterPosition("US_EQUITY", 45_000.0)),
                candidateNotionalUsd = 20_000.0,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertFalse(block65.allowed)
        assertEquals("CLUSTER_CAP_BLOCKED", block65.band)
        assertEquals("CLUSTER_CAP_BLOCKED", block65.reason)
        assertTrue(abs(block65.postClusterPct - 65.0) <= 1e-6)
        assertEquals(0.0, block65.riskMultiplier)

        // Cap taperScale <= 1.0
        val capped = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(
                equity = 100_000.0,
                activeCluster = "FX_G10",
                existingPositions = listOf(SectorClusterPosition("FX_G10", 30_000.0)),
                candidateNotionalUsd = 20_000.0,
                taperScale = 1.8,
            ),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        // Fail-closed invalid / blank cluster
        val invCluster = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(100_000.0, "   ", emptyList(), 10_000.0),
        )
        val invEq = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(0.0, "CRYPTO_MAJOR", emptyList(), 10_000.0),
        )
        val invBounds = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(100_000.0, "CRYPTO_MAJOR", emptyList(), 10_000.0, taperClusterPct = 70.0, blockClusterPct = 60.0),
        )
        assertFalse(invCluster.allowed)
        assertEquals("INVALID_CLUSTER_INPUT", invCluster.band)
        assertFalse(invEq.allowed)
        assertEquals("INVALID_CLUSTER_INPUT", invEq.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_CLUSTER_INPUT", invBounds.band)

        // Exit exemptions
        val reduceEx = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(Double.NaN, "", emptyList(), -1.0, isReduceOnly = true),
        )
        val stopEx = QuantSectorClusterGuard.evaluateSectorClusterGuard(
            SectorClusterInput(100_000.0, "CRYPTO_MAJOR", listOf(SectorClusterPosition("CRYPTO_MAJOR", 90_000.0)), 10_000.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
    }
}
