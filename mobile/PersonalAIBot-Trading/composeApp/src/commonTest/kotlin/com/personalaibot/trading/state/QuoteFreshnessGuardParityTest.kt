package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class QuoteFreshnessGuardParityTest {

    @Test
    fun timeframeFreshnessBoundsMatchWebExactly() {
        assertEquals(90_000L, QuantPaperEngine.resolveMaxQuoteAgeMs("1m"))
        assertEquals(300_000L, QuantPaperEngine.resolveMaxQuoteAgeMs("15m"))
        assertEquals(900_000L, QuantPaperEngine.resolveMaxQuoteAgeMs("1h"))
        assertEquals(30_000L, QuantPaperEngine.DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS)

        val now = 1_798_329_600_000L
        assertTrue(QuantPaperEngine.evaluateQuoteFreshnessGuard("1m", now - 90_000L, now).allowed)
        val stale1m = QuantPaperEngine.evaluateQuoteFreshnessGuard("1m", now - 90_001L, now)
        assertFalse(stale1m.allowed)
        assertEquals("STALE_QUOTE_REJECTED", stale1m.reason)

        assertTrue(QuantPaperEngine.evaluateQuoteFreshnessGuard("15m", now - 300_000L, now).allowed)
        assertEquals(
            "STALE_QUOTE_REJECTED",
            QuantPaperEngine.evaluateQuoteFreshnessGuard("15m", now - 300_001L, now).reason,
        )

        assertTrue(QuantPaperEngine.evaluateQuoteFreshnessGuard("1h", now - 900_000L, now).allowed)
        assertEquals(
            "STALE_QUOTE_REJECTED",
            QuantPaperEngine.evaluateQuoteFreshnessGuard("1h", now - 900_001L, now).reason,
        )
    }

    @Test
    fun missingTimestampFutureSkewAndSubmitOrderGateWorkDeterministically() {
        val now = 1_798_329_600_000L
        val missing = QuantPaperEngine.evaluateQuoteFreshnessGuard("1m", null, now)
        assertFalse(missing.allowed)
        assertEquals("MISSING_QUOTE_TIMESTAMP", missing.reason)
        assertNull(missing.ageMs)

        val futureSkew = QuantPaperEngine.evaluateQuoteFreshnessGuard("1m", now + 35_000L, now)
        assertFalse(futureSkew.allowed)
        assertEquals("FUTURE_QUOTE_CLOCK_SKEW", futureSkew.reason)

        val portfolio = PaperPortfolioState()
        val blocked = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 5_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "qf-1",
            openedAtMs = now,
            quoteTimestampMs = now - 95_000L,
            timeframe = "1m",
        )
        assertFalse(blocked.accepted)
        assertEquals("STALE_QUOTE_REJECTED", blocked.rejectCode)

        val accepted = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 5_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "qf-2",
            openedAtMs = now,
            quoteTimestampMs = now - 15_000L,
            timeframe = "1m",
        )
        assertTrue(accepted.accepted)
        assertEquals(1, accepted.state.positions.size)
    }
}
