package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * End-to-End 2-Day UTC Decision-Pipeline Replay Audit (TS == Kotlin <= 1e-6):
 *  - Half-Kelly adaptive risk cap -> 9-stage `evaluatePreTradeAdmission`
 *  - 3-loss cooldown -> 0.5x recovery ramp compounded with 0.5x HWM throttle
 *  - Volatility-spike taper (0.70x) + 5% rolling bar participation cap
 *  - Daily max-trades (12/UTC) & +3.0% profit-target lockout w/ reduceOnly exemption
 *  - Next-day UTC rollover cleanly resetting daily trades & post-loss streak state
 */
class DecisionPipelineReplayAuditTest {

    @Test
    fun endToEndTwoDayDecisionPipelineReplayMatchesWeb() {
        val day0 = 20_000L * 86_400_000L
        val tOpen = day0 + 10L * 3_600_000L // 10:00Z
        val expectedNetRr = 3.86 / 1.14

        // 1. Half-Kelly clamps aggressive edge (0.45, 2R/1R, n=30 -> 8.75% half-Kelly) to 2.0% ceiling
        val kelly = QuantPaperEngine.computeHalfKellyRiskCap(
            winRate = 0.45,
            avgWinR = 2.0,
            avgLossR = 1.0,
            sampleSize = 30,
        )
        assertTrue(kelly.clampedToCeiling)
        assertTrue(abs(kelly.effectiveRiskPct - 2.0) <= 1e-6)

        // 2. Clean 9-stage admission pass with Half-Kelly risk %
        val baseInput = PreTradeAdmissionInput(
            symbol = "BTCUSDT",
            side = "long",
            timeframe = "15m",
            entryPrice = 50_000.0,
            stopLossPrice = 49_500.0,
            takeProfitPrice = 52_000.0,
            proposedNotionalUsd = 10_000.0,
            equity = 100_000.0,
            dailyStartEquity = 100_000.0,
            intradayHighWaterMark = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = kelly.effectiveRiskPct,
            sessionStartMs = day0,
            nowMs = tOpen,
            quoteTimestampMs = tOpen - 5_000L,
            spreadBps = 4.0,
        )
        val cleanAdm = QuantPaperEngine.evaluatePreTradeAdmission(baseInput)
        assertTrue(cleanAdm.allowed)
        assertEquals(9, cleanAdm.evaluatedStages.size)
        assertTrue(abs(cleanAdm.effectiveRiskPerTradePct - 2.0) <= 1e-6)
        assertTrue(abs(cleanAdm.netRr - expectedNetRr) <= 1e-6)

        // 3. Three losing trades -> 30m cooldown, then 0.5x recovery ramp compounded with 0.5x HWM throttle (= 0.5%)
        val losses = listOf(
            ClosedTradeOutcome(tOpen, -100.0),
            ClosedTradeOutcome(tOpen + 600_000L, -100.0),
            ClosedTradeOutcome(tOpen + 1_200_000L, -100.0),
        )
        val cd = QuantRiskGuards.evaluatePostLossRecoveryGuard(losses, tOpen + 1_800_000L)
        assertFalse(cd.allowed)
        assertEquals("POST_LOSS_STREAK_COOLDOWN", cd.reason)
        assertEquals(1_200_000L, cd.cooldownRemainingMs)

        val cdExit = QuantRiskGuards.evaluatePostLossRecoveryGuard(losses, tOpen + 1_800_000L, isReduceOnly = true)
        assertTrue(cdExit.allowed)
        assertTrue(cdExit.exemptedReduceOnly)

        val ramp = QuantRiskGuards.evaluatePostLossRecoveryGuard(losses, tOpen + 3_000_000L)
        assertTrue(ramp.allowed)
        assertEquals("RECOVERY_RAMP", ramp.mode)
        assertTrue(abs(ramp.riskMultiplier - 0.5) <= 1e-6)

        val compoundedAdm = QuantPaperEngine.evaluatePreTradeAdmission(
            baseInput.copy(
                equity = 97_400.0,
                baseRiskPerTradePct = kelly.effectiveRiskPct * ramp.riskMultiplier,
                nowMs = tOpen + 3_000_000L,
                quoteTimestampMs = tOpen + 2_995_000L,
            ),
        )
        assertTrue(compoundedAdm.allowed)
        assertTrue(abs(compoundedAdm.effectiveRiskMultiplier - 0.5) <= 1e-6)
        assertTrue(abs(compoundedAdm.effectiveRiskPerTradePct - 0.5) <= 1e-6)

        // 4. Volatility-spike taper (2.5x -> 0.70x) + 5% rolling bar participation cap
        val volOk = QuantPaperEngine.evaluateVolatilityLiquidityGuard("BTCUSDT", 10_000.0, 4.5, rollingBarNotionalUsd = 200_000.0)
        assertTrue(volOk.allowed)
        assertTrue(abs(volOk.finalNotionalUsd - 7_000.0) <= 1e-6)
        assertTrue(abs((volOk.barParticipationPct ?: -1.0) - 3.5) <= 1e-6)

        val volBlock = QuantPaperEngine.evaluateVolatilityLiquidityGuard("BTCUSDT", 20_000.0, 4.5, rollingBarNotionalUsd = 200_000.0)
        assertFalse(volBlock.allowed)
        assertEquals("BAR_PARTICIPATION_CAP_EXCEEDED", volBlock.reason)

        val volClamp = QuantPaperEngine.evaluateVolatilityLiquidityGuard("BTCUSDT", 20_000.0, 4.5, rollingBarNotionalUsd = 200_000.0, autoClampNotional = true)
        assertTrue(volClamp.allowed)
        assertTrue(abs(volClamp.finalNotionalUsd - 10_000.0) <= 1e-6)

        // 5. Daily max-trades (12/UTC) & +3.0% profit-target lockout at stage 2 with reduceOnly exemption
        val tAfternoon = day0 + 15L * 3_600_000L
        val twelveToday = (0 until 12).map { day0 + 3_600_000L + it * 60_000L }
        val capBlock = QuantPaperEngine.evaluatePreTradeAdmission(
            baseInput.copy(nowMs = tAfternoon, quoteTimestampMs = tAfternoon - 5_000L, dailyTradeTimestampsMs = twelveToday),
        )
        assertFalse(capBlock.allowed)
        assertEquals("DAILY_ACTIVITY_LOCK", capBlock.rejectedStage)
        assertEquals("DAILY_MAX_TRADES_REACHED", capBlock.reason)
        assertEquals(2, capBlock.evaluatedStages.size)

        val profitBlock = QuantPaperEngine.evaluatePreTradeAdmission(
            baseInput.copy(
                equity = 103_000.0,
                intradayHighWaterMark = 103_000.0,
                nowMs = tAfternoon,
                quoteTimestampMs = tAfternoon - 5_000L,
                dailyTradeTimestampsMs = listOf(tOpen),
            ),
        )
        assertFalse(profitBlock.allowed)
        assertEquals("DAILY_ACTIVITY_LOCK", profitBlock.rejectedStage)
        assertEquals("DAILY_PROFIT_TARGET_LOCKED", profitBlock.reason)

        val profitExit = QuantPaperEngine.evaluatePreTradeAdmission(
            baseInput.copy(
                equity = 103_000.0,
                intradayHighWaterMark = 103_000.0,
                nowMs = tAfternoon,
                quoteTimestampMs = tAfternoon - 5_000L,
                dailyTradeTimestampsMs = listOf(tOpen),
                isReduceOnly = true,
            ),
        )
        assertTrue(profitExit.allowed)
        assertTrue(profitExit.exemptedReduceOnly)

        // 6. UTC day rollover resets both daily trade count AND post-loss recovery streak
        val day1 = day0 + 86_400_000L + 1_000L
        val recReset = QuantRiskGuards.evaluatePostLossRecoveryGuard(losses, day1)
        assertTrue(recReset.allowed)
        assertEquals("NORMAL", recReset.mode)
        assertEquals(0, recReset.consecutiveLosses)
        assertTrue(abs(recReset.riskMultiplier - 1.0) <= 1e-6)

        val nextDayAdm = QuantPaperEngine.evaluatePreTradeAdmission(
            baseInput.copy(
                equity = 103_000.0,
                dailyStartEquity = 103_000.0,
                intradayHighWaterMark = 103_000.0,
                sessionStartMs = day0,
                nowMs = day1,
                quoteTimestampMs = day1 - 2_000L,
                dailyTradeTimestampsMs = twelveToday,
            ),
        )
        assertTrue(nextDayAdm.allowed)
        assertEquals(9, nextDayAdm.evaluatedStages.size)
        assertTrue(abs(nextDayAdm.effectiveRiskPerTradePct - 2.0) <= 1e-6)
        assertTrue(abs(nextDayAdm.netRr - expectedNetRr) <= 1e-6)
    }

