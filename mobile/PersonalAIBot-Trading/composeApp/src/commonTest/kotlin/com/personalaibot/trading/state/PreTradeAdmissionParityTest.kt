package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PreTradeAdmissionParityTest {

    private fun baseInput(nowMs: Long = 20_000L * 86_400_000L + 3_600_000L) = PreTradeAdmissionInput(
        symbol = "BTCUSDT",
        side = "long",
        timeframe = "15m",
        entryPrice = 50_000.0,
        stopLossPrice = 49_500.0, // 1.0%
        takeProfitPrice = 52_000.0, // 4.0%
        proposedNotionalUsd = 10_000.0,
        equity = 100_000.0,
        dailyStartEquity = 100_000.0,
        intradayHighWaterMark = 100_000.0,
        dailyLossLimitUsd = 5_000.0,
        baseRiskPerTradePct = 1.0,
        sessionStartMs = 20_000L * 86_400_000L,
        nowMs = nowMs,
        quoteTimestampMs = nowMs - 5_000L,
        spreadBps = 5.0,
    )

    @Test
    fun evaluatesAllNineStagesWithPriorityOrderingAndReduceOnlyExemption() {
        val base = baseInput()

        // 1. Clean trade passes all 9 stages with full risk multiplier
        val clean = QuantPaperEngine.evaluatePreTradeAdmission(base)
        assertTrue(clean.allowed)
        assertNull(clean.rejectedStage)
        assertEquals(9, clean.evaluatedStages.size)
        assertEquals("HWM_THROTTLE", clean.evaluatedStages.last())
        assertTrue(abs(clean.effectiveRiskMultiplier - 1.0) <= 1e-6)
        assertTrue(abs(clean.netRr - 3.86 / 1.14) <= 1e-6)

        // 2. HWM drawdown >= 50% of daily limit ($2,500) throttles risk to 0.5x without blocking
        val throttled = QuantPaperEngine.evaluatePreTradeAdmission(
            base.copy(equity = 97_400.0, intradayHighWaterMark = 100_000.0),
        )
        assertTrue(throttled.allowed)
        assertEquals(9, throttled.evaluatedStages.size)
        assertTrue(abs(throttled.effectiveRiskMultiplier - 0.5) <= 1e-6)
        assertTrue(abs(throttled.effectiveRiskPerTradePct - 0.5) <= 1e-6)

        // 3. Priority short-circuit: News blackout beats stale quote & wide spread
        val newsShortCircuit = QuantPaperEngine.evaluatePreTradeAdmission(
            base.copy(
                newsEventTimestampsMs = listOf(base.nowMs),
                quoteTimestampMs = base.nowMs - 999_999L,
                spreadBps = 999.0,
            ),
        )
        assertFalse(newsShortCircuit.allowed)
        assertEquals("SESSION_BLACKOUT", newsShortCircuit.rejectedStage)
        assertEquals("NEWS_BLACKOUT_WINDOW", newsShortCircuit.reason)
        assertEquals(listOf("SESSION_BLACKOUT"), newsShortCircuit.evaluatedStages)

        // 4. Reduce-only exit stays allowed even during news blackout + stale quote + tight stop
        val reduceExit = QuantPaperEngine.evaluatePreTradeAdmission(
            base.copy(
                newsEventTimestampsMs = listOf(base.nowMs),
                quoteTimestampMs = base.nowMs - 999_999L,
                stopLossPrice = 49_990.0,
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceExit.allowed)
        assertTrue(reduceExit.exemptedReduceOnly)
        assertEquals(listOf("SESSION_BLACKOUT", "DAILY_ACTIVITY_LOCK"), reduceExit.evaluatedStages)

        // 5. Tight stop rejected at stage 6 (ATR_STOP_RR) after passing stages 1-5
        val stopFail = QuantPaperEngine.evaluatePreTradeAdmission(base.copy(stopLossPrice = 49_900.0))
        assertFalse(stopFail.allowed)
        assertEquals("ATR_STOP_RR", stopFail.rejectedStage)
        assertEquals("STOP_BELOW_FLOOR", stopFail.reason)
        assertEquals(6, stopFail.evaluatedStages.size)

        // 6. Leverage violation rejected at stage 7 (MARGIN_LIQUIDATION)
        val marginFail = QuantPaperEngine.evaluatePreTradeAdmission(base.copy(requestedLeverage = 10.0))
        assertFalse(marginFail.allowed)
        assertEquals("MARGIN_LIQUIDATION", marginFail.rejectedStage)
        assertEquals("LEVERAGE_CAP_EXCEEDED", marginFail.reason)
        assertEquals(7, marginFail.evaluatedStages.size)

        // 7. Correlated cluster conflict rejected at stage 8 (CORRELATION_EXPOSURE)
        val corrFail = QuantPaperEngine.evaluatePreTradeAdmission(
            base.copy(positions = listOf(PortfolioExposurePosition("ETHUSDT", "long", 20_000.0))),
        )
        assertFalse(corrFail.allowed)
        assertEquals("CORRELATION_EXPOSURE", corrFail.rejectedStage)
        assertEquals("CORRELATED_CLUSTER_CONFLICT", corrFail.reason)
        assertEquals(8, corrFail.evaluatedStages.size)
    }
}
