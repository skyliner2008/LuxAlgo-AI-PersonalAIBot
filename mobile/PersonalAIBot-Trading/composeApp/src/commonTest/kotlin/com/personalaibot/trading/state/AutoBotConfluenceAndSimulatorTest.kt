package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.RiskHudSnapshot
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Unit Verification Suite for On-Device Auto-Bot 5-Factor Quant Confluence,
 * Wilder ATR(14) 2:1 R:R Brackets, Prop Risk Gate, Single-Fee Accounting,
 * and OCO Take-Profit / Stop-Loss Execution.
 */
class AutoBotConfluenceAndSimulatorTest {

    private fun buildTrendBars(startPrice: Double, stepPerBar: Double, count: Int = 70): List<MarketBar> {
        val baseTime = 1704067200000L
        val out = mutableListOf<MarketBar>()
        var px = startPrice
        for (i in 0 until count) {
            val open = px
            val wave = if (i % 5 == 0) -stepPerBar * 0.35 else stepPerBar
            val close = (open + wave).coerceAtLeast(1.0)
            val high = max(open, close) + abs(stepPerBar) * 0.65
            val low = min(open, close) - abs(stepPerBar) * 0.55
            px = close
            out += MarketBar(baseTime + i * 900_000L, open, high, low, close, 1200.0 + i * 15.0)
        }
        return out
    }

    private fun buildChopBars(anchor: Double = 1000.0, count: Int = 70): List<MarketBar> {
        val baseTime = 1704067200000L
        val out = mutableListOf<MarketBar>()
        var prev = anchor
        for (i in 0 until count) {
            val close = anchor + sin(i * 1.45) * 3.5
            val open = prev
            val high = max(open, close) + 1.5
            val low = min(open, close) - 1.5
            prev = close
            out += MarketBar(baseTime + i * 900_000L, open, high, low, close, 950.0)
        }
        return out
    }

    private fun assertNear(expected: Double, actual: Double, tol: Double = 1e-4, msg: String) {
        assertTrue(abs(expected - actual) <= tol, "$msg: expected=$expected actual=$actual diff=${abs(expected - actual)}")
    }

    @Test
    fun confluenceDetectsStrongBullishTrendWithDisciplined2To1RrAndCappedSizing() {
        val bars = buildTrendBars(startPrice = 40_000.0, stepPerBar = 140.0)
        val closes = bars.map { it.close }
        val res = QuantPaperEngine.computeConfluence(
            bars = bars,
            activePrice = bars.last().close,
            ema20Series = IndicatorMath.ema(closes, 20),
            ema50Series = IndicatorMath.ema(closes, 50),
            tvRating = "STRONG_BUY",
            tvRsi = 62.5,
            equity = 100_000.0,
        )

        assertEquals("long", res.bias, "Uptrend + STRONG_BUY + healthy RSI must score LONG")
        assertTrue(res.score >= 50, "Expected strong bullish score >= 50, got ${res.score}")
        assertTrue(res.confidence in 60..92, "Confidence out of expected bounds: ${res.confidence}")
        assertTrue(res.slPct in 0.5..2.8, "SL% must stay clamped in [0.5, 2.8], got ${res.slPct}")
        assertNear(res.slPct * 2.0, res.tpPct, tol = 1e-6, msg = "TP% must strictly maintain 2:1 R:R vs SL%")
        assertTrue(res.notionalUsd in 500.0..20_000.0, "Notional must respect [$500, $20,000] cap: ${res.notionalUsd}")
        assertEquals(0.0, res.notionalUsd % 50.0, "Notional must step cleanly in $50 increments")
    }

