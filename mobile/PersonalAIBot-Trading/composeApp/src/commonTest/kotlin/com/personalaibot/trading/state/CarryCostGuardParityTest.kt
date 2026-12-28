package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CarryCostGuardParityTest {

    @Test
    fun carryCostGuardMatchesWebAcrossPerpFxTripleSwapAndReduceOnly() {
        val perpBlock = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "crypto", side = "long", expectedHoldHours = 48.0, expectedTpBps = 60.0, fundingRateBpsPer8h = 5.0),
        )
        assertFalse(perpBlock.allowed)
        assertEquals("CARRY_EDGE_BLOCK", perpBlock.band)
        assertEquals("CARRY_EROSION_BLOCK", perpBlock.reason)
        assertEquals(6, perpBlock.carryEvents)
        assertTrue(abs(perpBlock.edgeErosionRatio - 0.5) <= 1e-6)
        assertEquals(0.0, perpBlock.riskMultiplier)

        val perpCredit = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "crypto", side = "short", expectedHoldHours = 48.0, expectedTpBps = 60.0, fundingRateBpsPer8h = 5.0),
        )
        assertTrue(perpCredit.allowed)
        assertEquals("CARRY_CREDIT", perpCredit.band)
        assertTrue(abs(perpCredit.signedCarryBps - -30.0) <= 1e-6)
        assertEquals(0.0, perpCredit.adverseCarryBps)
        assertEquals(1.0, perpCredit.riskMultiplier)

        val perpTaper = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "crypto", side = "buy", expectedHoldHours = 24.0, expectedTpBps = 80.0, fundingRateBpsPer8h = 5.0),
        )
        assertTrue(perpTaper.allowed && perpTaper.taperApplied)
        assertEquals("CARRY_EDGE_TAPER", perpTaper.band)
        assertTrue(abs(perpTaper.edgeErosionRatio - 0.1875) <= 1e-6)
        assertTrue(abs(perpTaper.riskMultiplier - 0.5) <= 1e-6)

        val fxNorm = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "fx", side = "long", expectedHoldHours = 24.0, expectedTpBps = 25.0, overnightSwapBpsPerNight = 4.0),
        )
        assertTrue(fxNorm.allowed && fxNorm.carryEvents == 1)
        assertEquals("CARRY_EDGE_TAPER", fxNorm.band)
        assertTrue(abs(fxNorm.edgeErosionRatio - 0.16) <= 1e-6)

        val fxTriple = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(
                assetClass = "fx",
                side = "long",
                expectedHoldHours = 24.0,
                expectedTpBps = 25.0,
                overnightSwapBpsPerNight = 4.0,
                isTripleSwapDay = true,
            ),
        )
        assertFalse(fxTriple.allowed)
        assertEquals("CARRY_EDGE_BLOCK", fxTriple.band)
        assertEquals(3, fxTriple.carryEvents)
        assertTrue(abs(fxTriple.edgeErosionRatio - 0.48) <= 1e-6)

        val bndTaper = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "crypto", side = "long", expectedHoldHours = 8.0, expectedTpBps = 100.0, fundingRateBpsPer8h = 15.0),
        )
        val bndBlock = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(assetClass = "crypto", side = "long", expectedHoldHours = 8.0, expectedTpBps = 100.0, fundingRateBpsPer8h = 35.0),
        )
        assertEquals("CARRY_EDGE_TAPER", bndTaper.band)
        assertTrue(abs(bndTaper.riskMultiplier - 0.5) <= 1e-6)
        assertEquals("CARRY_EDGE_BLOCK", bndBlock.band)
        assertFalse(bndBlock.allowed)

        val eqZero = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(
                assetClass = "equity",
                side = "long",
                expectedHoldHours = 72.0,
                expectedTpBps = 40.0,
                fundingRateBpsPer8h = 20.0,
                overnightSwapBpsPerNight = 10.0,
            ),
        )
        assertTrue(eqZero.allowed && eqZero.carryEvents == 0)
        assertEquals("NO_CARRY_DRAG", eqZero.band)

        val reduceOk = QuantCarryCostGuard.evaluateCarryCostGuard(
            CarryCostGuardInput(
                assetClass = "fx",
                side = "long",
                expectedHoldHours = 48.0,
                expectedTpBps = 0.0,
                overnightSwapBpsPerNight = 20.0,
                isTripleSwapDay = true,
                baseRiskMultiplier = 0.0,
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceOk.allowed && reduceOk.exemptedReduceOnly)
        assertEquals("REDUCE_ONLY_EXEMPT", reduceOk.band)
        assertEquals(1.0, reduceOk.riskMultiplier)
    }
}
