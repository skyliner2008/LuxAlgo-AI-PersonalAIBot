package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InstrumentPrecisionParityTest {

    @Test
    fun assetClassSpecsAndRoundingMatchWebTo1e6() {
        val btc = QuantPaperEngine.normalizeOrderPrecision("BTCUSDT", 0.12349, 50_000.126)
        assertTrue(btc.allowed)
        assertNull(btc.reason)
        assertEquals("crypto", btc.spec.assetClass)
        assertTrue(abs(btc.roundedPrice - 50_000.13) <= 1e-6)
        assertTrue(abs(btc.roundedQuantity - 0.1234) <= 1e-6)
        assertTrue(abs(btc.notionalUsd - 6_170.016042) <= 1e-6)

        val btcMin = QuantPaperEngine.normalizeOrderPrecision("BTCUSDT", 0.00015, 50_000.0)
        assertFalse(btcMin.allowed)
        assertEquals("MIN_NOTIONAL_VIOLATION", btcMin.reason)
        assertTrue(abs(btcMin.roundedQuantity - 0.0001) <= 1e-6)
        assertTrue(abs(btcMin.notionalUsd - 5.0) <= 1e-6)

        val btcZero = QuantPaperEngine.normalizeOrderPrecision("BTCUSDT", 0.00009, 50_000.0)
        assertFalse(btcZero.allowed)
        assertEquals("LOT_STEP_BELOW_MIN", btcZero.reason)

        // Exact IEEE-754 multiple must not drop a lot (0.0003 / 0.0001 = 2.9999999999999996)
        val btcExact = QuantPaperEngine.normalizeOrderPrecision("BTCUSDT", 0.0003, 50_000.0)
        assertTrue(btcExact.allowed)
        assertTrue(abs(btcExact.roundedQuantity - 0.0003) <= 1e-6)

        // Half-up tick rounding check (1.098765 -> 1.09877)
        assertTrue(abs(QuantPaperEngine.roundPriceToTick("EURUSD", 1.098765) - 1.09877) <= 1e-6)
        val fx = QuantPaperEngine.normalizeOrderPrecision("EURUSD", 259.9, 1.098764)
        assertTrue(fx.allowed)
        assertEquals("fx", fx.spec.assetClass)
        assertTrue(abs(fx.roundedQuantity - 200.0) <= 1e-6)
        assertTrue(abs(fx.roundedPrice - 1.09876) <= 1e-6)
        assertTrue(abs(fx.notionalUsd - 219.752) <= 1e-6)
        assertEquals("LOT_STEP_BELOW_MIN", QuantPaperEngine.normalizeOrderPrecision("EURUSD", 99.0, 1.1).reason)

        val xau = QuantPaperEngine.normalizeOrderPrecision("OANDA:XAUUSD", 1.999, 2_543.785)
        assertTrue(xau.allowed)
        assertEquals("metals", xau.spec.assetClass)
        assertTrue(abs(xau.roundedQuantity - 1.99) <= 1e-6)
        assertTrue(abs(xau.roundedPrice - 2_543.79) <= 1e-6)
        assertTrue(abs(xau.notionalUsd - 5_062.1421) <= 1e-6)

        val aapl = QuantPaperEngine.normalizeOrderPrecision("AAPL", 4.75, 190.124)
        assertTrue(aapl.allowed)
        assertEquals("equity", aapl.spec.assetClass)
        assertTrue(abs(aapl.roundedQuantity - 4.0) <= 1e-6)
        assertTrue(abs(aapl.roundedPrice - 190.12) <= 1e-6)
        assertTrue(abs(aapl.notionalUsd - 760.48) <= 1e-6)
        assertEquals("LOT_STEP_BELOW_MIN", QuantPaperEngine.normalizeOrderPrecision("AAPL", 0.9, 190.0).reason)
        assertEquals("MIN_NOTIONAL_VIOLATION", QuantPaperEngine.normalizeOrderPrecision("AAPL", 1.0, 9.99).reason)
    }

    @Test
    fun submitPaperOrderEnforcesPrecisionWhenOptedIn() {
        val belowMin = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "AAPL",
            action = "buy",
            price = 190.0,
            notionalUsd = 9.99,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "p-min",
            enforceInstrumentPrecision = true,
        )
        assertFalse(belowMin.accepted)
        assertEquals("MIN_NOTIONAL_VIOLATION", belowMin.rejectCode)

        val belowShare = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "AAPL",
            action = "buy",
            price = 190.124,
            notionalUsd = 100.0,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "p-lot",
            enforceInstrumentPrecision = true,
        )
        assertFalse(belowShare.accepted)
        assertEquals("LOT_STEP_BELOW_MIN", belowShare.rejectCode)

        val fxOk = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "EURUSD",
            action = "buy",
            price = 1.098764,
            notionalUsd = 285.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "p-fx",
            enforceInstrumentPrecision = true,
        )
        assertTrue(fxOk.accepted)
        val pos = fxOk.createdPosition!!
        assertTrue(abs(pos.quantity - 200.0) <= 1e-6)
        assertTrue(abs(pos.averageEntryPrice - 1.09876) <= 1e-6)
        assertTrue(abs(pos.marketValue - 219.752) <= 1e-6)
    }
}
