package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TrailingDrawdownGuardParityTest {

    @Test
    fun trailingHwmModesLockBreachAndUtcResetMatchWeb() {
        val day0 = 20_000L * 86_400_000L
        val day1 = day0 + 86_400_000L + 60_000L

        val staticRes = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "static-initial",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 115_000.0,
            dailyStartEquity = 100_000.0,
            sessionStartMs = day0,
            nowMs = day0 + 3_600_000L,
        )
        assertTrue(abs(staticRes.maxFloor - 90_000.0) <= 1e-6)
        assertTrue(abs(staticRes.peakEquity - 100_000.0) <= 1e-6)
        assertNull(staticRes.lockCap)
        assertFalse(staticRes.floorLocked)
        assertTrue(abs(staticRes.headroomUsd - 20_000.0) <= 1e-6)

        val lockStep = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 112_000.0,
            dailyStartEquity = 100_000.0,
            sessionStartMs = day0,
            nowMs = day0 + 3_600_000L,
            lockOffsetAmount = 100.0,
        )
        assertTrue(abs(lockStep.peakEquity - 112_000.0) <= 1e-6)
        assertTrue(abs(lockStep.maxFloor - 100_100.0) <= 1e-6)
        assertTrue(lockStep.floorLocked)
        assertTrue(abs(lockStep.headroomUsd - 11_900.0) <= 1e-6)

        val lockPullback = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-locks-at-initial",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 100_100.0,
            priorPeakEquity = lockStep.peakEquity,
            priorMaxFloor = lockStep.maxFloor,
            dailyStartEquity = 105_100.0,
            sessionStartMs = day0,
            nowMs = day0 + 7_200_000L,
            lockOffsetAmount = 100.0,
        )
        assertTrue(lockPullback.breached)
        assertTrue(lockPullback.dailyBreached)
        assertTrue(lockPullback.maxBreached)
        assertEquals("daily-loss", lockPullback.breachReason)
        assertFalse(lockPullback.allowNewEntries)
        assertTrue(lockPullback.allowReduceOnly)

        val maxHigher = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-intraday-unrealized",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 101_000.0,
            priorPeakEquity = 114_000.0,
            priorMaxFloor = 104_000.0,
            dailyStartEquity = 108_000.0,
            sessionStartMs = day0,
            nowMs = day0 + 7_200_000L,
        )
        assertTrue(maxHigher.breached)
        assertEquals("max-loss", maxHigher.breachReason)
        assertNull(maxHigher.lockCap)
        assertFalse(maxHigher.floorLocked)

        val eodHold = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-realized-eod",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 111_000.0,
            priorPeakEquity = 100_000.0,
            dailyStartEquity = 100_000.0,
            sessionStartMs = day0,
            nowMs = day0 + 3_600_000L,
            eodLocksAtInitial = true,
        )
        assertTrue(abs(eodHold.maxFloor - 90_000.0) <= 1e-6)
        assertFalse(eodHold.dayResetOccurred)
        assertFalse(eodHold.floorLocked)

        val eodRoll = QuantPaperEngine.evaluateTrailingDrawdownFloor(
            mode = "trailing-realized-eod",
            initialBalance = 100_000.0,
            maxLossAmount = 10_000.0,
            dailyLossLimitUsd = 5_000.0,
            equity = 109_000.0,
            priorPeakEquity = eodHold.peakEquity,
            priorMaxFloor = eodHold.maxFloor,
            dailyStartEquity = 100_000.0,
            priorDayCloseEquity = 111_000.0,
            sessionStartMs = day0,
            nowMs = day1,
            eodLocksAtInitial = true,
        )
        assertTrue(eodRoll.dayResetOccurred)
        assertTrue(abs(eodRoll.peakEquity - 111_000.0) <= 1e-6)
        assertTrue(abs(eodRoll.maxFloor - 100_000.0) <= 1e-6)
        assertTrue(eodRoll.floorLocked)
        assertTrue(abs((eodRoll.dailyFloor ?: 0.0) - 106_000.0) <= 1e-6)
        assertTrue(abs(eodRoll.headroomUsd - 3_000.0) <= 1e-6)
        assertEquals(day0 + 86_400_000L, eodRoll.nextSessionStartMs)
    }
}
