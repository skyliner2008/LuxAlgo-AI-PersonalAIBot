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
}
