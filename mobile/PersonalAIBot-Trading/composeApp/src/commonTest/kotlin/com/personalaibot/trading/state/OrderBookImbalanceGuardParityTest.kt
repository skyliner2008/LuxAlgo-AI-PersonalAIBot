package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Golden parity vectors for [OrderBookImbalanceGuard] (TS == Kotlin <= 1e-6).
 * Wave 96, Cycle 543 — Chaos Check 111 (Mobile test #508).
 */
class OrderBookImbalanceGuardParityTest {
    @Test
    fun matchesWebOrderBookImbalanceGuardVectors() {
        val longClear = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 50_000.0, askDepthUsd = 50_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(longClear.allowed && longClear.band == "BOOK_BALANCED_CLEAR" && longClear.reason == null)
        assertTrue(abs(longClear.opposingShare - 0.5) <= 1e-6)
        assertTrue(abs(longClear.riskMultiplier - 0.8) <= 1e-6)

        val shortClear = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "short", bidDepthUsd = 20_000.0, askDepthUsd = 80_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(shortClear.allowed && shortClear.band == "BOOK_BALANCED_CLEAR")
        assertTrue(abs(shortClear.opposingShare - 0.2) <= 1e-6)
        assertTrue(abs(shortClear.riskMultiplier - 0.8) <= 1e-6)

        val longTaper = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 25_000.0, askDepthUsd = 75_000.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(longTaper.allowed && longTaper.band == "BOOK_IMBALANCE_TAPER_HALF" && longTaper.reason == "BOOK_IMBALANCE_TAPER")
        assertTrue(abs(longTaper.opposingShare - 0.75) <= 1e-6)
        assertTrue(abs(longTaper.riskMultiplier - 0.4) <= 1e-6)

        val shortBlocked = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "short", bidDepthUsd = 92_000.0, askDepthUsd = 8_000.0, baseRiskMultiplier = 0.8),
        )
        assertFalse(shortBlocked.allowed)
        assertEquals("BOOK_IMBALANCE_BLOCKED", shortBlocked.band)
        assertEquals("BOOK_IMBALANCE_BLOCKED", shortBlocked.reason)
        assertTrue(abs(shortBlocked.opposingShare - 0.92) <= 1e-6)
        assertEquals(0.0, shortBlocked.riskMultiplier)

        val capped = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 20_000.0, askDepthUsd = 80_000.0, taperScale = 1.8),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        val invSide = OrderBookImbalanceGuard.evaluate(OrderBookImbalanceGuard.Input(side = "flat", bidDepthUsd = 10.0, askDepthUsd = 10.0))
        val invZero = OrderBookImbalanceGuard.evaluate(OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 0.0, askDepthUsd = 0.0))
        val invBounds = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 50.0, askDepthUsd = 50.0, taperRatio = 0.9, blockRatio = 0.8),
        )
        assertFalse(invSide.allowed)
        assertEquals("INVALID_BOOK_IMBALANCE_INPUT", invSide.band)
        assertEquals("INVALID_BOOK_IMBALANCE_PARAMS", invSide.reason)
        assertFalse(invZero.allowed)
        assertEquals("INVALID_BOOK_IMBALANCE_INPUT", invZero.band)
        assertFalse(invBounds.allowed)
        assertEquals("INVALID_BOOK_IMBALANCE_INPUT", invBounds.band)

        val reduceEx = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "", bidDepthUsd = 0.0, askDepthUsd = 0.0, isReduceOnly = true),
        )
        val stopEx = OrderBookImbalanceGuard.evaluate(
            OrderBookImbalanceGuard.Input(side = "long", bidDepthUsd = 1.0, askDepthUsd = 99.0, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
        assertNull(reduceEx.reason)
    }
}
