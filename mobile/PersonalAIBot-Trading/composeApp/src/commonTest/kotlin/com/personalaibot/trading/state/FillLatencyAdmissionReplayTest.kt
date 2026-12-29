package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FillLatencyAdmissionReplayTest {

    @Test
    fun fillLatencyGuard39StageAdmissionPipelineMatchesWebParity() {
        val min = 60_000L
        val hr = 3_600_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z (Wed, liquid clear 1312)
        val sat1200 = 1_784_376_000_000L // 2026-07-18T12:00:00Z (Sat closed)

        fun ev(offsetMin: Long, dir: String) = RegimeFlipEvent(timestampMs = tRollBuf + offsetMin * min, direction = dir)
        fun evSat(offsetMin: Long, dir: String) = RegimeFlipEvent(timestampMs = sat1200 + offsetMin * min, direction = dir)
        fun churnEntry(offsetMin: Long, symbol: String = "BINANCE:BTCUSDT") =
            OrderChurnEntry(symbol = symbol, timestampMs = (tRollBuf + offsetMin * min).toDouble())

        val baseInput = PreTradeAdmissionInput(
            symbol = "BINANCE:BTCUSDT",
            side = "long",
            timeframe = "15m",
            entryPrice = 50_000.0,
            stopLossPrice = 49_500.0,
            takeProfitPrice = 52_000.0,
            proposedNotionalUsd = 20_000.0,
            equity = 100_000.0,
            dailyStartEquity = 98_000.0,
            intradayHighWaterMark = 100_000.0,
            baseRiskPerTradePct = 2.0,
            sessionStartMs = tRollBuf - 3_600_000L,
            nowMs = tRollBuf,
            quoteTimestampMs = tRollBuf - 1_000L,
            profitTargetPct = null,
        )

        val flClear = FillLatencyGuard.Input(fillLatencyMs = 250.0, realizedSlippageBps = 5.0)
        val flTaper = FillLatencyGuard.Input(fillLatencyMs = 900.0, realizedSlippageBps = 5.0)
        val flBlocked = FillLatencyGuard.Input(fillLatencyMs = 2_500.0, realizedSlippageBps = 5.0)
        val flInvalid = FillLatencyGuard.Input(fillLatencyMs = -5.0)

        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult38 = 0.01171875 * expectedSStar * 0.5625 * 0.5.pow(13)

        val full38 = baseInput.copy(
            macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30 * min)),
            rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
            spreadVelocity = SpreadVelocityGuardInput(liveSpreadBps = 6.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0)),
            regimeFlip = RegimeFlipGuardInput(listOf(ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")), tRollBuf),
            volTarget = VolTargetScalerInput(realizedAnnualVolPct = 30.0, targetAnnualVolPct = 15.0),
            portfolioVolBudget = PortfolioVolBudgetInput(
                equity = 100_000.0,
                existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
                candidate = PortfolioVolPosition("ETHUSDT", "long", 20_000.0, 50.0),
            ),
            adaptiveKelly = AdaptiveKellyInput(winRate = 0.55, payoffRatio = 1.8, closedTrades = 20, drawdownPct = 5.0),
            lossStreak = LossStreakInput(closedTradePnls = listOf(50.0, -10.0, 0.0, -20.0, -5.0), nowMs = tRollBuf),
            weekendGap = WeekendGapInput(nowMs = 0L),
            slippageBudget = SlippageBudgetInput(15.0, 15.0, 100.0, roundTripFeeBps = 4.0),
            marginBuffer = MarginBufferInput(65_000.0, 100_000.0, 50_000.0, 48_000.0, 49_500.0),
            signalFreshness = SignalFreshnessInput((tRollBuf - 180_000L).toDouble(), 0.0),
            profitLock = ProfitLockInput(0.0, 0.0, 100_500.0),
            orderChurn = OrderChurnInput("", 0.0, listOf(churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10))),
            positionHold = PositionHoldInput("", "", 0.0, listOf(OpenPositionHoldRecord("BINANCE:BTCUSDT", "long", (tRollBuf - 60 * hr).toDouble()))),
            atrShock = AtrShockInput(currentAtr = 275.0, baselineAtrs = listOf(120.0, 90.0, 140.0, 100.0)),
            directionalBeta = DirectionalBetaInput(0.0, listOf(DirectionalBetaPosition(100_000.0, "long", 1.0)), 25_000.0, "long", 2.0),
            volumeParticipation = VolumeParticipationInput(0.0, 600_000.0),
            sectorCluster = SectorClusterInput(0.0, "CRYPTO_MAJOR", listOf(SectorClusterPosition("CRYPTO_MAJOR", 30_000.0)), 0.0),
            tailCvar = TailCvarInput(returnsPct = listOf(1.0, -4.0, 0.5, 1.2, -1.0)),
            drawdownVelocity = DrawdownVelocityGuard.Input(peakEquity = 100_000.0, currentEquity = 96_000.0, elapsedHours = 2.0),
            sessionLiquidity = SessionLiquidityGuard.Input(assetClass = "fx", nowMs = 0.0),
            basisDeviation = BasisDeviationGuard.Input(lastPrice = 50_100.0, markPrice = 50_000.0),
            fundingCarry = FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = 5.0),
            orderBookImbalance = OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 50_000.0, askDepthUsd = 50_000.0),
            gapShock = GapShockGuard.Input(openPrice = 101.0, prevClose = 100.0, atr = 1.0),
            quoteStaleness = QuoteStalenessGuard.Input(nowMs = 0.0, quoteMs = (tRollBuf - 1_000L).toDouble()),
            carryCost = CarryCostGuardInput(assetClass = "crypto", side = "long", expectedHoldHours = 24.0, expectedTpBps = 80.0, fundingRateBpsPer8h = 5.0),
            depthImpact = DepthImpactGuardInput(tier = "TIER_3", orderNotionalUsd = 20_000.0, topOfBookDepthUsd = 100_000.0, autoCapToMaxDepth = true),
        )

        val combo39 = QuantPreTradeAdmission.evaluatePreTradeAdmission(full38.copy(fillLatency = flClear))
        assertTrue(combo39.allowed)
        assertEquals(39, combo39.evaluatedStages.size)
        assertEquals("FILL_LATENCY_CLEAR", combo39.fillLatencyBand)
        assertTrue(abs(combo39.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo39.effectiveRiskMultiplier - expectedMult38) <= 1e-6)

        val combo38NoFl = QuantPreTradeAdmission.evaluatePreTradeAdmission(full38)
        assertTrue(combo38NoFl.allowed)
        assertEquals(38, combo38NoFl.evaluatedStages.size)
        assertNull(combo38NoFl.fillLatencyBand)

        val flOnlyTaper = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(fillLatency = flTaper))
        assertTrue(flOnlyTaper.allowed)
        assertEquals(10, flOnlyTaper.evaluatedStages.size)
        assertEquals("FILL_LATENCY_TAPER_HALF", flOnlyTaper.fillLatencyBand)
        assertTrue(abs(flOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val flBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(fillLatency = flBlocked))
        assertFalse(flBlk.allowed)
        assertEquals("FILL_LATENCY", flBlk.rejectedStage)
        assertEquals("FILL_LATENCY_BLOCKED", flBlk.reason)
        assertEquals("FILL_LATENCY_BLOCKED", flBlk.fillLatencyBand)
        assertEquals(2, flBlk.evaluatedStages.size)
        assertEquals(0.0, flBlk.finalOrderNotionalUsd)

        val flInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(fillLatency = flInvalid))
        assertFalse(flInvBlk.allowed)
        assertEquals("FILL_LATENCY", flInvBlk.rejectedStage)
        assertEquals("INVALID_FILL_LATENCY_PARAMS", flInvBlk.reason)
        assertEquals(2, flInvBlk.evaluatedStages.size)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(fillLatency = flInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.fillLatencyBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            baseInput.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = sat1200 - 3_600_000L,
                nowMs = sat1200,
                quoteTimestampMs = sat1200 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", sat1200)),
                rolloverAuction = RolloverAuctionGuardInput("fx", sat1200),
                spreadVelocity = SpreadVelocityGuardInput(liveSpreadBps = 10.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0)),
                regimeFlip = RegimeFlipGuardInput(
                    listOf(evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")),
                    sat1200,
                ),
                volTarget = VolTargetScalerInput(realizedAnnualVolPct = -5.0),
                portfolioVolBudget = PortfolioVolBudgetInput(
                    equity = 100_000.0, existingPositions = emptyList(), candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, -5.0),
                ),
                adaptiveKelly = AdaptiveKellyInput(winRate = 1.2, payoffRatio = 2.0, closedTrades = 15, drawdownPct = 0.0),
                lossStreak = LossStreakInput(closedTradePnls = listOf(10.0, Double.NaN), nowMs = sat1200),
                weekendGap = WeekendGapInput(nowMs = 0L),
                slippageBudget = SlippageBudgetInput(Double.NaN, 5.0, 100.0),
                marginBuffer = MarginBufferInput(Double.NaN, 100_000.0, 50_000.0, 48_000.0, 49_500.0),
                signalFreshness = SignalFreshnessInput(Double.NaN, 0.0),
                profitLock = ProfitLockInput(0.0, 0.0, Double.NaN),
                orderChurn = OrderChurnInput("", 0.0, listOf(OrderChurnEntry("BINANCE:BTCUSDT", Double.NaN))),
                positionHold = PositionHoldInput("", "", 0.0, listOf(OpenPositionHoldRecord("BINANCE:BTCUSDT", "long", Double.NaN))),
                atrShock = AtrShockInput(currentAtr = Double.NaN, baselineAtrs = listOf(100.0, 100.0, 100.0)),
                directionalBeta = DirectionalBetaInput(0.0, listOf(DirectionalBetaPosition(10_000.0, "long", Double.NaN)), 10_000.0, "long", 1.0),
                volumeParticipation = VolumeParticipationInput(0.0, 0.0),
                sectorCluster = SectorClusterInput(0.0, "   ", emptyList(), 0.0),
                tailCvar = TailCvarInput(returnsPct = listOf(Double.NaN)),
                drawdownVelocity = DrawdownVelocityGuard.Input(peakEquity = 0.0, currentEquity = 90_000.0, elapsedHours = 1.0),
                sessionLiquidity = SessionLiquidityGuard.Input(assetClass = "   ", nowMs = 0.0),
                basisDeviation = BasisDeviationGuard.Input(lastPrice = Double.NaN, markPrice = 50_000.0),
                fundingCarry = FundingCarryGuard.Input(side = "long", signedRateBpsPer8h = Double.NaN),
                orderBookImbalance = OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 0.0, askDepthUsd = 0.0),
                gapShock = GapShockGuard.Input(openPrice = 0.0, prevClose = 100.0, atr = 1.0),
                quoteStaleness = QuoteStalenessGuard.Input(nowMs = 0.0, quoteMs = (sat1200 + 5_000L).toDouble()),
                fillLatency = flInvalid,
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.fillLatencyBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(30, reduceEx.evaluatedStages.size)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.fillLatencyBand)
    }
}