    @Test
    fun confluenceDetectsStrongBearishTrendAndNeutralSidewaysChop() {
        val bearBars = buildTrendBars(startPrice = 60_000.0, stepPerBar = -150.0)
        val bearCloses = bearBars.map { it.close }
        val bearRes = QuantPaperEngine.computeConfluence(
            bars = bearBars,
            activePrice = bearBars.last().close,
            ema20Series = IndicatorMath.ema(bearCloses, 20),
            ema50Series = IndicatorMath.ema(bearCloses, 50),
            tvRating = "STRONG_SELL",
            tvRsi = 38.0,
            equity = 100_000.0,
        )
        assertEquals("short", bearRes.bias, "Downtrend + STRONG_SELL + bearish RSI must score SHORT")
        assertTrue(bearRes.score <= -50, "Expected strong bearish score <= -50, got ${bearRes.score}")

        val chopBars = buildChopBars(anchor = 3_500.0)
        val chopCloses = chopBars.map { it.close }
        val chopRes = QuantPaperEngine.computeConfluence(
            bars = chopBars,
            activePrice = 3_500.0,
            ema20Series = IndicatorMath.ema(chopCloses, 20),
            ema50Series = IndicatorMath.ema(chopCloses, 50),
            tvRating = "NEUTRAL",
            tvRsi = 50.0,
            equity = 100_000.0,
        )
        assertEquals("neutral", chopRes.bias, "Flat sideways market with NEUTRAL rating must hold flat (neutral)")
        assertTrue(chopRes.confidence in 42..54, "Neutral confidence must stay in 42..54: ${chopRes.confidence}")
    }

    @Test
    fun propRiskGateAndKillSwitchEnforceHardPreTradeBlocks() {
        val base = PaperPortfolioState()

        // 1. Kill Switch blocks all orders
        val killBlocked = QuantPaperEngine.submitPaperOrder(
            portfolio = base,
            killSwitchOn = true,
            displaySymbol = "BTC-USD",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 5_000.0,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "pos-kill",
        )
        assertFalse(killBlocked.accepted)
        assertEquals("KILL_SWITCH", killBlocked.rejectCode)

        // 2. Estimated risk > remaining daily headroom is rejected
        val lowHeadroomState = base.copy(
            riskHud = RiskHudSnapshot(currentEquity = 95_200.0, dailyHeadroom = 200.0, maxHeadroom = 5_200.0),
        )
        val riskBlocked = QuantPaperEngine.submitPaperOrder(
            portfolio = lowHeadroomState,
            killSwitchOn = false,
            displaySymbol = "BTC-USD",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 20_000.0, // 2% SL => $400 risk > $200 remaining headroom
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "pos-risk",
        )
        assertFalse(riskBlocked.accepted)
        assertEquals("PROP_RISK_GATE", riskBlocked.rejectCode)

        // 3. Exposure exceeding 2x fee-adjusted equity is rejected
        // 7 x $25,000 = $175,000 exposure; equity after 7 x $10 entry fees = $99,930 => 2x cap = $199,860
        var stacked = base
        repeat(7) { idx ->
            val r = QuantPaperEngine.submitPaperOrder(
                portfolio = stacked,
                killSwitchOn = false,
                displaySymbol = "SYM-$idx",
                action = "buy",
                price = 100.0,
                notionalUsd = 25_000.0,
                tpPct = 2.0,
                slPct = 1.0,
                positionId = "pos-$idx",
            )
            assertTrue(r.accepted, "Order $idx within 2x equity cap should succeed")
            stacked = r.state
        }
        val exposureBlocked = QuantPaperEngine.submitPaperOrder(
            portfolio = stacked,
            killSwitchOn = false,
            displaySymbol = "SYM-OVER",
            action = "buy",
            price = 100.0,
            notionalUsd = 25_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "pos-over",
        )
        assertFalse(exposureBlocked.accepted)
        assertEquals("MAX_EXPOSURE", exposureBlocked.rejectCode)
    }

