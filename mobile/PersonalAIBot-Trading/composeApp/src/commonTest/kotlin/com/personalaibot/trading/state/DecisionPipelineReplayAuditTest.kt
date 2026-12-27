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
}
