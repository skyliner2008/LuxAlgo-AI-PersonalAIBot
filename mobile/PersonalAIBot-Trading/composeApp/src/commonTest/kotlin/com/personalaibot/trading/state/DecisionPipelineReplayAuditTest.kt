package com.personalaibot.trading.state

import com.personalaibot.trading.memory.ArchivalFactRow
import com.personalaibot.trading.memory.MemoryCurationHelper
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Unified 3-session deterministic replay regression audit matching Web Chaos Check 29
 * across all core pre-trade guards, carry, time-stop, HWM throttle, and 5-layer memory.
 */
class DecisionPipelineReplayAuditTest {

    @Test
    fun threeSessionPipelineAndMemoryReplayMatchWebTo1e6() {
        val near = { a: Double, b: Double -> abs(a - b) <= 1e-6 }
        val s1Start = 1_797_976_740_000L // 2026-12-22T21:59:00Z (Tue)
        val s1After = 1_797_983_940_000L // 2026-12-22T23:59:00Z
        val s2Start = 1_798_041_600_000L // 2026-12-23T16:00:00Z (Wed)
        val s2Mid = 1_798_063_200_000L   // 2026-12-23T22:00:00Z (Wed rollover)
        val s3NextDay = 1_798_128_000_000L // 2026-12-24T16:00:00Z (Thu reset)
        val dayMs = 86_400_000L

        // Session 1: Stale-quote + Spread-cap + 2-bar hysteresis + Precision + Margin admission
        val stale = QuantPaperEngine.evaluateQuoteFreshnessGuard(
            timeframe = "15m",
            quoteTimestampMs = s1Start - 301_000L,
            nowMs = s1Start,
        )
        assertFalse(stale.allowed)
        assertEquals("STALE_QUOTE_REJECTED", stale.reason)

        val spread = QuantPaperEngine.evaluateSpreadAndGapGuard(
            symbol = "BTCUSDT",
            bid = 49_900.0,
            ask = 50_050.0,
        )
        assertFalse(spread.allowed)
        assertEquals("EXCESSIVE_SPREAD_CAP", spread.reason)

        val hyst = QuantPaperEngine.resolveRegimeSequenceWithHysteresis(
            observedRegimes = listOf("trending", "choppy_range", "trending", "volatility_spike", "trending", "trending"),
            confirmBars = 2,
        )
        assertEquals(
            listOf("trending", "trending", "trending", "volatility_spike", "volatility_spike", "trending"),
            hyst.regimes,
        )
        assertEquals(2, hyst.transitionsCount)
        assertEquals(2, hyst.whipsawSuppressedCount)
        assertEquals("trending", hyst.finalRegime)

        val prec = QuantPaperEngine.normalizeOrderPrecision("BTCUSDT", 0.20009, 50_000.126)
        assertTrue(prec.allowed)
        assertTrue(near(prec.roundedQuantity, 0.2))
        assertTrue(near(prec.roundedPrice, 50_000.13))
        assertTrue(near(prec.notionalUsd, 10_000.026))

        val margin = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 100_000.0,
            symbol = "BTCUSDT",
            proposedNotionalUsd = prec.notionalUsd,
            positions = emptyList(),
        )
        assertTrue(margin.allowed)
        assertTrue(near(margin.requiredInitialMarginUsd, 3_333.342))
        assertTrue(near(margin.projectedFreeMarginUsd, 96_666.658))

        // Session 2: Carry (BTC 3x8h + XAU Tue 1x + Wed 3x) + Time-stop + Intraday HWM throttle
        val btcCarry = QuantPaperEngine.computeCarryCostUsd("BTCUSDT", "buy", 10_000.0, s1After, s2Start)
        val xauCarry = QuantPaperEngine.computeCarryCostUsd("OANDA:XAUUSD", "buy", 10_000.0, s1Start, s2Mid)
        assertTrue(near(btcCarry.signedCashDeltaUsd, -3.0))
        assertTrue(near(xauCarry.signedCashDeltaUsd, -3.2))
        assertTrue(near(btcCarry.signedCashDeltaUsd + xauCarry.signedCashDeltaUsd, -6.2))

