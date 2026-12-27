package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PostLossRecoveryGuardParityTest {

    @Test
    fun postLossCooldownRecoveryRampAndUtcResetMatchWeb() {
        val dayStart = 20_000L * 86_400_000L
        val prevDayLosses = listOf(
            ClosedTradeOutcome(dayStart - 600_000L, -100.0),
            ClosedTradeOutcome(dayStart - 300_000L, -100.0),
            ClosedTradeOutcome(dayStart - 60_000L, -100.0),
        )

        // Prior UTC day losses reset cleanly at 00:00 UTC
        val utcReset = QuantRiskGuards.evaluatePostLossRecoveryGuard(prevDayLosses, dayStart + 60_000L)
        assertTrue(utcReset.allowed)
        assertEquals("NORMAL", utcReset.mode)
        assertEquals(0, utcReset.consecutiveLosses)
        assertTrue(abs(utcReset.riskMultiplier - 1.0) <= 1e-6)
        assertEquals(20_000L, utcReset.utcDayIndex)

        // Unsorted 3 consecutive losses + neutral breakeven -> 30m cooldown blocked
        val t1 = dayStart + 600_000L
        val t2 = dayStart + 900_000L
        val t3 = dayStart + 1_200_000L
        val tBe = dayStart + 1_260_000L
        val threeLosses = listOf(
            ClosedTradeOutcome(t3, -120.0),
            ClosedTradeOutcome(t1, -80.0),
            ClosedTradeOutcome(tBe, 0.0),
            ClosedTradeOutcome(t2, -90.0),
        )
        val inCooldown = QuantRiskGuards.evaluatePostLossRecoveryGuard(threeLosses, t3 + 600_000L)
        assertFalse(inCooldown.allowed)
        assertEquals("POST_LOSS_STREAK_COOLDOWN", inCooldown.reason)
        assertEquals("COOLDOWN", inCooldown.mode)
        assertEquals(3, inCooldown.consecutiveLosses)
        assertTrue(inCooldown.inCooldown)
        assertTrue(inCooldown.inRecoveryRamp)
        assertEquals(1_200_000L, inCooldown.cooldownRemainingMs)
        assertTrue(abs(inCooldown.riskMultiplier - 0.0) <= 1e-6)

        // Reduce-only exit stays exempted during cooldown
        val reduceExempt = QuantRiskGuards.evaluatePostLossRecoveryGuard(threeLosses, t3 + 600_000L, isReduceOnly = true)
        assertTrue(reduceExempt.allowed)
        assertNull(reduceExempt.reason)
        assertEquals("REDUCE_ONLY_EXEMPT", reduceExempt.mode)
        assertTrue(reduceExempt.exemptedReduceOnly)
        assertTrue(reduceExempt.inCooldown)
        assertTrue(abs(reduceExempt.riskMultiplier - 1.0) <= 1e-6)

        // After 30m cooldown expires, 0.5x recovery sizing ramp stays active until 1 win
        val recoveryRamp = QuantRiskGuards.evaluatePostLossRecoveryGuard(threeLosses, t3 + 1_800_000L)
        assertTrue(recoveryRamp.allowed)
        assertNull(recoveryRamp.reason)
        assertEquals("RECOVERY_RAMP", recoveryRamp.mode)
        assertFalse(recoveryRamp.inCooldown)
        assertTrue(recoveryRamp.inRecoveryRamp)
        assertEquals(0L, recoveryRamp.cooldownRemainingMs)
        assertTrue(abs(recoveryRamp.riskMultiplier - 0.5) <= 1e-6)

        // 1 winning trade exits recovery ramp back to 1.0x NORMAL
        val afterWin = QuantRiskGuards.evaluatePostLossRecoveryGuard(
            threeLosses + ClosedTradeOutcome(t3 + 1_900_000L, 150.0),
            t3 + 2_000_000L,
        )
        assertTrue(afterWin.allowed)
        assertEquals("NORMAL", afterWin.mode)
        assertEquals(0, afterWin.consecutiveLosses)
        assertFalse(afterWin.inRecoveryRamp)
        assertTrue(abs(afterWin.riskMultiplier - 1.0) <= 1e-6)
    }
}
