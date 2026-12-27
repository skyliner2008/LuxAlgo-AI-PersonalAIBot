package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class IntradayHwmThrottleParityTest {

    private fun assertNear(expected: Double, actual: Double, tol: Double = 1e-6, label: String = "") {
        assertTrue(actual.isFinite(), "$label must be finite, got $actual")
        assertTrue(abs(expected - actual) <= tol, "$label expected=$expected actual=$actual")
    }

    @Test
    fun intradayHwmRatchetsUpAndHalvesRiskAtFiftyPercentDailyLimit() {
        // 2026-12-27T00:00:00Z = 1798329600000L
        val day0Start = 1_798_329_600_000L
        val day0Mid = day0Start + 6L * 3_600_000L

        val rally = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 102_000.0,
            intradayHighWaterMark = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = day0Start,
            nowMs = day0Mid,
        )
        assertEquals("normal", rally.mode)
        assertFalse(rally.throttled)
        assertNear(102_000.0, rally.effectiveIntradayHwm, label = "rallyHwm")
        assertNear(1.0, rally.riskMultiplier, label = "rallyMult")

        val below50 = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 99_600.0,
            intradayHighWaterMark = 102_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = day0Start,
            nowMs = day0Mid,
        )
        assertEquals("normal", below50.mode)
        assertNear(48.0, below50.drawdownPctOfDailyLimit, label = "below50Pct")
        assertNear(1.0, below50.effectiveRiskPerTradePct, label = "below50Risk")

        val at50 = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 99_500.0,
            intradayHighWaterMark = 102_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = day0Start,
            nowMs = day0Mid,
        )
        assertEquals("throttled", at50.mode)
        assertTrue(at50.throttled)
        assertFalse(at50.locked)
        assertNear(2_500.0, at50.intradayDrawdownUsd, label = "at50Dd")
        assertNear(0.5, at50.riskMultiplier, label = "at50Mult")
        assertNear(0.5, at50.effectiveRiskPerTradePct, label = "at50Risk")
    }

    @Test
    fun fullDailyLimitLocksRiskAndNextUtcSessionResetsCleanly() {
        val day0Start = 1_798_329_600_000L
        val day0Mid = day0Start + 6L * 3_600_000L
        val day1Open = day0Start + QuantPaperEngine.MS_PER_UTC_DAY

        val at100 = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 97_000.0,
            intradayHighWaterMark = 102_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = day0Start,
            nowMs = day0Mid,
        )
        assertEquals("locked", at100.mode)
        assertTrue(at100.throttled)
        assertTrue(at100.locked)
        assertNear(0.0, at100.riskMultiplier, label = "at100Mult")
        assertNear(0.0, at100.effectiveRiskPerTradePct, label = "at100Risk")

        val nextUtc = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 99_500.0,
            intradayHighWaterMark = 102_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = day0Start,
            nowMs = day1Open,
        )
        assertTrue(nextUtc.sessionReset)
        assertEquals("normal", nextUtc.mode)
        assertFalse(nextUtc.throttled)
        assertFalse(nextUtc.locked)
        assertNear(99_500.0, nextUtc.effectiveIntradayHwm, label = "resetHwm")
        assertNear(0.0, nextUtc.intradayDrawdownUsd, label = "resetDd")
        assertNear(1.0, nextUtc.riskMultiplier, label = "resetMult")
        assertNear(1.0, nextUtc.effectiveRiskPerTradePct, label = "resetRisk")
    }
}
