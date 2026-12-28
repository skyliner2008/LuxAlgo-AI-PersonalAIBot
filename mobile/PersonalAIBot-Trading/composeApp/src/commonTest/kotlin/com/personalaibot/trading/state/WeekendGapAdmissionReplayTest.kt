package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WeekendGapAdmissionReplayTest {

    @Test
    fun stage20WeekendGapAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z (Wed)
        val fri2000 = 1_784_318_400_000L // 2026-07-17T20:00:00Z (Fri pre-close taper)
        val fri2030 = 1_784_320_200_000L // 2026-07-17T20:30:00Z (Fri closed; <20:45 SessionBlackout)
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
        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult19 = 0.01171875 * expectedSStar * 0.5625 * 0.5

        val combo20 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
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
        assertTrue(combo20.allowed)
        assertEquals(20, combo20.evaluatedStages.size)
        assertEquals("CRYPTO_24_7_CLEAR", combo20.weekendGapBand)
        assertEquals("STREAK_TAPER_HALF", combo20.lossStreakBand)
        assertTrue(abs(combo20.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo20.effectiveRiskMultiplier - expectedMult19) <= 1e-6)
        assertTrue(abs(combo20.effectiveRiskPerTradePct - 2.0 * expectedMult19) <= 1e-6)

        val combo19NoWg = QuantPreTradeAdmission.evaluatePreTradeAdmission(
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
        assertTrue(combo19NoWg.allowed)
        assertEquals(19, combo19NoWg.evaluatedStages.size)
        assertNull(combo19NoWg.weekendGapBand)

        val wgTaper = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                entryPrice = 1.1,
                stopLossPrice = 1.095,
                takeProfitPrice = 1.12,
                sessionStartMs = fri2000 - 3_600_000L,
                nowMs = fri2000,
                quoteTimestampMs = fri2000 - 1_000L,
                weekendGap = wgOpt,
            ),
        )
        assertTrue(wgTaper.allowed)
        assertEquals(10, wgTaper.evaluatedStages.size)
        assertEquals("PRE_CLOSE_TAPER_HALF", wgTaper.weekendGapBand)
        assertTrue(abs(wgTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val wgFriBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = fri2030 - 3_600_000L,
                nowMs = fri2030,
                quoteTimestampMs = fri2030 - 1_000L,
                weekendGap = wgOpt,
            ),
        )
        assertFalse(wgFriBlk.allowed)
        assertEquals("WEEKEND_GAP", wgFriBlk.rejectedStage)
        assertEquals("WEEKEND_MARKET_CLOSED", wgFriBlk.reason)
        assertEquals("WEEKEND_BLOCKED", wgFriBlk.weekendGapBand)
        assertEquals(listOf("SESSION_BLACKOUT", "WEEKEND_GAP"), wgFriBlk.evaluatedStages)
        assertEquals(0.0, wgFriBlk.finalOrderNotionalUsd)

        val wgSatBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "NASDAQ:AAPL",
                sessionStartMs = sat1200 - 3_600_000L,
                nowMs = sat1200,
                quoteTimestampMs = sat1200 - 1_000L,
                weekendGap = wgOpt,
            ),
        )
        assertFalse(wgSatBlk.allowed)
        assertEquals("WEEKEND_GAP", wgSatBlk.rejectedStage)
        assertEquals("WEEKEND_BLOCKED", wgSatBlk.weekendGapBand)
        assertEquals(listOf("SESSION_BLACKOUT", "WEEKEND_GAP"), wgSatBlk.evaluatedStages)

        val wgInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                nowMs = -1_000L,
                quoteTimestampMs = -1_000L,
                weekendGap = wgOpt,
            ),
        )
        assertFalse(wgInvBlk.allowed)
        assertEquals("WEEKEND_GAP", wgInvBlk.rejectedStage)
        assertEquals("INVALID_WEEKEND_TIMESTAMP", wgInvBlk.reason)
        assertEquals("INVALID_WEEKEND_INPUT", wgInvBlk.weekendGapBand)
        assertEquals(listOf("SESSION_BLACKOUT", "WEEKEND_GAP"), wgInvBlk.evaluatedStages)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                entryPrice = 1.1,
                stopLossPrice = 1.095,
                takeProfitPrice = 1.12,
                sessionStartMs = sat1200 - 3_600_000L,
                nowMs = sat1200,
                quoteTimestampMs = sat1200 - 1_000L,
                weekendGap = wgOpt,
                isStopExit = true,
            ),
        )
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.weekendGapBand)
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
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.weekendGapBand)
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
                "DAILY_ACTIVITY_LOCK",
            ),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.weekendGapBand)
    }
}