        assertEquals(14_400_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("15m"))
        val tsExit = QuantPaperEngine.evaluateTimeStopExit(
            openedAtMs = s1Start,
            nowMs = s1Start + 18_000_000L,
            maxHoldMs = 14_400_000L,
            unrealizedR = 0.2,
            minProgressR = 0.5,
        )
        val tsRunner = QuantPaperEngine.evaluateTimeStopExit(
            openedAtMs = s1Start,
            nowMs = s1Start + 18_000_000L,
            maxHoldMs = 14_400_000L,
            unrealizedR = 1.2,
            minProgressR = 0.5,
        )
        assertTrue(tsExit.shouldExit)
        assertEquals("TIME_STOP_EXPIRED", tsExit.reason)
        assertFalse(tsRunner.shouldExit)
        assertTrue(tsRunner.progressExempt)

        val hwmThrottled = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 97_400.0,
            intradayHighWaterMark = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = s2Start,
            nowMs = s2Start + 3_600_000L,
        )
        assertEquals("throttled", hwmThrottled.mode)
        assertTrue(near(hwmThrottled.riskMultiplier, 0.5))
        assertTrue(near(hwmThrottled.effectiveRiskPerTradePct, 0.5))

        // Session 3: UTC reset + 5-Layer Memory recency weighting & contradiction supersede
        val hwmReset = QuantPaperEngine.evaluateIntradayHwmThrottle(
            equity = 97_400.0,
            intradayHighWaterMark = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            baseRiskPerTradePct = 1.0,
            sessionStartMs = s2Start,
            nowMs = s3NextDay,
        )
        assertTrue(hwmReset.sessionReset)
        assertEquals("normal", hwmReset.mode)
        assertTrue(near(hwmReset.riskMultiplier, 1.0))

        val wFresh = MemoryCurationHelper.computeRecencyWeight(s3NextDay - 3_600_000L, s3NextDay)
        val wOld = MemoryCurationHelper.computeRecencyWeight(s3NextDay - 14L * dayMs, s3NextDay)
        val wCore = MemoryCurationHelper.computeRecencyWeight(s3NextDay - 30L * dayMs, s3NextDay, exemptFromDecay = true)
        assertTrue(near(wFresh, 0.9958826))
        assertTrue(near(wOld, 0.25))
        assertTrue(near(wCore, 1.0))

        val facts = listOf(
            ArchivalFactRow(id = 101L, content = "BTCUSDT 15m SHORT rule stays protected", sourceRole = "core", importance = 0.95, timestamp = s3NextDay - 30L * dayMs),
            ArchivalFactRow(id = 102L, content = "BTCUSDT 15m SHORT bias under EMA200", sourceRole = "sleep-cycle", importance = 0.9, timestamp = s3NextDay - 14L * dayMs),
            ArchivalFactRow(id = 103L, content = "BTCUSDT 15m LONG fresh breakout", sourceRole = "sleep-cycle", importance = 0.8, timestamp = s3NextDay - 3_600_000L),
            ArchivalFactRow(id = 104L, content = "BTCUSDT 4h SHORT macro bias", sourceRole = "sleep-cycle", importance = 0.8, timestamp = s3NextDay - 2L * dayMs),
        )
        val superseded = MemoryCurationHelper.findSupersededFactIds(
            candidate = "BINANCE:BTCUSDT 15m LONG momentum flipped",
            existingFacts = facts,
        )
        assertEquals(listOf(102L), superseded)
        val ranked = MemoryCurationHelper.rankKeywordMatches(facts, query = "BTCUSDT 15m", limit = 4, nowMs = s3NextDay)
        assertEquals(101L, ranked[0].id)
        assertEquals(103L, ranked[1].id)
    }
}
