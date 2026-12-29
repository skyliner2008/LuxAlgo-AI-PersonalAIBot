package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VolumeParticipationAdmissionReplayTest {

    @Test
    fun volumeParticipationGuard29StageAdmissionPipelineMatchesWebParity() {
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
        val ocTaper = OrderChurnInput("", 0.0, listOf(churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)))
        val ocInvalid = OrderChurnInput("", 0.0, listOf(OrderChurnEntry("BINANCE:BTCUSDT", Double.NaN)))
        val phTaper = PositionHoldInput("", "", 0.0, listOf(OpenPositionHoldRecord("BINANCE:BTCUSDT", "long", (tRollBuf - 60 * hr).toDouble())))
        val phInvalid = PositionHoldInput("", "", 0.0, listOf(OpenPositionHoldRecord("BINANCE:BTCUSDT", "long", Double.NaN)))
        val atrTaper = AtrShockInput(currentAtr = 275.0, baselineAtrs = listOf(120.0, 90.0, 140.0, 100.0))
        val atrInvalid = AtrShockInput(currentAtr = Double.NaN, baselineAtrs = listOf(100.0, 100.0, 100.0))
        val dbTaper = DirectionalBetaInput(0.0, listOf(DirectionalBetaPosition(100_000.0, "long", 1.0)), 25_000.0, "long", 2.0)
        val dbInvalid = DirectionalBetaInput(0.0, listOf(DirectionalBetaPosition(10_000.0, "long", Double.NaN)), 10_000.0, "long", 1.0)
        val vpTaper = VolumeParticipationInput(0.0, 600_000.0) // 20k/600k = 3.333% -> TAPER
        val vpBlock = VolumeParticipationInput(0.0, 300_000.0) // 20k/300k = 6.667% -> BLOCK
        val vpInvalid = VolumeParticipationInput(0.0, 0.0)

        val expectedSStar = (-170.0 + sqrt(78_900.0)) / 200.0
        val expectedMult27 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5
        val expectedMult28 = expectedMult27 * 0.5
        val expectedMult29 = expectedMult28 * 0.5

        val full28 = baseInput.copy(
            macroEvents = listOf(MacroEventWindowInput("CPI", tRollBuf + 30 * min)),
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
            atrShock = atrTaper,
            directionalBeta = dbTaper,
            carryCost = perpTaper,
            depthImpact = depthCap,
        )

        val combo29 = QuantPreTradeAdmission.evaluatePreTradeAdmission(full28.copy(volumeParticipation = vpTaper))
        assertTrue(combo29.allowed)
        assertEquals(29, combo29.evaluatedStages.size)
        assertEquals("VOLUME_IMPACT_TAPER_HALF", combo29.volumeParticipationBand)
        assertTrue(abs(combo29.finalOrderNotionalUsd - 20_000.0 * expectedSStar) <= 1e-6)
        assertTrue(abs(combo29.effectiveRiskMultiplier - expectedMult29) <= 1e-6)
        assertTrue(abs(combo29.effectiveRiskPerTradePct - 2.0 * expectedMult29) <= 1e-6)

        val combo28NoVp = QuantPreTradeAdmission.evaluatePreTradeAdmission(full28)
        assertTrue(combo28NoVp.allowed)
        assertEquals(28, combo28NoVp.evaluatedStages.size)
        assertNull(combo28NoVp.volumeParticipationBand)
        assertTrue(abs(combo28NoVp.effectiveRiskMultiplier - expectedMult28) <= 1e-6)

        val vpOnly = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(volumeParticipation = vpTaper))
        assertTrue(vpOnly.allowed)
        assertEquals(10, vpOnly.evaluatedStages.size)
        assertEquals("VOLUME_IMPACT_TAPER_HALF", vpOnly.volumeParticipationBand)
        assertTrue(abs(vpOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6)

        val vpBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(volumeParticipation = vpBlock))
        assertFalse(vpBlk.allowed)
        assertEquals("VOLUME_PARTICIPATION", vpBlk.rejectedStage)
        assertEquals("VOLUME_IMPACT_BLOCKED", vpBlk.reason)
        assertEquals("VOLUME_IMPACT_BLOCKED", vpBlk.volumeParticipationBand)
        assertEquals(2, vpBlk.evaluatedStages.size)
        assertEquals(0.0, vpBlk.finalOrderNotionalUsd)

        val vpInvBlk = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(volumeParticipation = vpInvalid))
        assertFalse(vpInvBlk.allowed)
        assertEquals("VOLUME_PARTICIPATION", vpInvBlk.rejectedStage)
        assertEquals("INVALID_VOLUME_PARAMS", vpInvBlk.reason)
        assertEquals("INVALID_VOLUME_INPUT", vpInvBlk.volumeParticipationBand)
        assertEquals(2, vpInvBlk.evaluatedStages.size)

        val stopEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput.copy(volumeParticipation = vpInvalid, isStopExit = true))
        assertTrue(stopEx.allowed)
        assertEquals(10, stopEx.evaluatedStages.size)
        assertEquals("EXIT_EXEMPT", stopEx.volumeParticipationBand)
        assertEquals(1.0, stopEx.effectiveRiskMultiplier)

        val reduceEx = QuantPreTradeAdmission.evaluatePreTradeAdmission(
            baseInput.copy(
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
                positionHold = phInvalid,
                atrShock = atrInvalid,
                directionalBeta = dbInvalid,
                volumeParticipation = vpInvalid,
                carryCost = CarryCostGuardInput("fx", "long", 24.0, 25.0, overnightSwapBpsPerNight = 4.0, isTripleSwapDay = true),
                depthImpact = DepthImpactGuardInput("TIER_3", 20_000.0, 0.0),
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("EXIT_EXEMPT", reduceEx.volumeParticipationBand)
        assertNull(reduceEx.carryBand)
        assertNull(reduceEx.depthImpactBand)
        assertEquals(1.0, reduceEx.effectiveRiskMultiplier)
        assertEquals(20_000.0, reduceEx.finalOrderNotionalUsd)
        assertEquals(20, reduceEx.evaluatedStages.size)

        val legacy9 = QuantPreTradeAdmission.evaluatePreTradeAdmission(baseInput)
        assertTrue(legacy9.allowed)
        assertEquals(9, legacy9.evaluatedStages.size)
        assertNull(legacy9.volumeParticipationBand)
    }
}
