package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PartialTpRunnerParityTest {

    private fun assertNear(expected: Double, actual: Double, tol: Double = 1e-6, label: String = "") {
        assertTrue(actual.isFinite(), "$label must be finite, got $actual")
        assertTrue(abs(expected - actual) <= tol, "$label expected=$expected actual=$actual")
    }

    @Test
    fun partialTp1AndBreakevenRunnerMathMatchesWebExactly() {
        assertNear(52_000.0, QuantPaperEngine.computePartialTp1Level("buy", 50_000.0, 54_000.0), label = "btcTp1")
        assertNear(50_040.0, QuantPaperEngine.computeBreakevenRunnerStop("buy", 50_000.0), label = "btcBe")
        assertNear(2_560.0, QuantPaperEngine.computePartialTp1Level("sell", 2_600.0, 2_520.0), label = "xauTp1")
        assertNear(2_597.92, QuantPaperEngine.computeBreakevenRunnerStop("sell", 2_600.0), label = "xauBe")
        val (q1, q2) = QuantPaperEngine.splitQuantityForPartialTp(0.33333333)
        assertNear(0.33333333, q1 + q2, tol = 1e-8, label = "splitSum")
    }

    @Test
    fun tp1ScaleOutAndRunnerCloseReconcilesSingleFeeAccountingWithZeroDust() {
        var portfolio = PaperPortfolioState()
        val btc = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 10_000.0,
            tpPct = 8.0, // TP2 = 54,000, TP1 = 52,000
            slPct = 4.0, // SL = 48,000
            positionId = "pt-btc",
        )
        assertTrue(btc.accepted)
        portfolio = btc.state
        val origQty = portfolio.positions.first().quantity

        // Tick past TP1 (52,050): 50% scales out and SL ratchets to +8bp breakeven (50,040)
        val mtm1 = QuantPaperEngine.markToMarket(
            portfolio = portfolio,
            priceBySymbolUpper = mapOf("BTCUSDT" to 52_050.0),
            enablePartialTp1Runner = true,
        )
        portfolio = mtm1.state
        assertEquals(listOf("pt-btc"), mtm1.scaledOutIds)
        assertTrue(mtm1.triggeredCloses.isEmpty())
        val runner = portfolio.positions.first()
        assertNear(origQty * 0.5, runner.quantity, tol = 1e-8, label = "runnerQty")
        assertNear(50_040.0, runner.stopLoss!!, label = "runnerBeStop")
        assertEquals(1, portfolio.journal.closedTrades)

        // Tick past TP2 (54,050): close runner and verify exact equity == 100k + netPnl
        val mtm2 = QuantPaperEngine.markToMarket(
            portfolio = portfolio,
            priceBySymbolUpper = mapOf("BTCUSDT" to 54_050.0),
            enablePartialTp1Runner = true,
            partialScaledIds = setOf("pt-btc"),
        )
        portfolio = mtm2.state
        assertEquals(listOf("pt-btc" to "TP HIT"), mtm2.triggeredCloses)
        val closed = QuantPaperEngine.closePaperPosition(portfolio, "pt-btc", "TP HIT")
        assertTrue(closed.closed)
        portfolio = closed.state
        assertTrue(portfolio.positions.isEmpty())
        assertEquals(2, portfolio.journal.closedTrades)
        assertNear(100_000.0 + portfolio.journal.netPnl, portfolio.equity, label = "singleFeeReconcile")
    }

    @Test
    fun shortTp1RunnerHitsBreakevenStopWithoutDoubleScaling() {
        var portfolio = PaperPortfolioState()
        val xau = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "XAUUSD",
            action = "sell",
            price = 2_600.0,
            notionalUsd = 10_000.0,
            tpPct = 3.0769230769, // TP2 ~= 2520, TP1 ~= 2560
            slPct = 1.5,
            positionId = "pt-xau",
        )
        assertTrue(xau.accepted)
        portfolio = xau.state

        val scaled = QuantPaperEngine.markToMarket(
            portfolio = portfolio,
            priceBySymbolUpper = mapOf("XAUUSD" to 2_559.0),
            enablePartialTp1Runner = true,
        )
        portfolio = scaled.state
        assertEquals(listOf("pt-xau"), scaled.scaledOutIds)
        val beStop = portfolio.positions.first().stopLoss!!
        assertNear(2_597.92, beStop, label = "xauBeStop")

        // Bounce to 2,598 triggers BE stop (and does not scale out again)
        val stopped = QuantPaperEngine.markToMarket(
            portfolio = portfolio,
            priceBySymbolUpper = mapOf("XAUUSD" to 2_598.0),
            enablePartialTp1Runner = true,
            partialScaledIds = setOf("pt-xau"),
        )
        assertTrue(stopped.scaledOutIds.isEmpty())
        assertEquals(listOf("pt-xau" to "BE STOP HIT"), stopped.triggeredCloses)
        val closed = QuantPaperEngine.closePaperPosition(stopped.state, "pt-xau", "BE STOP HIT")
        assertTrue(closed.closed)
        assertTrue(closed.state.positions.isEmpty())
        assertNear(100_000.0 + closed.state.journal.netPnl, closed.state.equity, label = "xauReconcile")
    }
}
