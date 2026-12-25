package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Cross-Platform Math Parity Verification Suite (Mobile Kotlin <-> Web TypeScript).
 * Golden vectors are computed directly in Node/TS using Wilder ATR(14), 4bp taker fees,
 * and @luxalgo/journal-core `computeMetrics`, asserted to <= 1e-4 precision.
 */
class CrossPlatformMathParityTest {

    private fun deterministicBars(basePrice: Double): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var px = basePrice
        val baseTime = 1_704_067_200_000L
        for (i in 0 until 60) {
            val delta = sin(i * 0.45) * 3.2 + cos(i * 0.17) * 1.4
            val open = px
            val close = px + delta
            val high = max(open, close) + 1.1 + (i % 4) * 0.35
            val low = min(open, close) - 1.0 - (i % 3) * 0.30
            px = close
            out += MarketBar(baseTime + i * 900_000L, open, high, low, close, 1000.0 + (i % 7) * 250.0)
        }
        return out
    }

    private fun assertNear(expected: Double, actual: Double?, tol: Double = 1e-4, label: String) {
        assertNotNull(actual, "$label must not be null")
        assertTrue(abs(expected - actual) <= tol, "$label mismatch: expected=$expected actual=$actual diff=${abs(expected - actual)}")
    }

    @Test
    fun wilderAtrAndBracketsMatchWebTsTo1e4() {
        // Unclamped mid-volatility vector (basePrice = 500)
        val bars500 = deterministicBars(500.0)
        val last500 = bars500.last().close
        val atr500 = IndicatorMath.atr(bars500, 14).last()
        val conf500 = QuantPaperEngine.computeConfluence(
            bars = bars500,
            activePrice = last500,
            ema20Series = IndicatorMath.ema(bars500.map { it.close }, 20),
            ema50Series = IndicatorMath.ema(bars500.map { it.close }, 50),
            tvRating = "NEUTRAL",
            tvRsi = 50.0,
            equity = 100_000.0,
        )
        assertNear(5.166278707461258, atr500, label = "Unclamped ATR(14)")
        assertNear(1.0271892475821371, conf500.atrPct, label = "Unclamped atrPct")
        assertNear(1.5407838713732058, conf500.slPct, label = "Unclamped slPct")
        assertNear(3.0815677427464117, conf500.tpPct, label = "Unclamped tpPct")

        val openedLong = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "MID",
            action = "buy",
            price = last500,
            notionalUsd = 10_000.0,
            tpPct = conf500.tpPct,
            slPct = conf500.slPct,
            positionId = "long-500",
        )
        assertNear(495.20354018111556, openedLong.createdPosition?.stopLoss, label = "Long SL")
        assertNear(518.4517943646912, openedLong.createdPosition?.takeProfit, label = "Long TP")

        val openedShort = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "MID",
            action = "sell",
            price = last500,
            notionalUsd = 10_000.0,
            tpPct = conf500.tpPct,
            slPct = conf500.slPct,
            positionId = "short-500",
        )
        assertNear(510.70237630349925, openedShort.createdPosition?.stopLoss, label = "Short SL")
        assertNear(487.4541221199236, openedShort.createdPosition?.takeProfit, label = "Short TP")

        // Clamped high-volatility vector (basePrice = 100)
        val bars100 = deterministicBars(100.0)
        val conf100 = QuantPaperEngine.computeConfluence(
            bars = bars100,
            activePrice = bars100.last().close,
            ema20Series = IndicatorMath.ema(bars100.map { it.close }, 20),
            ema50Series = IndicatorMath.ema(bars100.map { it.close }, 50),
            tvRating = "NEUTRAL",
            tvRsi = 50.0,
            equity = 100_000.0,
        )
        assertNear(4.0, conf100.atrPct, label = "Clamped atrPct")
        assertNear(2.8, conf100.slPct, label = "Clamped slPct")
        assertNear(5.6, conf100.tpPct, label = "Clamped tpPct")
    }

    @Test
    fun takerFeesBreakevenWinRateAndProfitFactorMatchWebJournalCore() {
        var state = PaperPortfolioState()
        assertEquals(0.0004, QuantPaperEngine.TAKER_FEE_RATE)

        fun roundTrip(id: String, exitPrice: Double): ClosePositionOutcome {
            val open = QuantPaperEngine.submitPaperOrder(
                portfolio = state,
                killSwitchOn = false,
                displaySymbol = "PAR",
                action = "buy",
                price = 100.0,
                notionalUsd = 10_000.0,
                tpPct = null,
                slPct = null,
                positionId = id,
            )
            assertTrue(open.accepted)
            val mtm = QuantPaperEngine.markToMarket(open.state, mapOf("PAR" to exitPrice))
            val closed = QuantPaperEngine.closePaperPosition(mtm.state, id)
            assertTrue(closed.closed)
            state = closed.state
            return closed
        }

        // Trade 1: Win (+2% -> +191.92 net); zero-loss PF capped at 3.0 (mirrors edge-score.ts:62)
        val c1 = roundTrip("t1", 102.0)
        assertNear(191.92, c1.realizedNetPnlUsd, label = "Win 1 net")
        assertNear(3.0, state.journal.profitFactor, label = "Zero-loss PF cap")
        assertNear(1.0, state.journal.winRate, label = "1/1 win rate")

        // Trade 2: Exact breakeven after 4bp entry+exit fees -> NOT counted as a win!
        val c2 = roundTrip("t2", 100.04 / 0.9996)
        assertNear(0.0, c2.realizedNetPnlUsd, tol = 1e-9, label = "Breakeven net")
        assertEquals(1, state.journal.wins, "Breakeven must not increment wins")
        assertEquals(2, state.journal.closedTrades)
        assertNear(0.5, state.journal.winRate, label = "1 win / 2 closed = 0.50")

        // Trade 3: Win (+3% -> +291.88 net)
        val c3 = roundTrip("t3", 103.0)
        assertNear(291.88, c3.realizedNetPnlUsd, label = "Win 2 net")

        // Trade 4: Loss (-1% -> -107.96 net)
        val c4 = roundTrip("t4", 99.0)
        assertNear(-107.96, c4.realizedNetPnlUsd, label = "Loss 1 net")

        assertEquals(4, state.journal.closedTrades)
        assertEquals(2, state.journal.wins)
        assertNear(0.5, state.journal.winRate, label = "2 wins / 4 closed = 0.50")
        assertNear(375.84, state.journal.netPnl, label = "Cumulative netPnl")
        assertNear(state.equity - 100_000.0, state.journal.netPnl, label = "Equity delta == netPnl")
        assertNear(4.481289366432011, state.journal.profitFactor, label = "Mixed PF")
    }
}