    @Test
    fun fridayMicrostructureSlippageAndClusterDeltaReplayMatchesWeb() {
        val friStart = 1_797_626_700_000L   // 2026-12-18T20:45:00.000Z (Fri)
        val friOverlap = 1_797_631_080_000L // 2026-12-18T21:58:00.000Z (Fri)
        val friAfter = 1_797_631_200_001L   // 2026-12-18T22:00:00.001Z (Fri)
        val baseGold = PreTradeAdmissionInput(
            symbol = "XAUUSD",
            side = "long",
            timeframe = "15m",
            entryPrice = 2_600.0,
            stopLossPrice = 2_574.0,
            takeProfitPrice = 2_678.0,
            proposedNotionalUsd = 10_000.0,
            equity = 100_000.0,
            dailyStartEquity = 100_000.0,
            intradayHighWaterMark = 100_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = friStart - 3_600_000L,
            nowMs = friStart,
            quoteTimestampMs = friStart - 1_000L,
        )

        // 1. Fri 20:45Z: Gold entry blocked at Stage 1; EURUSD reduceOnly exit exempted
        val goldFriBlock = QuantPaperEngine.evaluatePreTradeAdmission(baseGold)
        assertFalse(goldFriBlock.allowed)
        assertEquals("SESSION_BLACKOUT", goldFriBlock.rejectedStage)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", goldFriBlock.reason)

        val eurFriExit = QuantPaperEngine.evaluatePreTradeAdmission(
            baseGold.copy(symbol = "EURUSD", entryPrice = 1.1, stopLossPrice = 1.09, takeProfitPrice = 1.13, isReduceOnly = true),
        )
        assertTrue(eurFriExit.allowed)
        assertTrue(eurFriExit.exemptedReduceOnly)

        // 2. Fri 21:58Z overlap: FX reports longer rollover window (22:05Z); BTC 24/7 hits CRYPTO_BETA cap -> resizes to $5K -> scaled slippage
        val fxOverlapAdm = QuantPaperEngine.evaluatePreTradeAdmission(
            baseGold.copy(
                symbol = "EURUSD",
                entryPrice = 1.1,
                stopLossPrice = 1.09,
                takeProfitPrice = 1.13,
                nowMs = friOverlap,
                quoteTimestampMs = friOverlap - 1_000L,
            ),
        )
        assertFalse(fxOverlapAdm.allowed)
        assertEquals("SESSION_BLACKOUT", fxOverlapAdm.rejectedStage)
        assertEquals("FX_ROLLOVER_BLACKOUT", fxOverlapAdm.reason)

        val cryptoPositions = listOf(
            PortfolioExposurePosition("BTCUSDT", "long", 20_000.0),
            PortfolioExposurePosition("ETHUSDT", "long", 10_000.0),
        )
        val btcDeltaBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(100_000.0, "SOLUSDT", "long", 10_000.0, cryptoPositions)
        assertFalse(btcDeltaBlock.allowed)
        assertTrue(abs(btcDeltaBlock.headroomUsd - 5_000.0) <= 1e-6)

        val btcDeltaFit = QuantPaperEngine.evaluateClusterNetDeltaGuard(100_000.0, "SOLUSDT", "long", btcDeltaBlock.headroomUsd, cryptoPositions)
        assertTrue(btcDeltaFit.allowed)
        assertTrue(abs(btcDeltaFit.projectedNetDeltaUsd - 35_000.0) <= 1e-6)

        val btcSlip = QuantPaperEngine.computeScaledSlippage(
            symbol = "BTCUSDT",
            price = 50_000.0,
            side = "buy",
            spreadBps = 12.0,
            orderNotionalUsd = btcDeltaBlock.headroomUsd,
            rollingBarNotionalUsd = 100_000.0,
        )
        assertTrue(abs(btcSlip.effectiveSlippageBps - 12.5) <= 1e-6)
        assertTrue(abs(btcSlip.adjustedFillPrice!! - 50_062.5) <= 1e-6)

        val btcStressCap = QuantPaperEngine.computeScaledSlippage(
            symbol = "BTCUSDT",
            price = 50_000.0,
            side = "buy",
            spreadBps = 90.0,
            orderNotionalUsd = 40_000.0,
            rollingBarNotionalUsd = 100_000.0,
        )
        assertTrue(btcStressCap.capped)
        assertTrue(abs(btcStressCap.rawTotalSlippageBps - 86.5) <= 1e-6)
        assertTrue(abs(btcStressCap.effectiveSlippageBps - QuantPaperEngine.MAX_SCALED_SLIPPAGE_BPS) <= 1e-6)
        assertTrue(abs(btcStressCap.adjustedFillPrice!! - 50_250.0) <= 1e-6)

        // 3. Post-close FX-USD unified net-delta check + Gold 9/9 admission reopen
        val fxPositions = listOf(PortfolioExposurePosition("EURUSD", "long", 20_000.0))
        val fxUsdBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(100_000.0, "USDJPY", "short", 15_000.0, fxPositions)
        assertFalse(fxUsdBlock.allowed)
        assertEquals("FX_USD", fxUsdBlock.deltaCluster)
        assertTrue(abs(fxUsdBlock.projectedNetDeltaUsd + 35_000.0) <= 1e-6)

        val fxUsdHedge = QuantPaperEngine.evaluateClusterNetDeltaGuard(100_000.0, "USDJPY", "long", 10_000.0, fxPositions)
        assertTrue(fxUsdHedge.allowed)
        assertTrue(fxUsdHedge.isRiskReducing)
        assertTrue(abs(fxUsdHedge.projectedNetDeltaUsd + 10_000.0) <= 1e-6)

        val goldPostAdm = QuantPaperEngine.evaluatePreTradeAdmission(baseGold.copy(nowMs = friAfter, quoteTimestampMs = friAfter - 1_000L))
        assertTrue(goldPostAdm.allowed)
        assertEquals(9, goldPostAdm.evaluatedStages.size)
        assertTrue(abs(goldPostAdm.netRr - (2.87 / 1.13)) <= 1e-6)
    }

