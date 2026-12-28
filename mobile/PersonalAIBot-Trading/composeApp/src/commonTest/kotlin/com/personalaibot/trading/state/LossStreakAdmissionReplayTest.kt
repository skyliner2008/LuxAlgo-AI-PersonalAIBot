package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LossStreakAdmissionReplayTest {

    @Test
    fun stage19LossStreakAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val hr = 60L * min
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
        val akCombo = AdaptiveKellyInput(winRate = 0.55, payoffRatio = 1.8, closedTrades = 20, drawdownPct = 5.0)
        val akInvalid = AdaptiveKellyInput(winRate = 1.2, payoffRatio = 2.0, closedTrades = 15, drawdownPct = 0.0)
        val lsTaper3 = LossStreakInput(closedTradePnls = listOf(50.0, -10.0, 0.0, -20.0, -5.0), nowMs = tRollBuf)
        val lsCool5 = LossStreakInput(closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0), nowMs = tRollBuf, lastLossTimestampMs = tRollBuf - hr)
        val lsInvalid = LossStreakInput(closedTradePnls = listOf(10.0, Double.NaN), nowMs = tRollBuf)
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult18 = 0.01171875 * expectedSStar * 0.5625
        val expectedMult19 = expectedMult18 * 0.5

        val combo19 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                spreadVelocity = spreadTaper,
                regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
                volTarget = vtScaleHalf,
                portfolioVolBudget = pvbTaper,
                adaptiveKelly = akCombo,
                lossStreak = lsTaper3,
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo19.allowed)
        assertEquals(19, combo19.evaluatedStages.size)
        assertEquals("STREAK_TAPER_HALF", combo19.lossStreakBand)
        assertEquals("KELLY_DECAY_SCALED", combo19.adaptiveKellyBand)
        assertTrue(abs(combo19.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo19.effectiveRiskMultiplier - expectedMult19) <= 1e-6)
        assertTrue(abs(combo19.effectiveRiskPerTradePct - 2.0 * expectedMult19) <= 1e-6)

        val combo18NoLs = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                spreadVelocity = spreadTaper,
                regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
                volTarget = vtScaleHalf,
                portfolioVolBudget = pvbTaper,
                adaptiveKelly = akCombo,
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo18NoLs.allowed)
        assertEquals(18, combo18NoLs.evaluatedStages.size)
        assertNull(combo18NoLs.lossStreakBand)
        assertTrue(abs(combo18NoLs.effectiveRiskMultiplier - expectedMult18) <= 1e-6)

        val lsOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(lossStreak = lsTaper3))
        assertTrue(lsOnly.allowed)
        assertEquals(10, lsOnly.evaluatedStages.size)
        assertEquals("STREAK_TAPER_HALF", lsOnly.lossStreakBand)
        assertTrue(abs(lsOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val lsCoolBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(lossStreak = lsCool5))
        assertFalse(lsCoolBlk.allowed)
        assertEquals("LOSS_STREAK", lsCoolBlk.rejectedStage)
        assertEquals("LOSS_STREAK_COOLDOWN_ACTIVE", lsCoolBlk.reason)
        assertEquals("COOLDOWN_BLOCKED", lsCoolBlk.lossStreakBand)
        assertEquals(listOf("SESSION_BLACKOUT", "LOSS_STREAK"), lsCoolBlk.evaluatedStages)
        assertEquals(0.0, lsCoolBlk.finalOrderNotionalUsd)

        val lsInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(lossStreak = lsInvalid))
        assertFalse(lsInvBlk.allowed)
        assertEquals("LOSS_STREAK", lsInvBlk.rejectedStage)
        assertEquals("INVALID_LOSS_STREAK_PARAMS", lsInvBlk.reason)
        assertEquals("INVALID_LOSS_STREAK_INPUT", lsInvBlk.lossStreakBand)
        assertEquals(listOf("SESSION_BLACKOUT", "LOSS_STREAK"), lsInvBlk.evaluatedStages)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(lossStreak = lsInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.lossStreakBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)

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
                portfolioVolBudget = PortfolioVolBudgetInput(
                    equity = 100_000.0,
                    existingPositions = emptyList(),
                    candidate = PortfolioVolPosition("ETHUSDT", "long", 10_000.0, -5.0),
                ),
                adaptiveKelly = akInvalid,
                lossStreak = lsInvalid,
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.lossStreakBand)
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
                "DAILY_ACTIVITY_LOCK",
            ),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.lossStreakBand)
    }
}
