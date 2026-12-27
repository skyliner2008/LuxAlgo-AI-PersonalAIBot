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
}