    @Test
    fun tifForcedDeleverageAndClusterRebalanceReplayMatchesWeb() {
        // Stage A: TIF routing (FOK reject, IOC partial cancel, GTC partial rest)
        val fokRej = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "FOK", requestedQty = 0.6, limitPrice = 50_000.0,
            barOpen = 50_500.0, barHigh = 50_800.0, barLow = 49_800.0, availableLiquidityQty = 0.4,
        )
        val iocPart = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "IOC", requestedQty = 0.6, limitPrice = 50_000.0,
            barOpen = 50_500.0, barHigh = 50_800.0, barLow = 49_800.0, availableLiquidityQty = 0.4,
        )
        val gtcPart = QuantPaperEngine.evaluateOrderFillAndTif(
            side = "buy", orderType = "limit", timeInForce = "GTC", requestedQty = 10.0, limitPrice = 3_000.0,
            barOpen = 3_050.0, barHigh = 3_100.0, barLow = 2_990.0, availableLiquidityQty = 6.0,
        )
        val preFillBtc = iocPart.filledQty * (iocPart.fillPrice ?: 0.0)
        val preFillEth = gtcPart.filledQty * (gtcPart.fillPrice ?: 0.0)
        assertEquals("REJECTED_FOK", fokRej.status)
        assertEquals(0.0, fokRej.filledQty)
        assertTrue(abs(fokRej.canceledQty - 0.6) <= 1e-6)
        assertEquals("PARTIAL_CANCELED", iocPart.status)
        assertTrue(abs(iocPart.filledQty - 0.4) <= 1e-6)
        assertTrue(abs(iocPart.canceledQty - 0.2) <= 1e-6)
        assertTrue(abs(preFillBtc - 20_000.0) <= 1e-6)
        assertEquals("PARTIAL_RESTING", gtcPart.status)
        assertTrue(abs(gtcPart.filledQty - 6.0) <= 1e-6)
        assertTrue(abs(gtcPart.restingQty - 4.0) <= 1e-6)
        assertTrue(abs(preFillEth - 18_000.0) <= 1e-6)

        val fillClusterBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 100_000.0, symbol = "SOLUSDT", side = "long", proposedNotionalUsd = 5_000.0,
            positions = listOf(
                PortfolioExposurePosition("BTCUSDT", "long", preFillBtc),
                PortfolioExposurePosition("ETHUSDT", "long", preFillEth),
            ),
        )
        assertFalse(fillClusterBlock.allowed)
        assertTrue(abs(fillClusterBlock.projectedNetDeltaUsd - 43_000.0) <= 1e-6)

        // Stage B: Forced-deleverage waterfall + trailing-DD floor check
        val book = listOf(
            DeleveragePositionInput("p1", "BTCUSDT", "long", 24_000.0, -1_800.0),
            DeleveragePositionInput("p2", "ETHUSDT", "long", 18_000.0, -600.0),
            DeleveragePositionInput("p3", "EURUSD", "short", 20_000.0, 150.0),
        )
        val delev = QuantPaperEngine.evaluateForcedDeleverageWaterfall(equity = 7_000.0, positions = book)
        assertEquals("DELEVERAGE_REQUIRED", delev.status)
        assertEquals("p1", delev.actions.joinToString(",") { it.positionId })
        assertEquals(2, delev.remainingPositionsCount)
        assertTrue(abs((delev.postDeleverageMarginRatioPct ?: 0.0) - 87.5) <= 1e-6)

        val ddOpen = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 20_000.0, maxLossAmount = 14_000.0,
            dailyLossLimitUsd = 14_000.0, equity = 7_000.0, dailyStartEquity = 20_000.0,
        )
        val ddBreach = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 20_000.0, maxLossAmount = 14_000.0,
            dailyLossLimitUsd = 14_000.0, equity = 5_900.0, dailyStartEquity = 20_000.0,
        )
        assertFalse(ddOpen.breached)
        assertTrue(ddOpen.allowNewEntries)
        assertTrue(abs(ddOpen.headroomUsd - 1_000.0) <= 1e-6)
        assertTrue(ddBreach.breached)
        assertFalse(ddBreach.allowNewEntries)
        assertTrue(ddBreach.allowReduceOnly)

        // Stage C: Post-deleverage cluster-delta rebalancing
        val surviving = listOf(
            PortfolioExposurePosition("ETHUSDT", "long", 18_000.0),
            PortfolioExposurePosition("EURUSD", "short", 20_000.0),
        )
        val preDelevSolBlock = QuantPaperEngine.evaluateClusterNetDeltaGuard(
            equity = 60_000.0, symbol = "SOLUSDT", side = "long", proposedNotionalUsd = 3_000.0,
            positions = book.map { PortfolioExposurePosition(it.symbol, it.side, it.notionalUsd) },
        )
        val postDelevSolFit = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "SOLUSDT", "long", 3_000.0, surviving)
        val postDelevSolOver = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "SOLUSDT", "long", 4_000.0, surviving)
        val postDelevEthHedge = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "ETHUSDT", "short", 5_000.0, surviving)
        val fxDeRisk = QuantPaperEngine.evaluateClusterNetDeltaGuard(60_000.0, "USDJPY", "short", 5_000.0, surviving)

        assertFalse(preDelevSolBlock.allowed)
        assertTrue(abs(preDelevSolBlock.headroomUsd) <= 1e-6)
        assertTrue(postDelevSolFit.allowed)
        assertTrue(abs(postDelevSolFit.projectedNetDeltaUsd - 21_000.0) <= 1e-6)
        assertFalse(postDelevSolOver.allowed)
        assertTrue(abs(postDelevSolOver.headroomUsd - 3_000.0) <= 1e-6)
        assertTrue(postDelevEthHedge.allowed)
        assertTrue(postDelevEthHedge.isRiskReducing)
        assertTrue(abs(postDelevEthHedge.projectedNetDeltaUsd - 13_000.0) <= 1e-6)
        assertTrue(fxDeRisk.allowed)
        assertTrue(fxDeRisk.isRiskReducing)
        assertEquals("FX_USD", fxDeRisk.deltaCluster)
        assertTrue(abs(fxDeRisk.projectedNetDeltaUsd - 15_000.0) <= 1e-6)
    }

    @Test
    fun trailingDdPyramidingAndPipSizingReplayMatchesWeb() {
        val btcBase = QuantPaperEngine.computeMultiCurrencyPipSizing("BINANCE:BTCUSDT", 100_000.0, 0.5, 50_000.0, 49_000.0)
        val jpyBase = QuantPaperEngine.computeMultiCurrencyPipSizing("USDJPY", 100_000.0, 0.5, 150.0, 149.25)
        val xauBase = QuantPaperEngine.computeMultiCurrencyPipSizing("OANDA:XAUUSD", 100_000.0, 0.5, 2_600.0, 2_580.0)
        assertTrue(btcBase.valid && abs(btcBase.positionNotionalUsd - 25_000.0) <= 1e-6)
        assertTrue(jpyBase.valid && abs(jpyBase.recommendedLots - 1.0) <= 1e-6)
        assertTrue(xauBase.valid && abs(xauBase.recommendedLots - 0.25) <= 1e-6 && abs(xauBase.verifiedRiskUsd - 500.0) <= 1e-6)

        val ddLock = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 100_000.0, maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0, equity = 112_000.0, dailyStartEquity = 100_000.0,
        )
        assertTrue(ddLock.floorLocked && abs(ddLock.maxFloor - 100_000.0) <= 1e-6 && abs(ddLock.headroomUsd - 12_000.0) <= 1e-6)

        val pyrLose = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 49_600.0, 49_000.0, 49_000.0, btcBase.positionNotionalUsd, 5_000.0)
        val pyrOk = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 51_500.0, 49_000.0, 50_000.0, btcBase.positionNotionalUsd, 12_500.0, existingScaleInLegs = 0)
        val pyrCap = QuantPaperEngine.evaluatePyramidingScaleInGuard("long", "long", 50_000.0, 51_500.0, 49_000.0, 50_000.0, btcBase.positionNotionalUsd, 15_000.0, existingScaleInLegs = 0)
        assertFalse(pyrLose.allowed)
        assertEquals("ANTI_MARTINGALE_LOSING_POSITION", pyrLose.reason)
        assertTrue(pyrOk.allowed && pyrOk.nextScaleInLeg == 1 && abs(pyrOk.unrealizedR - 1.5) <= 1e-6)
        assertFalse(pyrCap.allowed)
        assertEquals("PYRAMID_SIZE_CAP_EXCEEDED", pyrCap.reason)
        assertTrue(abs(pyrCap.recommendedAddNotionalUsd - 12_500.0) <= 1e-6)

        val ddHit = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial", initialBalance = 100_000.0, maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0, equity = 100_000.0, priorPeakEquity = ddLock.peakEquity,
            priorMaxFloor = ddLock.maxFloor, dailyStartEquity = 104_000.0,
        )
        assertTrue(ddHit.breached && ddHit.maxBreached && !ddHit.allowNewEntries && ddHit.allowReduceOnly)
        assertEquals("max-loss", ddHit.breachReason)
    }

    @Test
    fun walkForwardOcoEcmaAndConfidenceReplayMatchesWeb() {
        fun pairs(w: Double, l: Double, n: Int): List<Double> = buildList { repeat(n) { add(w); add(l) } }

        val wf = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = pairs(2.0, -1.0, 10),
            outOfSampleRMultiples = pairs(1.4, -1.0, 5),
        )
        assertEquals("OVERFIT_DECAY_TAPER", wf.reason)
        assertTrue(abs(wf.riskMultiplier - 0.5) <= 1e-6)

        val ecmaDown = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(104_000.0, 103_000.0, 102_000.0, 101_000.0, 99_000.0),
            windowTrades = 5,
            baseRiskMultiplier = wf.riskMultiplier,
        )
        assertEquals("BELOW_ECMA_TAPER", ecmaDown.regime)
        assertTrue(abs(ecmaDown.riskMultiplier - 0.25) <= 1e-6)

        val confTap = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.65,
            votes = listOf(
                AgentVoteInput("analyst", "long"),
                AgentVoteInput("regime", "long"),
                AgentVoteInput("mtf", "long"),
                AgentVoteInput("risk", "neutral"),
            ),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        val confBlk = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.72,
            votes = listOf(
                AgentVoteInput("analyst", "long"),
                AgentVoteInput("regime", "long"),
                AgentVoteInput("mtf", "short"),
                AgentVoteInput("risk", "short"),
            ),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        assertEquals("TAPERED_BAND", confTap.band)
        assertTrue(abs(ecmaDown.riskMultiplier * confTap.riskMultiplier - 0.15) <= 1e-6)
        assertEquals("BELOW_MIN_BLOCK", confBlk.band)
        assertFalse(confBlk.allowAutoEntry)

        val brkOk = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 50_000.0, 1.0, 51_000.0, 49_500.0)
        val slWiden = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 49_200.0, 52_000.0)
        val slTighten = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 50_040.0, 52_000.0)
        val tp1Part = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 51_000.0, 1.0, 51_000.0, 49_500.0, triggeredLeg = "tp", triggeredFillQty = 0.5)
        val tp2Full = QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 52_000.0, 0.5, 52_000.0, 50_040.0, triggeredLeg = "tp", triggeredFillQty = 0.5)
        val ecmaRec = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(99_000.0, 100_000.0, 100_500.0, 101_000.0, 102_000.0),
            windowTrades = 5,
            priorBelowMa = true,
        )

        assertTrue(brkOk.valid && abs((brkOk.rewardToRisk ?: 0.0) - 2.0) <= 1e-6)
        assertFalse(slWiden.allowed)
        assertEquals("STOP_WIDENING_FORBIDDEN", slWiden.reason)
        assertTrue(slTighten.allowed && abs(slTighten.improvementUsdPerUnit - 540.0) <= 1e-6)
        assertFalse(tp1Part.shouldCancelSibling)
        assertTrue(abs(tp1Part.siblingNextQty - 0.5) <= 1e-6)
        assertTrue(tp2Full.shouldCancelSibling && abs(tp2Full.siblingNextQty) <= 1e-6)
        assertEquals("RECLAIMED_NORMAL", ecmaRec.regime)
        assertTrue(ecmaRec.reclaimed && abs(ecmaRec.riskMultiplier - 1.0) <= 1e-6)
    }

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
