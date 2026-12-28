package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SlippageBudgetAdmissionReplayTest {

    @Test
    fun stage21SlippageBudgetAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z (Wed)
        val sat1200 = 1_784_376_000_000L // 2026-07-18T12:00:00Z (Sat closed)
        fun ev(offsetMin: Long, dir: String) = RegimeFlipEvent(tRollBuf + offsetMin * min, dir)
        fun evSat(offsetMin: Long, dir: String) = RegimeFlipEvent(sat1200 + offsetMin * min, dir)

        val base = PreTradeAdmissionInput(
            symbol = "BINANCE:BTCUSDT",
            side = "long",
            timeframe = "15m",
            entryPrice = 50_000.0,
            stopLossPrice = 49_500.0,
            takeProfitPrice = 52_000.0,
            proposedNotionalUsd = 20_000.0,
            equity = 100_000.0,
            dailyStartEquity = 100_000.0,
            intradayHighWaterMark = 100_000.0,
            baseRiskPerTradePct = 2.0,
            sessionStartMs = tRollBuf - 3_600_000L,
            nowMs = tRollBuf,
            quoteTimestampMs = tRollBuf - 1_000L,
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
        val sbBlkOver = SlippageBudgetInput(21.0, 25.0, 100.0, roundTripFeeBps = 4.0)
        val sbBlkNeg = SlippageBudgetInput(10.0, 10.0, 100.0, roundTripFeeBps = 85.0)
        val sbInvalid = SlippageBudgetInput(Double.NaN, 5.0, 100.0)
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult20 = 0.01171875 * expectedSStar * 0.5625 * 0.5
        val expectedMult21 = expectedMult20 * 0.5

        val combo21 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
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
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo21.allowed)
        assertEquals(21, combo21.evaluatedStages.size)
        assertEquals("SLIPPAGE_TAPER_HALF", combo21.slippageBudgetBand)
        assertEquals("CRYPTO_24_7_CLEAR", combo21.weekendGapBand)
        assertTrue(abs(combo21.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo21.effectiveRiskMultiplier - expectedMult21) <= 1e-6)
        assertTrue(abs(combo21.effectiveRiskPerTradePct - 2.0 * expectedMult21) <= 1e-6)

        val combo20NoSb = QuantPreTradeAdmission.evaluatePreTradeAdmission(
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
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo20NoSb.allowed)
        assertEquals(20, combo20NoSb.evaluatedStages.size)
        assertNull(combo20NoSb.slippageBudgetBand)
        assertTrue(abs(combo20NoSb.effectiveRiskMultiplier - expectedMult20) <= 1e-6)

        val sbOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(slippageBudget = sbTaper))
        assertTrue(sbOnly.allowed)
        assertEquals(10, sbOnly.evaluatedStages.size)
        assertEquals("SLIPPAGE_TAPER_HALF", sbOnly.slippageBudgetBand)
        assertTrue(abs(sbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val sbOverBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(slippageBudget = sbBlkOver))
        assertFalse(sbOverBlk.allowed)
        assertEquals("SLIPPAGE_BUDGET", sbOverBlk.rejectedStage)
        assertEquals("SLIPPAGE_BUDGET_EXCEEDED", sbOverBlk.reason)
        assertEquals("SLIPPAGE_BUDGET_BLOCKED", sbOverBlk.slippageBudgetBand)
        assertEquals(listOf("SESSION_BLACKOUT", "SLIPPAGE_BUDGET"), sbOverBlk.evaluatedStages)
        assertEquals(0.0, sbOverBlk.finalOrderNotionalUsd)

        val sbNegBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(slippageBudget = sbBlkNeg))
        assertFalse(sbNegBlk.allowed)
        assertEquals("SLIPPAGE_BUDGET", sbNegBlk.rejectedStage)
        assertEquals("NEGATIVE_NET_EDGE_BLOCK", sbNegBlk.reason)
        assertEquals(listOf("SESSION_BLACKOUT", "SLIPPAGE_BUDGET"), sbNegBlk.evaluatedStages)

        val sbInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(slippageBudget = sbInvalid))
        assertFalse(sbInvBlk.allowed)
        assertEquals("SLIPPAGE_BUDGET", sbInvBlk.rejectedStage)
        assertEquals("INVALID_SLIPPAGE_PARAMS", sbInvBlk.reason)
        assertEquals("INVALID_SLIPPAGE_INPUT", sbInvBlk.slippageBudgetBand)
        assertEquals(listOf("SESSION_BLACKOUT", "SLIPPAGE_BUDGET"), sbInvBlk.evaluatedStages)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(slippageBudget = sbInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.slippageBudgetBand)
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
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.slippageBudgetBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(
            listOf(
                "SESSION_BLACKOUT",
                "MACRO_EVENT_BLACKOUT",
                "ROLLOVER_AUCTION",
                "SPREAD_VELOCITY",
                "REGIME_FLIP",
                "VOL_TARGET",
                "PORTFOLIO_VOL_BUDGET",
                "ADAPTIVE_KELLY",
                "LOSS_STREAK",
                "WEEKEND_GAP",
                "SLIPPAGE_BUDGET",
                "DAILY_ACTIVITY_LOCK",
            ),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.slippageBudgetBand)
    }
}
