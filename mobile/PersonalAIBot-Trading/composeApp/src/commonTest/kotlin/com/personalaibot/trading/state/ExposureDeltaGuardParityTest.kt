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
}
