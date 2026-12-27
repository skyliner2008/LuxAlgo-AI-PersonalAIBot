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
}
