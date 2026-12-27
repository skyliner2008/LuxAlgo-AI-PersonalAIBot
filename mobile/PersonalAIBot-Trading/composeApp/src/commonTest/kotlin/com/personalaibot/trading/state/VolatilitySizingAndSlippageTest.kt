package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Cycle 303: Volatility-Scaled Position Sizing & Asset-Class Liquidity Slippage Parity (TS == Kotlin <= 1e-6).
 */
class VolatilitySizingAndSlippageTest {

    @Test
    fun slippageProfilesAndFillPricesMatchWebGoldenVectors() {
        assertEquals(3.0, QuantPaperEngine.resolveAssetSlippageBps("BINANCE:BTCUSDT"))
        assertEquals(2.5, QuantPaperEngine.resolveAssetSlippageBps("OANDA:XAUUSD"))
        assertEquals(1.0, QuantPaperEngine.resolveAssetSlippageBps("EUR/USD"))
        assertEquals(2.0, QuantPaperEngine.resolveAssetSlippageBps("NVDA"))

        assertTrue(abs(QuantPaperEngine.applySlippageToFillPrice(50_000.0, "buy", 3.0) - 50_015.0) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.applySlippageToFillPrice(50_000.0, "sell", 3.0) - 49_985.0) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.applySlippageToFillPrice(2_000.0, "buy", 2.5) - 2_000.5) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.applySlippageToFillPrice(1.1, "sell", 1.0) - 1.09989) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.applySlippageToFillPrice(100.0, "buy", 2.0) - 100.02) <= 1e-6)
    }

    @Test
    fun volatilityScaleFactorMatchesWebGoldenVectors() {
        val normal = QuantPaperEngine.computeVolatilityScaleFactor(2.4, QuantPaperEngine.resolveBaselineAtrPct("NVDA"))
        val high = QuantPaperEngine.computeVolatilityScaleFactor(9.0, QuantPaperEngine.resolveBaselineAtrPct("BTCUSDT"))
        val extreme = QuantPaperEngine.computeVolatilityScaleFactor(25.0, QuantPaperEngine.resolveBaselineAtrPct("NVDA"))
        assertTrue(abs(normal - 1.0) <= 1e-6, "Expected 1.0 at <=2.5x baseline, got $normal")
        assertTrue(abs(high - 0.5) <= 1e-6, "Expected 0.5 at 5x baseline, got $high")
        assertTrue(abs(extreme - 0.25) <= 1e-6, "Expected 0.25 floor, got $extreme")
    }

    @Test
    fun submitPaperOrderAppliesOptInLiquiditySlippage() {
        val res = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 10_000.0,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "slip-btc",
            enableLiquiditySlippage = true,
        )
        assertTrue(res.accepted)
        val entry = res.createdPosition!!.averageEntryPrice
        assertTrue(abs(entry - 50_015.0) <= 1e-6, "Expected 50015.0 adverse buy fill, got $entry")
    }

    @Test
    fun scaledSlippageMatchesWebGoldenVectorsAndCap() {
        val baseBtc = QuantPaperEngine.computeScaledSlippage("BINANCE:BTCUSDT")
        assertTrue(abs(baseBtc.effectiveSlippageBps - 3.0) <= 1e-6)
        assertTrue(!baseBtc.capped)

        val tightBtc = QuantPaperEngine.computeScaledSlippage("BTCUSDT", spreadBps = 1.5)
        assertTrue(abs(tightBtc.spreadMultiple - 0.5) <= 1e-6)
        assertTrue(abs(tightBtc.effectiveSlippageBps - 3.0) <= 1e-6)

        val wideBtc = QuantPaperEngine.computeScaledSlippage("BTCUSDT", price = 50_000.0, side = "buy", spreadBps = 9.0)
        assertTrue(abs(wideBtc.spreadMultiple - 3.0) <= 1e-6)
        assertTrue(abs(wideBtc.effectiveSlippageBps - 6.0) <= 1e-6)
        assertTrue(abs(wideBtc.adjustedFillPrice!! - 50_030.0) <= 1e-6)

        val goldLiq = QuantPaperEngine.computeScaledSlippage(
            symbol = "OANDA:XAUUSD",
            price = 2_000.0,
            side = "sell",
            spreadBps = 5.0,
            orderNotionalUsd = 10_000.0,
            rollingBarNotionalUsd = 200_000.0,
        )
        assertTrue(abs(goldLiq.spreadMultiple - 2.0) <= 1e-6)
        assertTrue(abs(goldLiq.spreadEscalationBps - 1.25) <= 1e-6)
        assertTrue(abs(goldLiq.participationRatio - 0.05) <= 1e-6)
        assertTrue(abs(goldLiq.liquidityImpactBps - 5.0) <= 1e-6)
        assertTrue(abs(goldLiq.effectiveSlippageBps - 8.75) <= 1e-6)
        assertTrue(abs(goldLiq.adjustedFillPrice!! - 1_998.25) <= 1e-6)

        val eurCapped = QuantPaperEngine.computeScaledSlippage(
            symbol = "EUR/USD",
            price = 1.1,
            side = "buy",
            spreadBps = 80.0,
            orderNotionalUsd = 40_000.0,
            rollingBarNotionalUsd = 100_000.0,
        )
        assertTrue(eurCapped.capped)
        assertTrue(abs(eurCapped.rawTotalSlippageBps - 80.5) <= 1e-6)
        assertTrue(abs(eurCapped.effectiveSlippageBps - QuantPaperEngine.MAX_SCALED_SLIPPAGE_BPS) <= 1e-6)
        assertTrue(abs(eurCapped.adjustedFillPrice!! - 1.1055) <= 1e-6)

        val badEq = QuantPaperEngine.computeScaledSlippage("AAPL", spreadBps = Double.NaN, orderNotionalUsd = -500.0)
        assertTrue(abs(badEq.effectiveSlippageBps - 2.0) <= 1e-6)
        assertTrue(!badEq.capped)
    }
}
