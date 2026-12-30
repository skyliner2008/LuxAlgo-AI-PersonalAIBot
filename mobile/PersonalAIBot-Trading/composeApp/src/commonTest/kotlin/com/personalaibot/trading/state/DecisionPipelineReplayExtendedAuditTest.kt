package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Extended Decision-Pipeline Replay Audit tests extracted from
 * `DecisionPipelineReplayAuditTest.kt` (Wave 115, Cycle 641) — zero test drop.
 */
class DecisionPipelineReplayExtendedAuditTest {

    @Test
    fun compositeCalibratedRiskMultiplierMatchesWeb() {
        fun pairs(w: Double, l: Double, n: Int): List<Double> = buildList { repeat(n) { add(w); add(l) } }
        fun votes(vararg stances: String): List<AgentVoteInput> =
            stances.mapIndexed { idx, stance -> AgentVoteInput("agent_$idx", stance) }

        val eqDown = listOf(104_000.0, 103_000.0, 102_000.0, 101_000.0, 99_000.0)
        val eqWarm = listOf(100_000.0, 101_000.0, 102_000.0)
        val isStrong = pairs(2.0, -1.0, 10)
        val oosDecay = pairs(1.4, -1.0, 5)
        val oosNeg = pairs(0.5, -1.0, 5)

        val tripleTaper = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = 0.65,
                votes = votes("long", "long", "long", "neutral"),
                inSampleRMultiples = isStrong,
                outOfSampleRMultiples = oosDecay,
                equityCurve = eqDown,
                ecmaWindowTrades = 5,
                regimeAlignment = "aligned",
                mtfAlignment = "aligned",
            ),
        )
        assertTrue(tripleTaper.allowed && tripleTaper.taperApplied && !tripleTaper.exemptedReduceOnly)
        assertEquals(null, tripleTaper.blockingStage)
        assertEquals(null, tripleTaper.blockingReason)
        assertTrue(abs(tripleTaper.effectiveRiskMultiplier - 0.15) <= 1e-6)
        assertEquals(
            listOf("OVERFIT_DECAY_TAPER", "ECMA_BELOW_MA_TAPER", "CONFIDENCE_TAPER_APPLIED"),
            tripleTaper.activeReasons,
        )

        val warmScaled = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = 0.80,
                votes = votes("long", "long", "long", "long"),
                inSampleRMultiples = pairs(2.0, -1.0, 5),
                outOfSampleRMultiples = emptyList(),
                equityCurve = eqWarm,
                ecmaWindowTrades = 5,
                baseRiskMultiplier = 0.8,
                regimeAlignment = "aligned",
                mtfAlignment = "aligned",
            ),
        )
        assertTrue(warmScaled.allowed && !warmScaled.taperApplied && warmScaled.blockingStage == null)
        assertTrue(abs(warmScaled.effectiveRiskMultiplier - 0.8) <= 1e-6)
        assertEquals(listOf("INSUFFICIENT_SAMPLE"), warmScaled.activeReasons)

        val wfWins = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = 0.50,
                votes = votes("long", "short"),
                inSampleRMultiples = isStrong,
                outOfSampleRMultiples = oosNeg,
                equityCurve = eqDown,
                ecmaWindowTrades = 5,
            ),
        )
        assertFalse(wfWins.allowed || wfWins.taperApplied)
        assertEquals(0.0, wfWins.effectiveRiskMultiplier)
        assertEquals("WALK_FORWARD", wfWins.blockingStage)
        assertEquals("OOS_NEGATIVE_EDGE", wfWins.blockingReason)

        val confWins = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = 0.72,
                votes = votes("long", "long", "short", "short"),
                inSampleRMultiples = isStrong,
                outOfSampleRMultiples = oosDecay,
                equityCurve = eqDown,
                ecmaWindowTrades = 5,
                regimeAlignment = "aligned",
                mtfAlignment = "aligned",
            ),
        )
        assertFalse(confWins.allowed || confWins.taperApplied)
        assertEquals(0.0, confWins.effectiveRiskMultiplier)
        assertEquals("CONFIDENCE_CALIBRATION", confWins.blockingStage)
        assertEquals("LOW_CALIBRATED_CONFIDENCE", confWins.blockingReason)

        val zeroBase = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = 0.80,
                votes = votes("long", "long"),
                inSampleRMultiples = pairs(2.0, -1.0, 5),
                outOfSampleRMultiples = emptyList(),
                equityCurve = eqWarm,
                ecmaWindowTrades = 5,
                baseRiskMultiplier = 0.0,
            ),
        )
        assertFalse(zeroBase.allowed || zeroBase.taperApplied)
        assertEquals(0.0, zeroBase.effectiveRiskMultiplier)
        assertEquals("BASE_RISK", zeroBase.blockingStage)
        assertEquals("ZERO_BASE_RISK_MULTIPLIER", zeroBase.blockingReason)
        assertEquals(listOf("INSUFFICIENT_SAMPLE", "ZERO_BASE_RISK_MULTIPLIER"), zeroBase.activeReasons)

        val reduceExempt = QuantPreTradeAdmission.computeCalibratedRiskMultiplier(
            CalibratedRiskInput(
                proposedSide = "long",
                rawConfidence = Double.NaN,
                votes = votes("short", "short"),
                inSampleRMultiples = isStrong,
                outOfSampleRMultiples = oosNeg,
                equityCurve = eqDown,
                ecmaWindowTrades = 5,
                baseRiskMultiplier = 0.0,
                regimeAlignment = "opposed",
                mtfAlignment = "opposed",
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceExempt.allowed && reduceExempt.exemptedReduceOnly && !reduceExempt.taperApplied)
        assertEquals(null, reduceExempt.blockingStage)
        assertEquals(null, reduceExempt.blockingReason)
        assertTrue(abs(reduceExempt.effectiveRiskMultiplier - 1.0) <= 1e-6)
        assertTrue(reduceExempt.activeReasons.isEmpty())
    }

    @Test
    fun carryAndMacroEventAdmissionReplayMatchesWeb() {
        val t0 = 1_766_000_000_000L
        val min = 60_000L
        val base = PreTradeAdmissionInput(
            symbol = "BINANCE:BTCUSDT",
            side = "long",
            timeframe = "15m",
            entryPrice = 50_000.0,
            stopLossPrice = 49_500.0,
            takeProfitPrice = 52_000.0,
            proposedNotionalUsd = 10_000.0,
            equity = 100_000.0,
            dailyStartEquity = 100_000.0,
            intradayHighWaterMark = 100_000.0,
            baseRiskPerTradePct = 2.0,
            sessionStartMs = t0 - 3_600_000L,
            nowMs = t0 - 30L * min,
            quoteTimestampMs = t0 - 30L * min - 1_000L,
        )
        val perpTaper = CarryCostGuardInput(
            assetClass = "crypto",
            side = "long",
            expectedHoldHours = 24.0,
            expectedTpBps = 80.0,
            fundingRateBpsPer8h = 5.0,
        )
        val fxTripleBlock = CarryCostGuardInput(
            assetClass = "fx",
            side = "long",
            expectedHoldHours = 24.0,
            expectedTpBps = 25.0,
            overnightSwapBpsPerNight = 4.0,
            isTripleSwapDay = true,
        )

        val combinedTaper = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", t0)),
                carryCost = perpTaper,
            ),
        )
        assertTrue(combinedTaper.allowed)
        assertEquals(11, combinedTaper.evaluatedStages.size)
        assertEquals("BUFFER_TAPER", combinedTaper.eventBlackoutBand)
        assertEquals("CARRY_EDGE_TAPER", combinedTaper.carryBand)
        assertTrue(abs(combinedTaper.effectiveRiskMultiplier - 0.25) <= 1e-6)
        assertTrue(abs(combinedTaper.effectiveRiskPerTradePct - 0.5) <= 1e-6)

        val freezeBlock = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                nowMs = t0,
                quoteTimestampMs = t0 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", t0)),
                carryCost = perpTaper,
            ),
        )
        assertFalse(freezeBlock.allowed)
        assertEquals("MACRO_EVENT_BLACKOUT", freezeBlock.rejectedStage)
        assertEquals("MACRO_EVENT_HARD_BLOCK", freezeBlock.reason)
        assertEquals(listOf("SESSION_BLACKOUT", "MACRO_EVENT_BLACKOUT"), freezeBlock.evaluatedStages)
        assertEquals("HARD_BLOCK", freezeBlock.eventBlackoutBand)

        val carryBlock = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                nowMs = t0 + 90L * min,
                quoteTimestampMs = t0 + 90L * min - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("CPI", t0)),
                carryCost = fxTripleBlock,
            ),
        )
        assertFalse(carryBlock.allowed)
        assertEquals("CARRY_COST", carryBlock.rejectedStage)
        assertEquals("CARRY_EROSION_BLOCK", carryBlock.reason)
        assertEquals(11, carryBlock.evaluatedStages.size)
        assertEquals("CLEAR", carryBlock.eventBlackoutBand)
        assertEquals("CARRY_EDGE_BLOCK", carryBlock.carryBand)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                nowMs = t0,
                quoteTimestampMs = t0 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", t0)),
                carryCost = fxTripleBlock,
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(listOf("SESSION_BLACKOUT", "MACRO_EVENT_BLACKOUT", "DAILY_ACTIVITY_LOCK"), reduceEx.evaluatedStages)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertEquals("HWM_THROTTLE", legacy9.evaluatedStages.last())
    }

    @Test
    fun depthCarryAndEventAdmissionReplayMatchesWeb() {
        val t0 = 1_766_000_000_000L
        val min = 60_000L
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
            sessionStartMs = t0 - 3_600_000L,
            nowMs = t0 - 30L * min,
            quoteTimestampMs = t0 - 30L * min - 1_000L,
        )
        val perpTaper = CarryCostGuardInput(
            assetClass = "crypto",
            side = "long",
            expectedHoldHours = 24.0,
            expectedTpBps = 80.0,
            fundingRateBpsPer8h = 5.0,
        )
        val comboCap = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", t0)),
                carryCost = perpTaper,
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 100_000.0, autoCapToMaxDepth = true),
            ),
        )
        assertTrue(comboCap.allowed)
        assertEquals(12, comboCap.evaluatedStages.size)
        assertEquals("BUFFER_TAPER", comboCap.eventBlackoutBand)
        assertEquals("CARRY_EDGE_TAPER", comboCap.carryBand)
        assertEquals("DEPTH_CAPPED", comboCap.depthImpactBand)
        assertTrue(abs(comboCap.finalOrderNotionalUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(comboCap.effectiveRiskMultiplier - 0.1875) <= 1e-6)
        assertTrue(abs(comboCap.effectiveRiskPerTradePct - 0.375) <= 1e-6)

        val depthBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", t0)),
                carryCost = perpTaper,
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 100_000.0),
            ),
        )
        assertFalse(depthBlk.allowed)
        assertEquals("DEPTH_IMPACT", depthBlk.rejectedStage)
        assertEquals("TOP_OF_BOOK_SHARE_EXCEEDED", depthBlk.reason)
        assertEquals(12, depthBlk.evaluatedStages.size)
        assertEquals("DEPTH_IMPACT_BLOCK", depthBlk.depthImpactBand)
        assertEquals(0.0, depthBlk.finalOrderNotionalUsd)

        val emptyBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(depthImpact = DepthImpactGuardInput("TIER_1", 20_000.0, 0.0)),
        )
        assertFalse(emptyBlk.allowed)
        assertEquals("DEPTH_IMPACT", emptyBlk.rejectedStage)
        assertEquals("EMPTY_ORDERBOOK_DEPTH", emptyBlk.reason)
        assertEquals(10, emptyBlk.evaluatedStages.size)
        assertEquals("NO_LIQUIDITY_BLOCK", emptyBlk.depthImpactBand)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                nowMs = t0,
                quoteTimestampMs = t0 - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", t0)),
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(3, reduceEx.evaluatedStages.size)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertEquals(null, legacy9.depthImpactBand)
        assertEquals(20_000.0, legacy9.finalOrderNotionalUsd)
    }

    @Test
    fun rolloverDepthCarryAndEventAdmissionReplayMatchesWeb() {
        val min = 60_000L
        val tRollBuf = 1_784_152_320_000L // 2026-07-15T21:52:00Z
        val tRollTail = 1_784_153_400_000L // 2026-07-15T22:10:00Z
        val tEqOpen = 1_784_122_320_000L // 2026-07-15T13:32:00Z (09:32 EDT)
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
        val perpTaper = CarryCostGuardInput(
            assetClass = "crypto",
            side = "long",
            expectedHoldHours = 24.0,
            expectedTpBps = 80.0,
            fundingRateBpsPer8h = 5.0,
        )
        val combo13 = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30L * min)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf),
                carryCost = perpTaper,
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 100_000.0, autoCapToMaxDepth = true),
            ),
        )
        assertTrue(combo13.allowed)
        assertEquals(13, combo13.evaluatedStages.size)
        assertEquals("BUFFER_TAPER", combo13.eventBlackoutBand)
        assertEquals("BUFFER_TAPER", combo13.rolloverAuctionBand)
        assertEquals("CARRY_EDGE_TAPER", combo13.carryBand)
        assertEquals("DEPTH_CAPPED", combo13.depthImpactBand)
        assertTrue(abs(combo13.finalOrderNotionalUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(combo13.effectiveRiskMultiplier - 0.09375) <= 1e-6)
        assertTrue(abs(combo13.effectiveRiskPerTradePct - 0.1875) <= 1e-6)

        val rolloverOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(rolloverAuction = RolloverAuctionGuardInput("fx", tRollBuf)),
        )
        assertTrue(rolloverOnly.allowed)
        assertEquals(10, rolloverOnly.evaluatedStages.size)
        assertTrue(abs(rolloverOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val fxTailBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = tRollTail - 3_600_000L,
                nowMs = tRollTail,
                quoteTimestampMs = tRollTail - 1_000L,
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollTail),
            ),
        )
        assertFalse(fxTailBlk.allowed)
        assertEquals("ROLLOVER_AUCTION", fxTailBlk.rejectedStage)
        assertEquals("FX_ROLLOVER_ILLIQUIDITY_BLOCK", fxTailBlk.reason)
        assertEquals(listOf("SESSION_BLACKOUT", "ROLLOVER_AUCTION"), fxTailBlk.evaluatedStages)
        assertEquals("HARD_BLOCK", fxTailBlk.rolloverAuctionBand)
        assertEquals(0.0, fxTailBlk.finalOrderNotionalUsd)

        val eqOpenBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "NASDAQ:AAPL",
                sessionStartMs = tEqOpen - 3_600_000L,
                nowMs = tEqOpen,
                quoteTimestampMs = tEqOpen - 1_000L,
                rolloverAuction = RolloverAuctionGuardInput("equity", tEqOpen),
            ),
        )
        assertFalse(eqOpenBlk.allowed)
        assertEquals("ROLLOVER_AUCTION", eqOpenBlk.rejectedStage)
        assertEquals("EQUITY_OPEN_AUCTION_BLOCK", eqOpenBlk.reason)
        assertEquals(2, eqOpenBlk.evaluatedStages.size)
        assertEquals("HARD_BLOCK", eqOpenBlk.rolloverAuctionBand)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            base.copy(
                symbol = "OANDA:EURUSD",
                sessionStartMs = tRollTail - 3_600_000L,
                nowMs = tRollTail,
                quoteTimestampMs = tRollTail - 1_000L,
                macroEvents = listOf(MacroEventWindowInput("FOMC", tRollTail)),
                rolloverAuction = RolloverAuctionGuardInput("fx", tRollTail),
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.eventBlackoutBand)
        assertEquals("EXIT_EXEMPT", reduceEx.rolloverAuctionBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(listOf("SESSION_BLACKOUT", "MACRO_EVENT_BLACKOUT", "ROLLOVER_AUCTION", "DAILY_ACTIVITY_LOCK"), reduceEx.evaluatedStages)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(base)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertEquals(null, legacy9.rolloverAuctionBand)
        assertEquals(20_000.0, legacy9.finalOrderNotionalUsd)
    }
}
