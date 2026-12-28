package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VolTargetAdmissionReplayTest {

    @Test
    fun stage16VolTargetAdmissionReplayMatchesWeb() {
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
        assertEquals("BUFFER_TAPER", combo16.eventBlackoutBand)
        assertEquals("BUFFER_TAPER", combo16.rolloverAuctionBand)
        assertEquals("VELOCITY_SPIKE_TAPER", combo16.spreadVelocityBand)
        assertEquals("WHIPSAW_TAPER", combo16.regimeFlipBand)
        assertEquals("VOL_SCALED_DOWN", combo16.volTargetBand)
        assertEquals("CARRY_EDGE_TAPER", combo16.carryBand)
        assertEquals("DEPTH_CAPPED", combo16.depthImpactBand)
        assertTrue(abs(combo16.finalOrderNotionalUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(combo16.effectiveRiskMultiplier - 0.01171875) <= 1e-6)
        assertTrue(abs(combo16.effectiveRiskPerTradePct - 0.0234375) <= 1e-6)

        val combo15 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                spreadVelocity = spreadTaper,
                regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf),
                carryCost = perpTaper,
                depthImpact = depthCap,
            ),
        )
        assertTrue(combo15.allowed)
        assertEquals(15, combo15.evaluatedStages.size)
        assertNull(combo15.volTargetBand)
        assertTrue(abs(combo15.effectiveRiskMultiplier - 0.0234375) <= 1e-6)

        val vtScaledOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(volTarget = vtScaleHalf))
        assertTrue(vtScaledOnly.allowed)
        assertEquals(10, vtScaledOnly.evaluatedStages.size)
        assertEquals("VOL_SCALED_DOWN", vtScaledOnly.volTargetBand)
        assertTrue(abs(vtScaledOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val vtFloorOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(volTarget = VolTargetScalerInput(realizedAnnualVolPct = 120.0, targetAnnualVolPct = 15.0)),
        )
        assertTrue(vtFloorOnly.allowed)
        assertEquals(10, vtFloorOnly.evaluatedStages.size)
        assertEquals("VOL_FLOOR_CLAMPED", vtFloorOnly.volTargetBand)
        assertTrue(abs(vtFloorOnly.effectiveRiskPerTradePct - 0.5) <= 1e-6)

        val vtCalmOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(volTarget = VolTargetScalerInput(realizedAnnualVolPct = 10.0, targetAnnualVolPct = 15.0, maxScale = 2.0)),
        )
        assertTrue(vtCalmOnly.allowed)
        assertEquals(10, vtCalmOnly.evaluatedStages.size)
        assertEquals("CLEAR_FULL", vtCalmOnly.volTargetBand)
        assertTrue(abs(vtCalmOnly.effectiveRiskMultiplier - 1.0) <= 1e-6)

        val vtReturns = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                volTarget = VolTargetScalerInput(
                    realizedDailyReturns = listOf(0.02, -0.02, 0.02, -0.02, 0.0, Double.NaN),
                    targetAnnualVolPct = 16.0,
                    annualizationPeriods = 256.0,
                ),
            ),
        )
        assertTrue(vtReturns.allowed)
        assertEquals(10, vtReturns.evaluatedStages.size)
        assertEquals("VOL_SCALED_DOWN", vtReturns.volTargetBand)
        assertTrue(abs(vtReturns.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val vtWarmup = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(volTarget = VolTargetScalerInput(realizedDailyReturns = listOf(0.01, -0.01, 0.02))),
        )
        assertTrue(vtWarmup.allowed)
        assertEquals(10, vtWarmup.evaluatedStages.size)
        assertEquals("WARMUP_DEFAULT", vtWarmup.volTargetBand)
        assertTrue(abs(vtWarmup.effectiveRiskMultiplier - 1.0) <= 1e-6)

        val vtInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(volTarget = VolTargetScalerInput(realizedAnnualVolPct = -5.0)),
        )
        assertFalse(vtInvBlk.allowed)
        assertEquals("VOL_TARGET", vtInvBlk.rejectedStage)
        assertEquals("INVALID_VOLATILITY_INPUT", vtInvBlk.reason)
        assertEquals("INVALID_VOL_INPUT", vtInvBlk.volTargetBand)
        assertEquals(listOf("SESSION_BLACKOUT", "VOL_TARGET"), vtInvBlk.evaluatedStages)
        assertEquals(0.0, vtInvBlk.finalOrderNotionalUsd)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(volTarget = VolTargetScalerInput(realizedAnnualVolPct = -5.0), isStopExit = true),
        )
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.volTargetBand)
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
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.volTargetBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(
            listOf("SESSION_BLACKOUT", "MACRO_EVENT_BLACKOUT", "ROLLOVER_AUCTION", "SPREAD_VELOCITY", "REGIME_FLIP", "VOL_TARGET", "DAILY_ACTIVITY_LOCK"),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.volTargetBand)
    }
}
