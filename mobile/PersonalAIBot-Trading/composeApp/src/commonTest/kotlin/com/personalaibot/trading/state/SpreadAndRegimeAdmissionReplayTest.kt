package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SpreadAndRegimeAdmissionReplayTest {

    @Test
    fun stage15SpreadVelocityAndRegimeFlipReplayMatchesWeb() {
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
        val block5Events = listOf(ev(-40, "bull"), ev(-35, "bear"), ev(-25, "bull"), ev(-18, "bear"), ev(-12, "bull"), ev(-5, "bear"))
        val block5TailEvents = listOf(evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear"))
        val spreadTaper = SpreadVelocityGuardInput(liveSpreadBps = 6.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val spreadBlock = SpreadVelocityGuardInput(liveSpreadBps = 10.0, baselineSpreadsBps = listOf(2.0, 2.0, 2.0))
        val perpTaper = CarryCostGuardInput("crypto", "long", 24.0, 80.0, fundingRateBpsPer8h = 5.0)
        val depthCap = DepthImpactGuardInput("TIER_3", 20_000.0, 100_000.0, autoCapToMaxDepth = true)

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
        assertEquals("BUFFER_TAPER", combo15.eventBlackoutBand)
        assertEquals("BUFFER_TAPER", combo15.rolloverAuctionBand)
        assertEquals("VELOCITY_SPIKE_TAPER", combo15.spreadVelocityBand)
        assertEquals("WHIPSAW_TAPER", combo15.regimeFlipBand)
        assertEquals("CARRY_EDGE_TAPER", combo15.carryBand)
        assertEquals("DEPTH_CAPPED", combo15.depthImpactBand)
        assertTrue(abs(combo15.finalOrderNotionalUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(combo15.effectiveRiskMultiplier - 0.0234375) <= 1e-6)
        assertTrue(abs(combo15.effectiveRiskPerTradePct - 0.046875) <= 1e-6)

        val svOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(spreadVelocity = spreadTaper))
        assertTrue(svOnly.allowed)
        assertEquals(10, svOnly.evaluatedStages.size)
        assertEquals("VELOCITY_SPIKE_TAPER", svOnly.spreadVelocityBand)
        assertNull(svOnly.regimeFlipBand)
        assertTrue(abs(svOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val rfOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(regimeFlip = RegimeFlipGuardInput(taper3Events, tRollBuf)))
        assertTrue(rfOnly.allowed)
        assertEquals(10, rfOnly.evaluatedStages.size)
        assertEquals("WHIPSAW_TAPER", rfOnly.regimeFlipBand)
        assertNull(rfOnly.spreadVelocityBand)
        assertTrue(abs(rfOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val svBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(base.copy(spreadVelocity = spreadBlock))
        assertFalse(svBlk.allowed)
        assertEquals("SPREAD_VELOCITY", svBlk.rejectedStage)
        assertEquals("SPREAD_VELOCITY_SPIKE_BLOCK", svBlk.reason)
        assertEquals("VELOCITY_SPIKE_BLOCK", svBlk.spreadVelocityBand)
        assertEquals(listOf("SESSION_BLACKOUT", "SPREAD_VELOCITY"), svBlk.evaluatedStages)
        assertEquals(0.0, svBlk.finalOrderNotionalUsd)

        val svInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(spreadVelocity = SpreadVelocityGuardInput(-1.0, listOf(2.0, 2.0, 2.0))),
        )
        assertFalse(svInvBlk.allowed)
        assertEquals("SPREAD_VELOCITY", svInvBlk.rejectedStage)
        assertEquals("INVALID_LIVE_SPREAD", svInvBlk.reason)
        assertEquals("INVALID_SPREAD_BLOCK", svInvBlk.spreadVelocityBand)
        assertEquals(2, svInvBlk.evaluatedStages.size)

        val rfBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(regimeFlip = RegimeFlipGuardInput(block5Events, tRollBuf)),
        )
        assertFalse(rfBlk.allowed)
        assertEquals("REGIME_FLIP", rfBlk.rejectedStage)
        assertEquals("REGIME_FLIP_COOLDOWN_BLOCK", rfBlk.reason)
        assertEquals("WHIPSAW_COOLDOWN_BLOCK", rfBlk.regimeFlipBand)
        assertEquals(listOf("SESSION_BLACKOUT", "REGIME_FLIP"), rfBlk.evaluatedStages)
        assertEquals(0.0, rfBlk.finalOrderNotionalUsd)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                spreadVelocity = spreadBlock,
                regimeFlip = RegimeFlipGuardInput(block5Events, tRollBuf),
                isStopExit = true,
            ),
        )
        assertTrue(stopEx.allowed)
        assertEquals(11, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.spreadVelocityBand)
        assertEquals("EXIT_EXEMPT", stopEx.regimeFlipBand)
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
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.eventBlackoutBand)
        assertEquals("EXIT_EXEMPT", reduceEx.rolloverAuctionBand)
        assertEquals("EXIT_EXEMPT", reduceEx.spreadVelocityBand)
        assertEquals("EXIT_EXEMPT", reduceEx.regimeFlipBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(
            listOf("SESSION_BLACKOUT", "MACRO_EVENT_BLACKOUT", "ROLLOVER_AUCTION", "SPREAD_VELOCITY", "REGIME_FLIP", "DAILY_ACTIVITY_LOCK"),
            reduceEx.evaluatedStages,
        )

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.spreadVelocityBand)
        assertNull(legacy9.regimeFlipBand)
        assertEquals(20_000.0, legacy9.finalOrderNotionalUsd)
    }
}
