package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PortfolioVolBudgetAdmissionReplayTest {

    @Test
    fun stage17PortfolioVolBudgetAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z
        val tRollTail = 1_784_153_400_000L // 2026-07-15T22:10:00Z
        fun ev(offsetMin: Long, dir: String) = RegimeFlipEvent(tRollBuf + offsetMin * min, dir)
        fun evTail(offsetMin: Long, dir: String) = RegimeFlipEvent(tRollTail + offsetMin * min, dir)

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
        val block5TailEvents = listOf(evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear"))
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
        val pvbSat = PortfolioVolBudgetInput(
            equity = 100_000.0,
            existingPositions = listOf(PortfolioVolPosition("BTCUSDT", "long", 40_000.0, 50.0)),
            candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, 50.0),
        )
        val pvbInvalid = PortfolioVolBudgetInput(
            equity = 100_000.0,
            existingPositions = emptyList(),
            candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, -5.0),
        )
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult17 = 0.01171875 * expectedSStar

        val combo17 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                spreadVelocity = spreadTaper,
                regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
                volTarget = vtScaleHalf,
                portfolioVolBudget = pvbTaper,
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo17.allowed)
        assertEquals(17, combo17.evaluatedStages.size)
        assertEquals("VOL_BUDGET_TAPERED", combo17.portfolioVolBudgetBand)
        assertEquals("VOL_SCALED_DOWN", combo17.volTargetBand)
        assertEquals("DEPTH_CAPPED", combo17.depthImpactBand)
        assertTrue(abs(combo17.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo17.effectiveRiskMultiplier - expectedMult17) <= 1e-6)
        assertTrue(abs(combo17.effectiveRiskPerTradePct - 2.0 * expectedMult17) <= 1e-6)

        val combo16 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                spreadVelocity = spreadTaper,
                regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
                volTarget = vtScaleHalf,
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo16.allowed)
        assertEquals(16, combo16.evaluatedStages.size)
        assertNull(combo16.portfolioVolBudgetBand)
        assertTrue(abs(combo16.finalOrderNotionalUsd - 15_000.0) <= 1e-6)

        val pvbOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(portfolioVolBudget = pvbTaper))
        assertTrue(pvbOnly.allowed)
        assertEquals(10, pvbOnly.evaluatedStages.size)
        assertEquals("VOL_BUDGET_TAPERED", pvbOnly.portfolioVolBudgetBand)
        assertTrue(abs(pvbOnly.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)

        val pvbSatBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(portfolioVolBudget = pvbSat))
        assertFalse(pvbSatBlk.allowed)
        assertEquals("PORTFOLIO_VOL_BUDGET", pvbSatBlk.rejectedStage)
        assertEquals("PORTFOLIO_VOL_BUDGET_EXCEEDED", pvbSatBlk.reason)
        assertEquals("VOL_BUDGET_BLOCKED", pvbSatBlk.portfolioVolBudgetBand)
        assertEquals(listOf("SESSION_BLACKOUT", "PORTFOLIO_VOL_BUDGET"), pvbSatBlk.evaluatedStages)
        assertEquals(0.0, pvbSatBlk.finalOrderNotionalUsd)

        val pvbInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(portfolioVolBudget = pvbInvalid))
        assertFalse(pvbInvBlk.allowed)
        assertEquals("PORTFOLIO_VOL_BUDGET", pvbInvBlk.rejectedStage)
        assertEquals("INVALID_PORTFOLIO_VOL_INPUT", pvbInvBlk.reason)
        assertEquals("INVALID_VOL_BUDGET_INPUT", pvbInvBlk.portfolioVolBudgetBand)
        assertEquals(listOf("SESSION_BLACKOUT", "PORTFOLIO_VOL_BUDGET"), pvbInvBlk.evaluatedStages)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(portfolioVolBudget = pvbInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.portfolioVolBudgetBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, stopEx.finalOrderNotionalUsd)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = tRollTail - 3_600_000L,
                nowMs = tRollTail,
                quoteTimestampMs = tRollTail - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", tRollTail)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollTail),
                spreadVelocity = spreadBlock,
                regimeFlip = RegimeFlipGuardInput(block5TailEvents, tRollTail),
                volTarget = VolTargetScalerInput(realizedAnnualVolPct = -5.0),
                portfolioVolBudget = pvbInvalid,
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.portfolioVolBudgetBand)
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
                "DAILY_ACTIVITY_LOCK",
            ),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.portfolioVolBudgetBand)
    }
}
