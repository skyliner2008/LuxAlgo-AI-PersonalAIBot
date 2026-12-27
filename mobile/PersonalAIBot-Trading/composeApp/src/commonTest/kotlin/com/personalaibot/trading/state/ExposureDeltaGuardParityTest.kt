package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ExposureDeltaGuardParityTest {

    @Test
    fun directionalNetDeltaAndClusterCapsMatchWeb() {
        val cryptoPositions = listOf(
            PortfolioExposurePosition("BTCUSDT", "long", 20_000.0),
            PortfolioExposurePosition("ETHUSDT", "long", 10_000.0),
        )
        val cryptoBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "SOLUSDT",
            side = "long",
            proposedNotionalUsd = 10_000.0,
            positions = cryptoPositions,
        )
        assertFalse(cryptoBlock.allowed)
        assertEquals("CLUSTER_NET_DELTA_CAP_EXCEEDED", cryptoBlock.reason)
        assertEquals("CRYPTO_BETA", cryptoBlock.deltaCluster)
        assertTrue(abs(cryptoBlock.projectedNetDeltaUsd - 40_000.0) <= 1e-6)
        assertTrue(abs(cryptoBlock.headroomUsd - 5_000.0) <= 1e-6)

        val cryptoHedge = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "SOLUSDT",
            side = "short",
            proposedNotionalUsd = 10_000.0,
            positions = cryptoPositions,
        )
        assertTrue(cryptoHedge.allowed)
        assertTrue(cryptoHedge.isRiskReducing)
        assertTrue(abs(cryptoHedge.projectedNetDeltaUsd - 20_000.0) <= 1e-6)

        val cryptoReduce = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "SOLUSDT",
            side = "long",
            proposedNotionalUsd = 10_000.0,
            positions = cryptoPositions,
            isReduceOnly = true,
        )
        assertTrue(cryptoReduce.allowed)
        assertTrue(cryptoReduce.exemptedReduceOnly)

        val fxPositions = listOf(PortfolioExposurePosition("EURUSD", "long", 20_000.0))
        val fxBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "USDJPY",
            side = "short",
            proposedNotionalUsd = 15_000.0,
            positions = fxPositions,
        )
        assertFalse(fxBlock.allowed)
        assertEquals("FX_USD", fxBlock.deltaCluster)
        assertTrue(abs(fxBlock.projectedNetDeltaUsd + 35_000.0) <= 1e-6)

        val fxOffset = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "USDJPY",
            side = "long",
            proposedNotionalUsd = 15_000.0,
            positions = fxPositions,
        )
        assertTrue(fxOffset.allowed)
        assertTrue(fxOffset.isRiskReducing)
        assertTrue(abs(fxOffset.projectedNetDeltaUsd + 5_000.0) <= 1e-6)

        val overCapDerisk = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0,
            symbol = "ETHUSDT",
            side = "short",
            proposedNotionalUsd = 5_000.0,
            positions = listOf(PortfolioExposurePosition("BTCUSDT", "long", 45_000.0)),
        )
        assertTrue(overCapDerisk.allowed)
        assertTrue(overCapDerisk.isRiskReducing)
        assertTrue(abs(overCapDerisk.projectedNetDeltaUsd - 40_000.0) <= 1e-6)
    }

    @Test
    fun antiMartingalePyramidingGuardMatchesWeb() {
        val fresh = QuantPaperEngine.evaluatePyramidingScaleInGuard("buy", null, 0.0, 0.0, 0.0, 0.0, 0.0, 10_000.0)
        assertTrue(fresh.allowed && !fresh.isScaleIn)

        val hedge = QuantPaperEngine.evaluatePyramidingScaleInGuard("sell", "long", 100.0, 95.0, 95.0, 95.0, 10_000.0, 5_000.0)
        assertTrue(hedge.allowed && !hedge.isScaleIn)

        val loser = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 100.0, 98.0, 95.0, 95.0, 10_000.0, 2_000.0)
        assertFalse(loser.allowed)
        assertEquals("ANTI_MARTINGALE_LOSING_POSITION", loser.reason)

        val premature = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 100.0, 103.0, 95.0, 100.0, 10_000.0, 2_000.0)
        assertFalse(premature.allowed)
        assertEquals("MIN_PYRAMID_GAIN_R_NOT_MET", premature.reason)
        assertTrue(abs(premature.unrealizedR - 0.6) <= 1e-6)

        val unprot = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 100.0, 106.0, 95.0, 99.0, 10_000.0, 5_000.0)
        assertFalse(unprot.allowed)
        assertEquals("BREAKEVEN_STOP_REQUIRED", unprot.reason)

        val oversized = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 100.0, 106.0, 95.0, 100.0, 10_000.0, 6_000.0)
        assertFalse(oversized.allowed)
        assertEquals("PYRAMID_SIZE_CAP_EXCEEDED", oversized.reason)
        assertTrue(abs(oversized.maxAddNotionalUsd - 5_000.0) <= 1e-6)
        assertTrue(abs(oversized.recommendedAddNotionalUsd - 5_000.0) <= 1e-6)

        val leg1 = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 100.0, 106.0, 95.0, 100.0, 10_000.0, 5_000.0, existingScaleInLegs = 0)
        assertTrue(leg1.allowed && leg1.isScaleIn && leg1.nextScaleInLeg == 1)
        assertTrue(abs(leg1.unrealizedR - 1.2) <= 1e-6)
        assertTrue(abs(leg1.maxAddNotionalUsd - 5_000.0) <= 1e-6)

        val leg2Short = QuantPaperEngine.evaluatePyramidingScaleInGuard("short", "short", 100.0, 90.0, 105.0, 98.0, 10_000.0, 2_500.0, existingScaleInLegs = 1)
        assertTrue(leg2Short.allowed && leg2Short.nextScaleInLeg == 2 && leg2Short.stopProtectedAtBreakeven)
        assertTrue(abs(leg2Short.maxAddNotionalUsd - 2_500.0) <= 1e-6)

        val leg3Cap = QuantPaperEngine.evaluatePyramidingScaleInGuard("short", "short", 100.0, 90.0, 105.0, 98.0, 10_000.0, 1_000.0, existingScaleInLegs = 2)
        assertFalse(leg3Cap.allowed)
        assertEquals("MAX_PYRAMID_LEGS_REACHED", leg3Cap.reason)
    }
}
