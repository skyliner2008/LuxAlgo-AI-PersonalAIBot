package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TimeStopExitParityTest {

    @Test
    fun timeframeMaxHoldBoundsAndExpiryMatchWebExactly() {
        assertEquals(1_800_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("1m"))
        assertEquals(14_400_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("15m"))
        assertEquals(86_400_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("1h"))
        assertEquals(345_600_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("4h"))
        assertEquals(1_209_600_000L, QuantPaperEngine.resolveDefaultMaxHoldMs("1d"))

        val opened = 1_798_329_600_000L
        val maxHold = QuantPaperEngine.DEFAULT_MAX_HOLD_15M_MS

        val disabled = QuantPaperEngine.evaluateTimeStopExit(opened, opened + maxHold + 1000L, null)
        assertFalse(disabled.shouldExit)
        assertNull(disabled.reason)

        val before = QuantPaperEngine.evaluateTimeStopExit(opened, opened + maxHold - 1L, maxHold)
        assertFalse(before.shouldExit)
        assertEquals(1L, before.remainingMs)

        val exact = QuantPaperEngine.evaluateTimeStopExit(opened, opened + maxHold, maxHold)
        assertTrue(exact.shouldExit)
        assertEquals("TIME_STOP_EXPIRED", exact.reason)
        assertEquals(0L, exact.remainingMs)
    }

    @Test
    fun progressExemptRunnerAndMarkToMarketTimeStopWorkDeterministically() {
        val opened = 1_798_329_600_000L
        val maxHold = QuantPaperEngine.DEFAULT_MAX_HOLD_15M_MS

        val exempt = QuantPaperEngine.evaluateTimeStopExit(
            openedAtMs = opened,
            nowMs = opened + maxHold + 60_000L,
            maxHoldMs = maxHold,
            unrealizedR = 0.5,
            minProgressR = 0.5,
        )
        assertFalse(exempt.shouldExit)
        assertTrue(exempt.progressExempt)
        assertNull(exempt.reason)

        val stagnant = QuantPaperEngine.evaluateTimeStopExit(
            openedAtMs = opened,
            nowMs = opened + maxHold + 60_000L,
            maxHoldMs = maxHold,
            unrealizedR = 0.2,
            minProgressR = 0.5,
        )
        assertTrue(stagnant.shouldExit)
        assertEquals("TIME_STOP_EXPIRED", stagnant.reason)

        val submit = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 5_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "ts-1",
            openedAtMs = opened,
        )
        assertTrue(submit.accepted)

        val mtmNoOptIn = QuantPaperEngine.markToMarket(
            portfolio = submit.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 50_100.0),
        )
        assertTrue(mtmNoOptIn.triggeredCloses.isEmpty())

        val mtmExpired = QuantPaperEngine.markToMarket(
            portfolio = submit.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 50_100.0),
            maxHoldMs = maxHold,
            nowMs = opened + maxHold,
            timeStopMinProgressR = 0.5,
        )
        assertEquals(listOf("ts-1" to "TIME_STOP"), mtmExpired.triggeredCloses)

        val mtmRunnerKept = QuantPaperEngine.markToMarket(
            portfolio = submit.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 50_500.0),
            maxHoldMs = maxHold,
            nowMs = opened + maxHold,
            timeStopMinProgressR = 0.5,
        )
        assertTrue(mtmRunnerKept.triggeredCloses.isEmpty())
    }
}
