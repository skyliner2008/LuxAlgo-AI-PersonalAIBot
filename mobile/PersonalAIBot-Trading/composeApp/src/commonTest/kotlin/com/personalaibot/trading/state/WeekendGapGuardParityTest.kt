package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class WeekendGapGuardParityTest {

    @Test
    fun weekendGapGuardMatchesWebParityVectors() {
        val min = 60_000L
        val fri1930 = 1_784_316_600_000L // 2026-07-17T19:30:00Z (Fri)
        val sun2215 = 1_784_499_300_000L // 2026-07-19T22:15:00Z (Sun)
        val fri1929 = fri1930 - min
        val fri2000 = fri1930 + 30L * min
        val fri2030 = fri1930 + 60L * min
        val sat1200 = fri2030 + 15L * 60L * min + 30L * min // 2026-07-18T12:00:00Z (Sat)
        val sun2214 = sun2215 - min

        val fxOpen = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = fri1929, symbol = "EUR/USD", baseRiskMultiplier = 0.8),
        )
        assertTrue(fxOpen.allowed)
        assertEquals("CLEAR_FULL", fxOpen.band)
        assertEquals("fx", fxOpen.assetClass)
        assertTrue(abs(fxOpen.riskMultiplier - 0.8) <= 1e-6)

        val fxTapStart = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = fri1930, symbol = "EUR/USD"),
        )
        assertTrue(fxTapStart.allowed)
        assertEquals("PRE_CLOSE_TAPER_HALF", fxTapStart.band)
        assertEquals("WEEKEND_PRE_CLOSE_TAPER", fxTapStart.reason)
        assertTrue(abs(fxTapStart.minutesUntilTransition - 60.0) <= 1e-6)
        assertEquals(0.5, fxTapStart.scaleFactor)

        val xauTapMid = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = fri2000, symbol = "OANDA:XAUUSD", baseRiskMultiplier = 0.8),
        )
        assertTrue(xauTapMid.allowed)
        assertEquals("PRE_CLOSE_TAPER_HALF", xauTapMid.band)
        assertEquals("metals", xauTapMid.assetClass)
        assertTrue(abs(xauTapMid.minutesUntilTransition - 30.0) <= 1e-6)
        assertTrue(abs(xauTapMid.riskMultiplier - 0.4) <= 1e-6)

        val fxBlkStart = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = fri2030, symbol = "EURUSD"),
        )
        assertFalse(fxBlkStart.allowed)
        assertEquals("WEEKEND_BLOCKED", fxBlkStart.band)
        assertEquals("WEEKEND_MARKET_CLOSED", fxBlkStart.reason)
        assertEquals(sun2215, fxBlkStart.reopensAtMs)
        assertTrue(abs(fxBlkStart.minutesUntilTransition - 2_985.0) <= 1e-6)

        val eqSat = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = sat1200, symbol = "NASDAQ:AAPL"),
        )
        assertFalse(eqSat.allowed)
        assertEquals("WEEKEND_BLOCKED", eqSat.band)
        assertEquals("equity", eqSat.assetClass)
        assertEquals(sun2215, eqSat.reopensAtMs)
        assertTrue(abs(eqSat.minutesUntilTransition - 2_055.0) <= 1e-6)

        val fxSunPre = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = sun2214, symbol = "EUR/USD"),
        )
        assertFalse(fxSunPre.allowed)
        assertEquals("WEEKEND_BLOCKED", fxSunPre.band)
        assertTrue(abs(fxSunPre.minutesUntilTransition - 1.0) <= 1e-6)

        val fxReopen = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = sun2215, symbol = "EUR/USD"),
        )
        assertTrue(fxReopen.allowed)
        assertEquals("CLEAR_FULL", fxReopen.band)
        assertEquals(0, fxReopen.utcDayOfWeek)

        val btcSat = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = sat1200, symbol = "BINANCE:BTCUSDT", baseRiskMultiplier = 0.8),
        )
        assertTrue(btcSat.allowed)
        assertEquals("CRYPTO_24_7_CLEAR", btcSat.band)
        assertEquals("crypto", btcSat.assetClass)
        assertTrue(abs(btcSat.riskMultiplier - 0.8) <= 1e-6)

        val capNoUp = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = fri2000, symbol = "OANDA:XAUUSD", taperScale = 1.8),
        )
        assertTrue(capNoUp.allowed)
        assertEquals("PRE_CLOSE_TAPER_HALF", capNoUp.band)
        assertEquals(1.0, capNoUp.scaleFactor)

        val invNeg = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = -1_000L, symbol = "BINANCE:BTCUSDT"),
        )
        assertFalse(invNeg.allowed)
        assertEquals("INVALID_WEEKEND_INPUT", invNeg.band)
        assertEquals("INVALID_WEEKEND_TIMESTAMP", invNeg.reason)

        val reduceEx = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = -1L, symbol = "EUR/USD", isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantWeekendGapGuard.evaluateWeekendGapGuard(
            WeekendGapInput(nowMs = sat1200, symbol = "OANDA:XAUUSD", isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
