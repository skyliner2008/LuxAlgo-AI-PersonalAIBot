package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LossStreakRecoveryGuardParityTest {

    @Test
    fun lossStreakRecoveryMatchesWebParityVectors() {
        val t0 = 1_784_152_320_000L
        val min = 60_000L
        val hr = 60L * min

        val clearEmpty = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = emptyList(), nowMs = t0, baseRiskMultiplier = 0.8),
        )
        assertTrue(clearEmpty.allowed)
        assertEquals("CLEAR_FULL", clearEmpty.band)
        assertEquals(0, clearEmpty.consecutiveLosses)
        assertTrue(abs(clearEmpty.riskMultiplier - 0.8) <= 1e-6)

        val clear2 = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(50.0, -10.0, -20.0), nowMs = t0),
        )
        assertTrue(clear2.allowed)
        assertEquals("CLEAR_FULL", clear2.band)
        assertEquals(2, clear2.consecutiveLosses)
        assertEquals(1.0, clear2.scaleFactor)

        val taper3 = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(50.0, -10.0, 0.0, -20.0, -5.0), nowMs = t0, baseRiskMultiplier = 0.8),
        )
        assertTrue(taper3.allowed)
        assertEquals("STREAK_TAPER_HALF", taper3.band)
        assertEquals("LOSS_STREAK_TAPERED", taper3.reason)
        assertEquals(3, taper3.consecutiveLosses)
        assertEquals(1, taper3.breakevensSkipped)
        assertEquals(0.5, taper3.scaleFactor)
        assertTrue(abs(taper3.riskMultiplier - 0.4) <= 1e-6)

        val taper4 = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(10.0, -1.0, -2.0, -3.0, -4.0), nowMs = t0),
        )
        assertTrue(taper4.allowed)
        assertEquals("STREAK_TAPER_HALF", taper4.band)
        assertEquals(4, taper4.consecutiveLosses)
        assertEquals(0.5, taper4.scaleFactor)

        val coolActive = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0),
                nowMs = t0,
                lastLossTimestampMs = t0 - hr,
            ),
        )
        assertFalse(coolActive.allowed)
        assertEquals("COOLDOWN_BLOCKED", coolActive.band)
        assertEquals("LOSS_STREAK_COOLDOWN_ACTIVE", coolActive.reason)
        assertTrue(coolActive.cooldownActive)
        assertFalse(coolActive.inRecoveryRamp)
        assertEquals(3L * hr, coolActive.cooldownRemainingMs)
        assertEquals(0.0, coolActive.riskMultiplier)

        val coolNoTs = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0), nowMs = t0),
        )
        assertFalse(coolNoTs.allowed)
        assertEquals("COOLDOWN_BLOCKED", coolNoTs.band)
        assertNull(coolNoTs.cooldownEndsAtMs)
        assertEquals(4L * hr, coolNoTs.cooldownRemainingMs)

        val recoveryExact = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0),
                nowMs = t0,
                lastLossTimestampMs = t0 - 4L * hr,
                baseRiskMultiplier = 0.8,
            ),
        )
        assertTrue(recoveryExact.allowed)
        assertEquals("RECOVERY_RAMP_HALF", recoveryExact.band)
        assertEquals("LOSS_STREAK_RECOVERY_RAMP", recoveryExact.reason)
        assertFalse(recoveryExact.cooldownActive)
        assertTrue(recoveryExact.inRecoveryRamp)
        assertEquals(0L, recoveryExact.cooldownRemainingMs)
        assertEquals(0.5, recoveryExact.scaleFactor)
        assertTrue(abs(recoveryExact.riskMultiplier - 0.4) <= 1e-6)

        val recoveryBeSticky = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0, 0.0),
                nowMs = t0,
                lastLossTimestampMs = t0 - 5L * hr,
            ),
        )
        assertTrue(recoveryBeSticky.allowed)
        assertEquals("RECOVERY_RAMP_HALF", recoveryBeSticky.band)
        assertEquals(5, recoveryBeSticky.consecutiveLosses)
        assertEquals(1, recoveryBeSticky.breakevensSkipped)
        assertTrue(recoveryBeSticky.inRecoveryRamp)

        val winResets = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0, 12.5),
                nowMs = t0,
                lastLossTimestampMs = t0 - 5L * hr,
            ),
        )
        assertTrue(winResets.allowed)
        assertEquals("CLEAR_FULL", winResets.band)
        assertEquals(0, winResets.consecutiveLosses)
        assertFalse(winResets.inRecoveryRamp)
        assertEquals(1.0, winResets.scaleFactor)

        val newLossRecools = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0, -6.0),
                nowMs = t0,
                lastLossTimestampMs = t0 - 10L * min,
            ),
        )
        assertFalse(newLossRecools.allowed)
        assertEquals("COOLDOWN_BLOCKED", newLossRecools.band)
        assertEquals(6, newLossRecools.consecutiveLosses)
        assertEquals(230L * min, newLossRecools.cooldownRemainingMs)

        val capNoUp = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(10.0, -1.0, -2.0, -3.0), nowMs = t0, taperScale = 1.8),
        )
        assertTrue(capNoUp.allowed)
        assertEquals("STREAK_TAPER_HALF", capNoUp.band)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invPnl = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(10.0, Double.NaN), nowMs = t0),
        )
        assertFalse(invPnl.allowed)
        assertEquals("INVALID_LOSS_STREAK_INPUT", invPnl.band)
        assertEquals("INVALID_LOSS_STREAK_PARAMS", invPnl.reason)

        val invFutureTs = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0), nowMs = t0, lastLossTimestampMs = t0 + 1_000L),
        )
        assertFalse(invFutureTs.allowed)
        assertEquals("INVALID_LOSS_STREAK_INPUT", invFutureTs.band)

        val invNow = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = emptyList(), nowMs = -5L),
        )
        assertFalse(invNow.allowed)
        assertEquals("INVALID_LOSS_STREAK_INPUT", invNow.band)

        val reduceEx = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(closedTradePnls = listOf(Double.NaN), nowMs = -1L, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
            LossStreakInput(
                closedTradePnls = listOf(-1.0, -2.0, -3.0, -4.0, -5.0),
                nowMs = t0,
                lastLossTimestampMs = t0 - 1_000L,
                isStopExit = true,
            ),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
