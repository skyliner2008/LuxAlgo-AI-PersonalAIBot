package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Unified deterministic End-to-End 4-Asset Strategy Replay Parity Suite (`BTC / XAU / EURUSD / AAPL`)
 * mirroring Web Chaos Check 18 to `<= 1e-6` precision with zero NaN, dust, or orphaned legs.
 */
class MultiAssetReplayParityTest {

    private fun assertNear(expected: Double, actual: Double, tol: Double = 1e-6, label: String = "") {
        assertTrue(actual.isFinite(), "$label must be finite, got $actual")
        assertTrue(abs(expected - actual) <= tol, "$label expected=$expected actual=$actual diff=${abs(expected - actual)}")
    }

    @Test
    fun fourAssetSizingSlippageHtfStopsCorrelationAndCircuitBreakerMatchWeb() {
        // 1. Asset-class slippage, volatility scaling & HTF EMA bias alignment
        data class GoldenAsset(
            val raw: String,
            val side: String,
            val entry: Double,
            val expBps: Double,
            val expFill: Double,
            val atrPct: Double,
            val expScale: Double,
            val emaPrice: Double,
            val emaFast: Double,
            val emaSlow: Double,
            val expHtf: String,
        )
        val assets = listOf(
            GoldenAsset("BINANCE:BTCUSDT", "buy", 50_000.0, 3.0, 50_015.0, 9.0, 0.5, 50_000.0, 49_500.0, 48_000.0, "long"),
            GoldenAsset("OANDA:XAUUSD", "sell", 2_600.0, 2.5, 2_599.35, 1.5, 1.0, 2_600.0, 2_620.0, 2_650.0, "short"),
            GoldenAsset("EUR/USD", "buy", 1.08, 1.0, 1.080108, 0.6, 1.0, 1.08, 1.082, 1.085, "short"),
            GoldenAsset("AAPL", "buy", 220.0, 2.0, 220.044, 12.0, 0.25, 220.0, 218.0, 221.0, "neutral"),
        )
        for (a in assets) {
            val bps = QuantPaperEngine.resolveAssetSlippageBps(a.raw)
            val fill = QuantPaperEngine.applySlippageToFillPrice(a.entry, a.side, bps)
            val scale = QuantPaperEngine.computeVolatilityScaleFactor(
                atrPct = a.atrPct,
                baselineAtrPct = QuantPaperEngine.resolveBaselineAtrPct(a.raw),
            )
            val htf = QuantPaperEngine.computeHtfBiasFromEmas(a.emaPrice, a.emaFast, a.emaSlow)
            assertNear(a.expBps, bps, label = "${a.raw} bps")
            assertNear(a.expFill, fill, label = "${a.raw} fill")
            assertNear(a.expScale, scale, label = "${a.raw} scale")
            assertEquals(a.expHtf, htf, "${a.raw} htf")
        }

        // 2. Dynamic ATR breakeven / trailing / monotonic hold parity
        val btcBe = QuantPaperEngine.computeDynamicStopUpdate("long", 50_015.0, 51_115.0, 48_500.0, 1_000.0)
        val btcTrail = QuantPaperEngine.computeDynamicStopUpdate("long", 50_015.0, 52_515.0, btcBe.nextStopLoss, 1_000.0)
        val btcHold = QuantPaperEngine.computeDynamicStopUpdate("long", 50_015.0, 51_800.0, btcTrail.nextStopLoss, 1_000.0)
        assertEquals(DynamicStopMode.BREAKEVEN, btcBe.mode)
        assertNear(50_055.012, btcBe.nextStopLoss!!, label = "btcBe")
        assertEquals(DynamicStopMode.TRAILING, btcTrail.mode)
        assertNear(51_315.0, btcTrail.nextStopLoss!!, label = "btcTrail")
        assertEquals(DynamicStopMode.UNCHANGED, btcHold.mode)
        assertNear(51_315.0, btcHold.nextStopLoss!!, label = "btcHold")

        val xauBe = QuantPaperEngine.computeDynamicStopUpdate("short", 2_599.35, 2_577.35, 2_640.0, 20.0)
        val xauTrail = QuantPaperEngine.computeDynamicStopUpdate("short", 2_599.35, 2_549.35, xauBe.nextStopLoss, 20.0)
        val xauHold = QuantPaperEngine.computeDynamicStopUpdate("short", 2_599.35, 2_560.0, xauTrail.nextStopLoss, 20.0)
        assertEquals(DynamicStopMode.BREAKEVEN, xauBe.mode)
        assertNear(2_597.27052, xauBe.nextStopLoss!!, label = "xauBe")
        assertEquals(DynamicStopMode.TRAILING, xauTrail.mode)
        assertNear(2_573.35, xauTrail.nextStopLoss!!, label = "xauTrail")
        assertEquals(DynamicStopMode.UNCHANGED, xauHold.mode)
        assertNear(2_573.35, xauHold.nextStopLoss!!, label = "xauHold")

        val eurTrail = QuantPaperEngine.computeDynamicStopUpdate("long", 1.080108, 1.090108, 1.074, 0.005)
        assertEquals(DynamicStopMode.TRAILING, eurTrail.mode)
        assertNear(1.084108, eurTrail.nextStopLoss!!, label = "eurTrail")

        // 3. Portfolio correlation cap & gross exposure guard
        val openBook = listOf(
            PortfolioExposurePosition("BTCUSDT", "long", 25_000.0),
            PortfolioExposurePosition("XAUUSD", "short", 20_000.0),
            PortfolioExposurePosition("EURUSD", "long", 15_000.0),
            PortfolioExposurePosition("AAPL", "long", 25_000.0),
        )
        val ethBlk = QuantPaperEngine.evaluatePortfolioCorrelationGuard(100_000.0, "ETHUSDT", "long", 10_000.0, openBook)
        val msftBlk = QuantPaperEngine.evaluatePortfolioCorrelationGuard(100_000.0, "MSFT", "long", 20_000.0, openBook)
        val xauHedge = QuantPaperEngine.evaluatePortfolioCorrelationGuard(100_000.0, "XAUUSD", "long", 10_000.0, openBook)
        assertFalse(ethBlk.allowed)
        assertEquals("CORRELATED_CLUSTER_CONFLICT", ethBlk.reason)
        assertFalse(msftBlk.allowed)
        assertEquals("PORTFOLIO_GROSS_EXPOSURE_CAP", msftBlk.reason)
        assertTrue(xauHedge.allowed)

        // 4. Circuit breaker consecutive-loss cooldown & daily loss override
        val streak = QuantPaperEngine.countConsecutiveLosses(listOf(-400.0, -350.0, -500.0, 900.0))
        val cbCool = QuantPaperEngine.evaluateCircuitBreaker(98_750.0, 100_000.0, consecutiveLosses = streak, lastLossAtMs = 1_000_000L, nowMs = 1_600_000L)
        val cbClear = QuantPaperEngine.evaluateCircuitBreaker(98_750.0, 100_000.0, consecutiveLosses = streak, lastLossAtMs = 1_000_000L, nowMs = 3_100_000L)
        val cbDaily = QuantPaperEngine.evaluateCircuitBreaker(94_900.0, 100_000.0, consecutiveLosses = 0)
        assertEquals(3, streak)
        assertTrue(cbCool.blocked)
        assertEquals("CONSECUTIVE_LOSS_COOLDOWN", cbCool.reason)
        assertEquals(1_200_000L, cbCool.cooldownRemainingMs)
        assertFalse(cbClear.blocked)
        assertTrue(cbDaily.blocked)
        assertEquals("DAILY_LOSS_LIMIT", cbDaily.reason)
    }

