package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Cycle 298: Cross-Platform Portfolio Correlation & Multi-Symbol Exposure Cap Guard Parity (TS == Kotlin).
 */
class PortfolioCorrelationGuardTest {

    @Test
    fun resolveCorrelationClusterMatchesWebGoldenVectors() {
        assertEquals("CRYPTO_MAJOR", QuantPaperEngine.resolveCorrelationCluster("BINANCE:BTCUSDT"))
        assertEquals("CRYPTO_MAJOR", QuantPaperEngine.resolveCorrelationCluster("ETH-USD"))
        assertEquals("METALS", QuantPaperEngine.resolveCorrelationCluster("OANDA:XAUUSD"))
        assertEquals("METALS", QuantPaperEngine.resolveCorrelationCluster("XAGUSD"))
        assertEquals("THAI_SET", QuantPaperEngine.resolveCorrelationCluster("PTT.BK"))
        assertEquals("FX_ANTI_USD", QuantPaperEngine.resolveCorrelationCluster("EUR/USD"))
        assertEquals("FX_LONG_USD", QuantPaperEngine.resolveCorrelationCluster("USDTHB"))
        assertEquals("US_TECH_MEGA", QuantPaperEngine.resolveCorrelationCluster("NASDAQ:NVDA"))
        assertEquals("SQQQ", QuantPaperEngine.resolveCorrelationCluster("SQQQ"))
    }

    @Test
    fun correlationGuardMatchesWebDecisionsToSixDecimals() {
        val cryptoStack = QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = 100_000.0,
            symbol = "ETHUSDT",
            side = "long",
            proposedNotionalUsd = 20_000.0,
            positions = listOf(PortfolioExposurePosition("BTCUSDT", "long", 20_000.0)),
        )
        assertFalse(cryptoStack.allowed)
        assertEquals("CORRELATED_EXPOSURE_CAP", cryptoStack.reason)
        assertTrue(abs(cryptoStack.projectedClusterExposureUsd - 40_000.0) <= 1e-6)
        assertTrue(abs(cryptoStack.maxClusterExposureUsd - 35_000.0) <= 1e-6)

        val metalConflict = QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = 100_000.0,
            symbol = "XAGUSD",
            side = "long",
            proposedNotionalUsd = 10_000.0,
            positions = listOf(PortfolioExposurePosition("XAUUSD", "long", 10_000.0)),
        )
        assertFalse(metalConflict.allowed)
        assertEquals("CORRELATED_CLUSTER_CONFLICT", metalConflict.reason)

        val hedgeAllowed = QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = 100_000.0,
            symbol = "ETHUSDT",
            side = "short",
            proposedNotionalUsd = 15_000.0,
            positions = listOf(PortfolioExposurePosition("BTCUSDT", "long", 15_000.0)),
        )
        assertTrue(hedgeAllowed.allowed)
        assertTrue(abs(hedgeAllowed.projectedGrossExposureUsd - 30_000.0) <= 1e-6)

        val grossCap = QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = 100_000.0,
            symbol = "KO",
            side = "long",
            proposedNotionalUsd = 20_000.0,
            positions = listOf(
                PortfolioExposurePosition("BTCUSDT", "long", 30_000.0),
                PortfolioExposurePosition("XAUUSD", "long", 30_000.0),
                PortfolioExposurePosition("JNJ", "long", 25_000.0),
            ),
        )
        assertFalse(grossCap.allowed)
        assertEquals("PORTFOLIO_GROSS_EXPOSURE_CAP", grossCap.reason)
        assertTrue(abs(grossCap.projectedGrossExposureUsd - 105_000.0) <= 1e-6)
    }

    @Test
    fun submitPaperOrderEnforcesCorrelationGuardWhenEnabled() {
        val first = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 20_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "btc-1",
            enforceCorrelationGuard = true,
        )
        assertTrue(first.accepted)

        val stackedEth = QuantPaperEngine.submitPaperOrder(
            portfolio = first.state,
            killSwitchOn = false,
            displaySymbol = "ETHUSDT",
            action = "buy",
            price = 3_000.0,
            notionalUsd = 20_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "eth-1",
            enforceCorrelationGuard = true,
        )
        assertFalse(stackedEth.accepted)
        assertEquals("CORRELATED_EXPOSURE_CAP", stackedEth.rejectCode)

        val hedgedEth = QuantPaperEngine.submitPaperOrder(
            portfolio = first.state,
            killSwitchOn = false,
            displaySymbol = "ETHUSDT",
            action = "sell",
            price = 3_000.0,
            notionalUsd = 15_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "eth-hedge",
            enforceCorrelationGuard = true,
        )
        assertTrue(hedgedEth.accepted, "Opposite-direction crypto hedge must stay allowed")

        val gold = QuantPaperEngine.submitPaperOrder(
            portfolio = hedgedEth.state,
            killSwitchOn = false,
            displaySymbol = "OANDA:XAUUSD",
            action = "buy",
            price = 2_400.0,
            notionalUsd = 15_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "xau-1",
            enforceCorrelationGuard = true,
        )
        assertTrue(gold.accepted, "Uncorrelated metals position within gross cap must succeed")
    }
}
