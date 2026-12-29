package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AtrShockAdmissionReplayTest {

    @Test
    fun atrShockGuard27StageAdmissionPipelineMatchesWebParity() {
        val min = 60_000L
        val hr = 3_600_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z (Wed)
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

        val taper3Events = listOf(ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear"))
        val block5SatEvents = listOf(
            evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"),
            evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear"),
        )
        val spreadTaper = SpreadVelocityGuardInput(liveSpreadBps = 6.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val spreadBlock = SpreadVelocityGuardInput(liveSpreadBps = 10.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val perpTaper = CarryCostGuardInput(assetClass = "crypto", side = "long", expectedHoldHours = 24.0, expectedTpBps = 80.0, fundingRateBpsPer8h = 5.0)
        val depthCap = DepthImpactGuardInput(tier = "TIER_3", orderNotionalUsd = 20_000.0, topOfBookDepthUsd = 100_000.0, autoCapToMaxDepth = true)
        val vtScaleHalf = VolTargetScalerInput(realizedAnnualVolPct = 30.0, targetAnnualVolPct = 15.0)
        val pvbTaper = PortfolioVolBudgetInput(
            equity = 100_000.0,
            existingPositions = listOf(PortfolioVolPosition(symbol = "BTCUSDT", side = "long", notionalUsd = 20_000.0, annualVolPct = 50.0)),
            candidate = PortfolioVolPosition(symbol = "ETHUSDT", side = "long", notionalUsd = 20_000.0, annualVolPct = 50.0),
        )
        val akCombo = AdaptiveKellyInput(winRate = 0.55, payoffRatio = 1.8, closedTrades = 20, drawdownPct = 5.0)
        val akInvalid = AdaptiveKellyInput(winRate = 1.2, payoffRatio = 2.0, closedTrades = 15, drawdownPct = 0.0)
        val lsTaper3 = LossStreakInput(closedTradePnls = listOf(50.0, -10.0, 0.0, -20.0, -5.0), nowMs = tRollBuf)
        val lsInvalid = LossStreakInput(closedTradePnls = listOf(10.0, Double.NaN), nowMs = tRollBuf)
        val wgOpt = WeekendGapInput(nowMs = 0L)
        val sbTaper = SlippageBudgetInput(15.0, 15.0, 100.0, roundTripFeeBps = 4.0)
        val sbInvalid = SlippageBudgetInput(Double.NaN, 5.0, 100.0)
        val mbTaper = MarginBufferInput(65_000.0, 100_000.0, 50_000.0, 48_000.0, 49_500.0)
        val mbInvalid = MarginBufferInput(Double.NaN, 100_000.0, 50_000.0, 48_000.0, 49_500.0)
        val sfTaper = SignalFreshnessInput((tRollBuf - 180_000L).toDouble(), 0.0)
        val sfInvalid = SignalFreshnessInput(Double.NaN, 0.0)
        val plTaper = ProfitLockInput(0.0, 0.0, 100_500.0)
        val plInvalid = ProfitLockInput(0.0, 0.0, Double.NaN)
        val ocTaper = OrderChurnInput(
            symbol = "BINANCE:BTCUSDT",
            nowMs = tRollBuf.toDouble(),
            recentEntries = listOf(churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)),
        )
        val ocInvalid = OrderChurnInput(
            symbol = "BINANCE:BTCUSDT",
            nowMs = tRollBuf.toDouble(),
            recentEntries = listOf(OrderChurnEntry(symbol = "BINANCE:BTCUSDT", timestampMs = Double.NaN)),
        )
        val phTaper = PositionHoldInput(
            symbol = "BINANCE:BTCUSDT",
            side = "long",
            nowMs = tRollBuf.toDouble(),
            openPositions = listOf(OpenPositionHoldRecord(symbol = "BINANCE:BTCUSDT", side = "long", openedAtMs = (tRollBuf - 60 * hr).toDouble())),
        )
        val phInvalid = PositionHoldInput(
            symbol = "BINANCE:BTCUSDT",
            side = "long",
            nowMs = tRollBuf.toDouble(),
            openPositions = listOf(OpenPositionHoldRecord(symbol = "BINANCE:BTCUSDT", side = "long", openedAtMs = Double.NaN)),
        )
        val atrTaper = AtrShockInput(currentAtr = 275.0, baselineAtrs = listOf(120.0, 90.0, 140.0, 100.0))
        val atrBlock = AtrShockInput(currentAtr = 360.0, baselineAtrs = listOf(100.0, 100.0, 100.0))
        val atrInvalid = AtrShockInput(currentAtr = Double.NaN, baselineAtrs = listOf(100.0, 100.0, 100.0))

        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult26 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5
        val expectedMult27 = expectedMult26 * 0.5

        val full26 = baseInput.copy(
            macroEvents = listOf(MacroEventWindowInput(kind = "CPI", timestampMs = tRollBuf + 30 * min)),
            rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
            spreadVelocity = spreadTaper,
            regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
            volTarget = vtScaleHalf,
            portfolioVolBudget = pvbTaper,
            adaptiveKelly = akCombo,
            lossStreak = lsTaper3,
            weekendGap = wgOpt,
            slippageBudget = sbTaper,
            marginBuffer = mbTaper,
            signalFreshness = sfTaper,
            profitLock = plTaper,
            orderChurn = ocTaper,
            positionHold = phTaper,
            carryCost = perpTaper,
            depthImpact = depthCap,
        )

        val combo27 = QuantPreTradeAdmission.evaluatePreTradeAdmission(full26.copy(atrShock = atrTaper))
        assertTrue(combo27.allowed)
        assertEquals(27, combo27.evaluatedStages.size)
        assertEquals("ATR_EXPANSION_TAPER_HALF", combo27.atrShockBand)
        assertTrue(abs(combo27.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo27.effectiveRiskMultiplier - expectedMult27) <= 1e-6)
        assertTrue(abs(combo27.effectiveRiskPerTradePct - 2.0 * expectedMult27) <= 1e-6)

        val combo26NoAtr = QuantPreTradeAdmission.evaluatePreTradeAdmission(full26)
        assertTrue(combo26NoAtr.allowed)
        assertEquals(26, combo26NoAtr.evaluatedStages.size)
        assertNull(combo26NoAtr.atrShockBand)
        assertTrue(abs(combo26NoAtr.effectiveRiskMultiplier - expectedMult26) <= 1e-6)

        val atrOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(atrShock = atrTaper))
        assertTrue(atrOnly.allowed)
        assertEquals(10, atrOnly.evaluatedStages.size)
        assertEquals("ATR_EXPANSION_TAPER_HALF", atrOnly.atrShockBand)
        assertTrue(abs(atrOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val atrBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(atrShock = atrBlock))
        assertFalse(atrBlk.allowed)
        assertEquals("ATR_SHOCK", atrBlk.rejectedStage)
        assertEquals("ATR_SHOCK_BLOCKED", atrBlk.reason)
        assertEquals("ATR_SHOCK_BLOCKED", atrBlk.atrShockBand)
        assertEquals(2, atrBlk.evaluatedStages.size)
        assertEquals(0.0, atrBlk.finalOrderNotionalUsd)

        val atrInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(atrShock = atrInvalid))
        assertFalse(atrInvBlk.allowed)
        assertEquals("ATR_SHOCK", atrInvBlk.rejectedStage)
        assertEquals("INVALID_ATR_PARAMS", atrInvBlk.reason)
        assertEquals("INVALID_ATR_INPUT", atrInvBlk.atrShockBand)
        assertEquals(2, atrInvBlk.evaluatedStages.size)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(atrShock = atrInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.atrShockBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            baseInput.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = sat1200 - 3_600_000L,
                nowMs = sat1200,
                quoteTimestampMs = sat1200 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput(kind = "FOMC", timestampMs = sat1200)),
                rolloverAuction = RolloverAuctionGuardInput("fx", sat1200),
                spreadVelocity = spreadBlock,
                regimeFlip = RegimeFlipGuardInput(block5SatEvents, sat1200),
                volTarget = VolTargetScalerInput(realizedAnnualVolPct = -5.0),
                portfolioVolBudget = PortfolioVolBudgetInput(
                    equity = 100_000.0,
                    existingPositions = emptyList(),
                    candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, -5.0),
                ),
                adaptiveKelly = akInvalid,
                lossStreak = lsInvalid,
                weekendGap = wgOpt,
                slippageBudget = sbInvalid,
                marginBuffer = mbInvalid,
                signalFreshness = sfInvalid,
                profitLock = plInvalid,
                orderChurn = ocInvalid,
                positionHold = phInvalid,
                atrShock = atrInvalid,
                carryCost = CarryCostGuardInput(assetClass = "fx", side = "long", expectedHoldHours = 24.0, expectedTpBps = 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput(tier = "TIER_3", orderNotionalUsd = 20_000.0, topOfBookDepthUsd = 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed)
        assertTrue(reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.atrShockBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(18, reduceEx.evaluatedStages.size)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.atrShockBand)
    }
}