    @Test
    fun endToEndFourAssetPaperReplayHasZeroNanDustAndReconcilesEquity() {
        var portfolio = PaperPortfolioState()
        val entries = listOf(
            Triple("p-btc", "BTCUSDT", Triple("buy", 50_000.0, 10_000.0)),
            Triple("p-xau", "XAUUSD", Triple("sell", 2_600.0, 10_000.0)),
            Triple("p-eur", "EURUSD", Triple("buy", 1.08, 10_000.0)),
            Triple("p-aapl", "AAPL", Triple("buy", 220.0, 10_000.0)),
        )
        for ((id, sym, spec) in entries) {
            val out = QuantPaperEngine.submitPaperOrder(
                portfolio = portfolio,
                killSwitchOn = false,
                displaySymbol = sym,
                action = spec.first,
                price = spec.second,
                notionalUsd = spec.third,
                tpPct = 3.0,
                slPct = 1.5,
                positionId = id,
                openedAtMs = 1_700_000_000_000L,
                enforceCorrelationGuard = true,
                enableLiquiditySlippage = true,
            )
            assertTrue(out.accepted, "Expected $sym accepted, got ${out.rejectCode}: ${out.rejectReason}")
            portfolio = out.state
        }
        assertEquals(4, portfolio.positions.size)

        // Advance prices: trigger TP on BTC/EUR/AAPL & SL on XAUUSD with trailing ATR active
        val mtm = QuantPaperEngine.markToMarket(
            portfolio = portfolio,
            priceBySymbolUpper = mapOf(
                "BTCUSDT" to 52_000.0,
                "XAUUSD" to 2_650.0,
                "EURUSD" to 1.12,
                "AAPL" to 230.0,
            ),
            trailingAtrBySymbolUpper = mapOf(
                "BTCUSDT" to 1_000.0,
                "XAUUSD" to 20.0,
                "EURUSD" to 0.005,
                "AAPL" to 3.0,
            ),
        )
        portfolio = mtm.state
        assertEquals(4, mtm.triggeredCloses.size)
        for ((posId, reason) in mtm.triggeredCloses) {
            val closed = QuantPaperEngine.closePaperPosition(portfolio, posId, reason, closedAtMs = 1_700_000_600_000L)
            assertTrue(closed.closed, "Failed closing $posId")
            portfolio = closed.state
        }

        // Strict zero-NaN, zero-dust, and exact single-fee round-trip reconciliation
        assertTrue(portfolio.positions.isEmpty(), "Expected 0 open dust positions")
        assertTrue(portfolio.equity.isFinite() && portfolio.cash.isFinite() && portfolio.journal.netPnl.isFinite())
        assertNear(100_000.0 + portfolio.journal.netPnl, portfolio.equity, tol = 1e-6, label = "equity reconciliation")
        assertEquals(4, portfolio.journal.closedTrades)
    }
}
