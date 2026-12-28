package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class PortfolioVolBudgetParityTest {

    @Test
    fun portfolioVolBudgetMatchesWebParityVectors() {
        val clearSingle = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = emptyList(),
                candidate = PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0),
            ),
        )
        assertTrue(clearSingle.allowed)
        assertEquals("CLEAR_FULL", clearSingle.band)
        assertEquals("CRYPTO_MAJOR", clearSingle.candidateCluster)
        assertTrue(abs(clearSingle.projectedPortfolioVolPct - 10.0) <= 1e-6)
        assertEquals(1.0, clearSingle.scaleFactor)

        val taperSameCluster = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "long", 20_000.0, 50.0),
                baseRiskMultiplier = 0.8,
            ),
        )
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        assertTrue(taperSameCluster.allowed)
        assertEquals("VOL_BUDGET_TAPERED", taperSameCluster.band)
        assertEquals("PORTFOLIO_VOL_BUDGET_TAPERED", taperSameCluster.reason)
        assertTrue(abs(taperSameCluster.projectedPortfolioVolPct - sqrt(370.0)) <= 1e-6)
        assertTrue(abs(taperSameCluster.scaleFactor - expectedSStar) <= 1e-6)
        assertTrue(abs(taperSameCluster.finalNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(taperSameCluster.finalPortfolioVolPct - 15.0) <= 1e-6)
        assertTrue(abs(taperSameCluster.riskMultiplier - 0.8 * expectedSStar) <= 1e-6)

        val clearCross = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
                candidate = PortfolioVolPosition("OANDA:EURUSD", "long", 20_000.0, 10.0),
            ),
        )
        assertTrue(clearCross.allowed)
        assertEquals("CLEAR_FULL", clearCross.band)
        assertEquals("FX_ANTI_USD", clearCross.candidateCluster)
        assertTrue(abs(clearCross.projectedPortfolioVolPct - sqrt(112.0)) <= 1e-6)
        assertEquals(1.0, clearCross.scaleFactor)

        val hedgeBelow = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "short", 20_000.0, 50.0),
            ),
        )
        assertTrue(hedgeBelow.allowed && hedgeBelow.hedgeReducedRisk)
        assertEquals("CLEAR_FULL", hedgeBelow.band)
        assertTrue(abs(hedgeBelow.projectedPortfolioVolPct - sqrt(30.0)) <= 1e-6)
        assertTrue(hedgeBelow.marginalVolPct < 0.0)

        val hedgeOver = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 40_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "short", 5_000.0, 50.0),
            ),
        )
        assertTrue(hedgeOver.allowed && hedgeOver.hedgeReducedRisk)
        assertEquals("HEDGE_VOL_REDUCTION", hedgeOver.band)
        assertTrue(abs(hedgeOver.projectedPortfolioVolPct - sqrt(321.25)) <= 1e-6)
        assertEquals(1.0, hedgeOver.scaleFactor)

        val blkOver = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 40_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, 50.0),
            ),
        )
        assertFalse(blkOver.allowed)
        assertEquals("VOL_BUDGET_BLOCKED", blkOver.band)
        assertEquals("PORTFOLIO_VOL_BUDGET_EXCEEDED", blkOver.reason)
        assertEquals(0.0, blkOver.scaleFactor)
        assertEquals(0.0, blkOver.finalNotionalUsd)

        val blkMinFloor = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 25_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "long", 30_000.0, 50.0),
            ),
        )
        assertFalse(blkMinFloor.allowed)
        assertEquals("VOL_BUDGET_BLOCKED", blkMinFloor.band)
        assertEquals(0.0, blkMinFloor.finalNotionalUsd)

        val blkNoTaper = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "long", 20_000.0, 50.0),
                taperEnabled = false,
            ),
        )
        assertFalse(blkNoTaper.allowed)
        assertEquals("VOL_BUDGET_BLOCKED", blkNoTaper.band)

        val invEq = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 0.0,
                existingPositions = emptyList(),
                candidate = PortfolioVolPosition("BTCUSDT", "long", 10_000.0, 50.0),
            ),
        )
        assertFalse(invEq.allowed)
        assertEquals("INVALID_VOL_BUDGET_INPUT", invEq.band)
        assertEquals("INVALID_PORTFOLIO_VOL_INPUT", invEq.reason)

        val invVol = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = emptyList(),
                candidate = PortfolioVolPosition("BTCUSDT", "long", 10_000.0, -5.0),
            ),
        )
        assertFalse(invVol.allowed)
        assertEquals("INVALID_VOL_BUDGET_INPUT", invVol.band)

        val reduceEx = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = emptyList(),
                candidate = PortfolioVolPosition("BTCUSDT", "short", 20_000.0, -5.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)
        assertEquals(20_000.0, reduceEx.finalNotionalUsd)

        val stopEx = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
            PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 40_000.0, 50.0)),
                candidate = PortfolioVolPosition("BTCUSDT", "short", 40_000.0, 50.0),
                isStopExit = true,
            ),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