    @Test
    fun singleFeeRoundTripReconcilesCashEquityAndJournalToThePenny() {
        val initial = PaperPortfolioState()
        val opened = QuantPaperEngine.submitPaperOrder(
            portfolio = initial,
            killSwitchOn = false,
            displaySymbol = "ETH-USD",
            action = "buy",
            price = 2_000.0,
            notionalUsd = 10_000.0, // qty = 5.0, entryFee = $4.00
            tpPct = 2.0,            // TP = 2040.0
            slPct = 1.0,            // SL = 1980.0
            positionId = "pos-eth-1",
        )
        assertTrue(opened.accepted)
        assertNear(4.0, opened.entryFeeUsd, msg = "0.04% entry fee on $10,000 must be $4.00")
        assertNear(99_996.0, opened.state.cash, msg = "Cash immediately after open must deduct single entry fee")
        assertNear(99_996.0, opened.state.equity, msg = "Equity immediately after open must reflect single entry fee")
        assertNear(99_996.0, opened.state.riskHud.currentEquity, msg = "RiskHud equity must update on order open")

        // Move price to exact TP (2040.0 => +$200 gross unrealized)
        val mtmTp = QuantPaperEngine.markToMarket(opened.state, mapOf("ETH-USD" to 2_040.0))
        assertEquals(listOf("pos-eth-1" to "TP HIT"), mtmTp.triggeredCloses, "Long must trigger TP HIT at 2040.0")
        assertNear(200.0, mtmTp.state.unrealizedPnl, msg = "Unrealized P&L at +2% on $10,000 must be +$200.00")

        // Execute TP close
        val closed = QuantPaperEngine.closePaperPosition(mtmTp.state, "pos-eth-1")
        assertTrue(closed.closed)
        val expectedExitFee = 10_200.0 * 0.0004 // $4.08
        val expectedNetPnl = 200.0 - 4.0 - expectedExitFee // +$191.92
        assertNear(expectedExitFee, closed.exitFeeUsd, msg = "Exit fee on $10,200 must be $4.08")
        assertNear(expectedNetPnl, closed.realizedNetPnlUsd, msg = "Round-trip net P&L must be +$191.92")
        assertNear(100_000.0 + expectedNetPnl, closed.state.cash, msg = "Cash must equal $100,000 + netPnl (no entry-fee double-count!)")
        assertNear(closed.state.cash, closed.state.equity, msg = "Flat equity must match cash exactly")
        assertNear(closed.state.equity - 100_000.0, closed.state.journal.netPnl, msg = "Journal netPnl must reconcile identically with equity delta")
        assertEquals(1, closed.state.journal.closedTrades)
        assertEquals(1, closed.state.journal.wins)
        assertNear(1.0, closed.state.journal.winRate!!, msg = "1/1 win rate must be 1.0")
    }

    @Test
    fun shortPositionTriggersStopLossAndUpdatesEdgeScoreAfterThreeTrades() {
        var portfolio = PaperPortfolioState()

        // Trade 1: Short XAU-USD hits SL (-$100 gross)
        val openShort = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "XAU-USD",
            action = "sell",
            price = 3_000.0,
            notionalUsd = 10_000.0,
            tpPct = 2.0, // TP = 2940
            slPct = 1.0, // SL = 3030
            positionId = "short-1",
        )
        assertTrue(openShort.accepted)
        val pos = openShort.createdPosition!!
        assertEquals("short", pos.side)
        assertNear(2_940.0, pos.takeProfit!!, msg = "Short TP must be below entry")
        assertNear(3_030.0, pos.stopLoss!!, msg = "Short SL must be above entry")

        val mtmSl = QuantPaperEngine.markToMarket(openShort.state, mapOf("XAU-USD" to 3_030.0))
        assertEquals(listOf("short-1" to "SL HIT"), mtmSl.triggeredCloses, "Short must trigger SL HIT when price rises to 3030")
        val close1 = QuantPaperEngine.closePaperPosition(mtmSl.state, "short-1")
        assertTrue(close1.realizedNetPnlUsd < -100.0, "SL close plus round-trip fees must be negative")
        portfolio = close1.state

