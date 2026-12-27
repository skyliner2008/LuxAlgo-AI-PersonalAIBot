package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionBlackoutGuardParityTest {

    @Test
    fun newsBlackoutAndFxRolloverMatchWeb() {
        val fomcMs = 1_798_048_800_000L // 2026-12-23T18:00:00Z
        val events = listOf(fomcMs)

        val exactStart = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs - 900_000L, events)
        assertFalse(exactStart.allowed)
        assertEquals("NEWS_BLACKOUT_WINDOW", exactStart.reason)
        assertEquals(1_800_000L, exactStart.remainingBlackoutMs)

        val beforeStart = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs - 900_001L, events)
        assertTrue(beforeStart.allowed)
        assertNull(beforeStart.reason)

        val insideAfter = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 300_000L, events)
        assertFalse(insideAfter.allowed)
        assertEquals(600_000L, insideAfter.remainingBlackoutMs)

        val reduceExempt = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 300_000L, events, isReduceOnly = true)
        assertTrue(reduceExempt.allowed)
        assertTrue(reduceExempt.exemptedReduceOnly)
        assertTrue(reduceExempt.inNewsBlackout)

        val afterEnd = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fomcMs + 900_001L, events)
        assertTrue(afterEnd.allowed)

        // FX 21:55-22:05 UTC rollover exclusion
        val fxRollMs = 1_798_063_080_000L // 2026-12-23T21:58:00Z
        val fxBlocked = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxRollMs)
        assertFalse(fxBlocked.allowed)
        assertEquals("FX_ROLLOVER_BLACKOUT", fxBlocked.reason)
        assertEquals(420_000L, fxBlocked.remainingBlackoutMs)

        val btc247 = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", fxRollMs)
        assertTrue(btc247.allowed)

        val fxReduce = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxRollMs, isReduceOnly = true)
        assertTrue(fxReduce.allowed)
        assertTrue(fxReduce.exemptedReduceOnly)
        assertTrue(fxReduce.inFxRollover)

        val fxAfterMs = 1_798_063_501_000L // 2026-12-23T22:05:01Z
        assertTrue(QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", fxAfterMs).allowed)
    }

    @Test
    fun dailyTradeCapAndProfitTargetLockMatchWeb() {
        val dayStart = 20_000L * 86_400_000L
        val prevDayEnd = dayStart - 1_000L
        val nowMs = dayStart + 3_600_000L
        val elevenToday = (0 until 11).map { dayStart + it * 60_000L } + listOf(prevDayEnd - 5_000L, prevDayEnd)
        val okEleven = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(101_000.0, 100_000.0, elevenToday, nowMs)
        assertTrue(okEleven.allowed)
        assertEquals(11, okEleven.tradesToday)
        assertEquals(1, okEleven.remainingTrades)
        assertEquals(20_000L, okEleven.utcDayIndex)
        assertTrue(kotlin.math.abs(okEleven.dailyReturnPct - 1.0) <= 1e-6)

        val twelveToday = elevenToday + (dayStart + 11 * 60_000L)
        val capHit = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(101_000.0, 100_000.0, twelveToday, nowMs)
        assertFalse(capHit.allowed)
        assertEquals("DAILY_MAX_TRADES_REACHED", capHit.reason)
        assertEquals(0, capHit.remainingTrades)

        val capReduce = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(101_000.0, 100_000.0, twelveToday, nowMs, isReduceOnly = true)
        assertTrue(capReduce.allowed)
        assertTrue(capReduce.exemptedReduceOnly)

        val profitLock = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(103_000.0, 100_000.0, listOf(nowMs - 60_000L), nowMs)
        assertFalse(profitLock.allowed)
        assertEquals("DAILY_PROFIT_TARGET_LOCKED", profitLock.reason)
        assertTrue(kotlin.math.abs(profitLock.dailyReturnPct - 3.0) <= 1e-6)

        val profitOptOut = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(103_000.0, 100_000.0, listOf(nowMs - 60_000L), nowMs, profitTargetPct = null)
        assertTrue(profitOptOut.allowed)

        val profitReduce = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(103_000.0, 100_000.0, listOf(nowMs - 60_000L), nowMs, isReduceOnly = true)
        assertTrue(profitReduce.allowed)
        assertTrue(profitReduce.exemptedReduceOnly)

        val nextDay = QuantPaperEngine.evaluateDailyTradeCapAndProfitLock(100_000.0, 100_000.0, twelveToday, dayStart + 86_400_000L + 1_000L)
        assertTrue(nextDay.allowed)
        assertEquals(0, nextDay.tradesToday)
        assertEquals(12, nextDay.remainingTrades)
        assertEquals(20_001L, nextDay.utcDayIndex)
    }

    @Test
    fun fridayPreCloseWeekendGapGuardMatchesWeb() {
        val thuNightMs = 1_797_541_200_000L      // 2026-12-17T21:00:00Z (Thu)
        val friBeforeMs = 1_797_626_699_999L     // 2026-12-18T20:44:59.999Z (Fri)
        val friStartMs = 1_797_626_700_000L      // 2026-12-18T20:45:00.000Z (Fri)
        val friMidMs = 1_797_627_600_000L        // 2026-12-18T21:00:00.000Z (Fri)
        val friOverlapMs = 1_797_631_080_000L    // 2026-12-18T21:58:00.000Z (Fri)
        val friEndMs = 1_797_631_200_000L        // 2026-12-18T22:00:00.000Z (Fri)
        val friAfterMs = 1_797_631_200_001L      // 2026-12-18T22:00:00.001Z (Fri)

        assertFalse(QuantPaperEngine.isInFridayPreCloseWindow(thuNightMs))
        assertFalse(QuantPaperEngine.isInFridayPreCloseWindow(friBeforeMs))
        assertTrue(QuantPaperEngine.isInFridayPreCloseWindow(friStartMs))
        assertTrue(QuantPaperEngine.isInFridayPreCloseWindow(friEndMs))
        assertFalse(QuantPaperEngine.isInFridayPreCloseWindow(friAfterMs))

        val thuFx = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", thuNightMs)
        assertTrue(thuFx.allowed)
        assertFalse(thuFx.inFridayPreClose)

        val beforeFx = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", friBeforeMs)
        assertTrue(beforeFx.allowed)
        assertFalse(beforeFx.inFridayPreClose)

        val fxStart = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", friStartMs)
        assertFalse(fxStart.allowed)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", fxStart.reason)
        assertTrue(fxStart.inFridayPreClose)
        assertEquals(4_500_000L, fxStart.remainingBlackoutMs)

        val goldStart = QuantPaperEngine.evaluateSessionBlackoutGuard("XAUUSD", friStartMs)
        assertFalse(goldStart.allowed)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", goldStart.reason)
        assertEquals("metals", goldStart.assetClass)
        assertEquals(4_500_000L, goldStart.remainingBlackoutMs)

        val eqStart = QuantPaperEngine.evaluateSessionBlackoutGuard("AAPL", friStartMs)
        assertFalse(eqStart.allowed)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", eqStart.reason)
        assertEquals("equity", eqStart.assetClass)
        assertEquals(4_500_000L, eqStart.remainingBlackoutMs)

        val btcFri = QuantPaperEngine.evaluateSessionBlackoutGuard("BTCUSDT", friMidMs)
        assertTrue(btcFri.allowed)
        assertFalse(btcFri.inFridayPreClose)

        val goldReduce = QuantPaperEngine.evaluateSessionBlackoutGuard("XAUUSD", friMidMs, isReduceOnly = true)
        assertTrue(goldReduce.allowed)
        assertTrue(goldReduce.exemptedReduceOnly)
        assertTrue(goldReduce.inFridayPreClose)

        // Friday 21:58Z overlap: FX reports longer rollover window (22:05Z), metals reports weekend-gap (22:00Z).
        val fxOverlap = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", friOverlapMs)
        assertFalse(fxOverlap.allowed)
        assertEquals("FX_ROLLOVER_BLACKOUT", fxOverlap.reason)
        assertTrue(fxOverlap.inFxRollover)
        assertTrue(fxOverlap.inFridayPreClose)
        assertEquals(420_000L, fxOverlap.remainingBlackoutMs)

        val goldOverlap = QuantPaperEngine.evaluateSessionBlackoutGuard("XAUUSD", friOverlapMs)
        assertFalse(goldOverlap.allowed)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", goldOverlap.reason)
        assertEquals(120_000L, goldOverlap.remainingBlackoutMs)

        val goldEnd = QuantPaperEngine.evaluateSessionBlackoutGuard("XAUUSD", friEndMs)
        assertFalse(goldEnd.allowed)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", goldEnd.reason)
        assertEquals(0L, goldEnd.remainingBlackoutMs)

        val goldAfter = QuantPaperEngine.evaluateSessionBlackoutGuard("XAUUSD", friAfterMs)
        assertTrue(goldAfter.allowed)
        assertFalse(goldAfter.inFridayPreClose)

        val fxAfter = QuantPaperEngine.evaluateSessionBlackoutGuard("EURUSD", friAfterMs)
        assertFalse(fxAfter.allowed)
        assertEquals("FX_ROLLOVER_BLACKOUT", fxAfter.reason)

        val admGold = QuantPaperEngine.evaluatePreTradeAdmission(
            PreTradeAdmissionInput(
                symbol = "XAUUSD",
                side = "long",
                timeframe = "15m",
                entryPrice = 2_600.0,
                stopLossPrice = 2_580.0,
                takeProfitPrice = 2_660.0,
                proposedNotionalUsd = 10_000.0,
                equity = 100_000.0,
                dailyStartEquity = 100_000.0,
                intradayHighWaterMark = 100_000.0,
                baseRiskPerTradePct = 1.0,
                sessionStartMs = friMidMs - 3_600_000L,
                nowMs = friMidMs,
                quoteTimestampMs = friMidMs - 1_000L,
            ),
        )
        assertFalse(admGold.allowed)
        assertEquals("SESSION_BLACKOUT", admGold.rejectedStage)
        assertEquals("FRIDAY_WEEKEND_GAP_GUARD", admGold.reason)
    }
}
