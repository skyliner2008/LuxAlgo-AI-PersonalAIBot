package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderChurnAdmissionReplayTest {

    @Test
    fun stage25OrderChurnAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z (Wed)
        val sat1200 = 1_784_376_000_000L // 2026-07-18T12:00:00Z (Sat closed)
        fun ev(offsetMin: Long, dir: String) = RegimeFlipEvent(tRollBuf + offsetMin * min, dir)
        fun evSat(offsetMin: Long, dir: String) = RegimeFlipEvent(sat1200 + offsetMin * min, dir)
        fun churnEntry(offsetMin: Long, sym: String = "BINANCE:BTCUSDT") =
            OrderChurnEntry(sym, (tRollBuf + offsetMin * min).toDouble())

        val base = PreTradeAdmissionInput(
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
        val block5SatEvents = listOf(evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear"))
        val spreadTaper = SpreadVelocityGuardInput(liveSpreadBps = 6.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val spreadBlock = SpreadVelocityGuardInput(liveSpreadBps = 10.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val perpTaper = CarryCostGuardInput("crypto", "long", 24.0, 80.0, fundingRateBpsPer8h = 5.0)
        val depthCap = DepthImpactGuardInput("TIER_3", 20_000.0, 100_000.0, autoCapToMaxDepth = true)
        val vtScaleHalf = VolTargetScalerInput(realizedAnnualVolPct = 30.0, targetAnnualVolPct = 15.0)
        val pvbTaper = PortfolioVolBudgetInput(
            equity = 100_000.0,
            existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 20_000.0, 50.0)),
            candidate = PortfolioVolPosition("ETHUSDT", "long", 20_000.0, 50.0),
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
            symbol = "",
            nowMs = 0.0,
            recentEntries = listOf(churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)),
        )
        val ocBlocked = OrderChurnInput(
            symbol = "",
            nowMs = 0.0,
            recentEntries = listOf(churnEntry(-50), churnEntry(-45), churnEntry(-35), churnEntry(-25), churnEntry(-15), churnEntry(-5)),
        )
        val ocInvalid = OrderChurnInput(
            symbol = "",
            nowMs = 0.0,
            recentEntries = listOf(OrderChurnEntry("BINANCE:BTCUSDT", Double.NaN)),
        )
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult24 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5
        val expectedMult25 = expectedMult24 * 0.5

        val combo25 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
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
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo25.allowed)
        assertEquals(25, combo25.evaluatedStages.size)
        assertEquals("CHURN_TAPER_HALF", combo25.orderChurnBand)
        assertTrue(abs(combo25.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo25.effectiveRiskMultiplier - expectedMult25) <= 1e-6)
        assertTrue(abs(combo25.effectiveRiskPerTradePct - 2.0 * expectedMult25) <= 1e-6)

        val combo24NoOc = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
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
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo24NoOc.allowed)
        assertEquals(24, combo24NoOc.evaluatedStages.size)
        assertNull(combo24NoOc.orderChurnBand)
        assertTrue(abs(combo24NoOc.effectiveRiskMultiplier - expectedMult24) <= 1e-6)

        val ocOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(orderChurn = ocTaper))
        assertTrue(ocOnly.allowed)
        assertEquals(10, ocOnly.evaluatedStages.size)
        assertEquals("CHURN_TAPER_HALF", ocOnly.orderChurnBand)
        assertTrue(abs(ocOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val ocBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(orderChurn = ocBlocked))
        assertFalse(ocBlk.allowed)
        assertEquals("ORDER_CHURN", ocBlk.rejectedStage)
        assertEquals("CHURN_RATE_BLOCKED", ocBlk.reason)
        assertEquals("CHURN_RATE_BLOCKED", ocBlk.orderChurnBand)
        assertEquals(listOf("SESSION_BLACKOUT", "ORDER_CHURN"), ocBlk.evaluatedStages)
        assertEquals(0.0, ocBlk.finalOrderNotionalUsd)

        val ocInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(orderChurn = ocInvalid))
        assertFalse(ocInvBlk.allowed)
        assertEquals("ORDER_CHURN", ocInvBlk.rejectedStage)
        assertEquals("INVALID_CHURN_PARAMS", ocInvBlk.reason)
        assertEquals("INVALID_CHURN_INPUT", ocInvBlk.orderChurnBand)
        assertEquals(listOf("SESSION_BLACKOUT", "ORDER_CHURN"), ocInvBlk.evaluatedStages)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(orderChurn = ocInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.orderChurnBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = sat1200 - 3_600_000L,
                nowMs = sat1200,
                quoteTimestampMs = sat1200 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", sat1200)),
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
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.orderChurnBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(16, reduceEx.evaluatedStages.size)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.orderChurnBand)
    }
}