        // Trade 2 & 3: Two winning trades to cross the 3-trade Edge Score threshold
        for (idx in 2..3) {
            val op = QuantPaperEngine.submitPaperOrder(
                portfolio = portfolio,
                killSwitchOn = false,
                displaySymbol = "BTC-USD",
                action = "buy",
                price = 50_000.0,
                notionalUsd = 10_000.0,
                tpPct = 2.0,
                slPct = 1.0,
                positionId = "win-$idx",
            )
            val mtm = QuantPaperEngine.markToMarket(op.state, mapOf("BTC-USD" to 51_000.0))
            assertEquals(listOf("win-$idx" to "TP HIT"), mtm.triggeredCloses)
            portfolio = QuantPaperEngine.closePaperPosition(mtm.state, "win-$idx").state
        }

        assertEquals(3, portfolio.journal.closedTrades)
        assertEquals(2, portfolio.journal.wins)
        assertNear(2.0 / 3.0, portfolio.journal.winRate!!, msg = "Win rate after 2W 1L must be 66.67%")
        assertNotNull(portfolio.journal.profitFactor, "Profit factor must be calculated when both wins and losses exist")
        assertTrue(portfolio.journal.profitFactor!! > 3.0, "2x 2% wins vs 1x 1% loss must yield PF > 3.0")
        assertNotNull(portfolio.journal.edgeScore, "Edge Score must populate once >= 3 trades are closed")
        assertTrue(portfolio.journal.edgeScore!! in 75.0..90.0, "Edge Score should reflect strong 2W/1L 2:1 R:R: ${portfolio.journal.edgeScore}")
        assertNear(portfolio.equity - 100_000.0, portfolio.journal.netPnl, msg = "Cumulative Journal netPnl must reconcile identically with equity delta")
    }

    @Test
    fun closedTradeLedgerCapsAt50NewestFirstAndPreservesPeakToTroughMaxDrawdown() {
        var portfolio = PaperPortfolioState()
        for (idx in 1..55) {
            val isLoss = idx <= 2 // Force initial drawdown before 53 wins recover equity
            val op = QuantPaperEngine.submitPaperOrder(
                portfolio = portfolio,
                killSwitchOn = false,
                displaySymbol = "BTC-USD",
                action = "buy",
                price = 50_000.0,
                notionalUsd = 10_000.0,
                tpPct = 2.0,
                slPct = 1.0,
                positionId = "led-$idx",
            )
            assertTrue(op.accepted)
            val exitPx = if (isLoss) 49_000.0 else 50_500.0
            val mtm = QuantPaperEngine.markToMarket(op.state, mapOf("BTC-USD" to exitPx))
            val reason = if (isLoss) "SL HIT" else "MANUAL"
            portfolio = QuantPaperEngine.closePaperPosition(
                portfolio = mtm.state,
                posId = "led-$idx",
                closeReason = reason,
                closedAtMs = 1_766_500_000_000L + idx * 60_000L,
            ).state
        }

        val ledger = portfolio.journal.recentClosedTrades
        assertEquals(55, portfolio.journal.closedTrades, "Total closed count must still track all 55 trades")
        assertEquals(50, ledger.size, "Persisted closed ledger must cap at 50 most recent records")
        assertEquals("led-55-55", ledger.first().id, "Newest trade must appear first")
        assertEquals("led-6-6", ledger.last().id, "Oldest 5 trades must be evicted")
        assertEquals("MANUAL", ledger.first().closeReason)
        assertEquals(1_766_500_000_000L + 55 * 60_000L, ledger.first().closedAtMs, "Timestamp must persist")
        assertTrue(ledger.first().netPnlUsd > 0.0 && ledger.first().returnPct > 0.0 && ledger.first().feesUsd > 0.0)
        assertTrue(portfolio.journal.maxDrawdownUsd > 400.0, "Max drawdown must record the 2 initial -$200 losses + fees even after full recovery: ${portfolio.journal.maxDrawdownUsd}")
        assertTrue(portfolio.journal.maxDrawdownPct > 0.4, "Max drawdown % must be preserved: ${portfolio.journal.maxDrawdownPct}")
    }
}
