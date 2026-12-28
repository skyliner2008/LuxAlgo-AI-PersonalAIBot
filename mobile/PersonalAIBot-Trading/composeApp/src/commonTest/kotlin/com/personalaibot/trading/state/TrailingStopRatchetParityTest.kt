package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TrailingStopRatchetParityTest {

    @Test
    fun longShortBreakevenAtrRatchetAndInvariantsMatchWeb() {
        val baseL = TrailingStopRatchetInput(
            side = "long",
            entryPrice = 100.0,
            initialStopPrice = 98.0,
            currentStopPrice = 98.0,
            highWaterPrice = 100.0,
            currentPrice = 101.8,
            atrValue = 1.6,
        )
        val pre1R = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL)
        assertEquals("HOLD", pre1R.action)
        assertFalse(pre1R.updated || pre1R.breakevenLocked)
        assertTrue(abs(pre1R.nextStopPrice - 98.0) <= 1e-6)
        assertTrue(abs(pre1R.nextHighWaterPrice - 101.8) <= 1e-6)
        assertTrue(abs(pre1R.rMultiple - 0.9) <= 1e-6)

        val at1R = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL.copy(highWaterPrice = 101.8, currentPrice = 102.0))
        assertEquals("BREAKEVEN_LOCK", at1R.action)
        assertTrue(at1R.updated && at1R.breakevenLocked)
        assertTrue(abs(at1R.nextStopPrice - 100.08) <= 1e-6)
        assertEquals(1, at1R.stepsMoved)

        val smallStep = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(currentStopPrice = 100.08, highWaterPrice = 102.0, currentPrice = 102.8),
        )
        assertEquals("HOLD", smallStep.action)
        assertFalse(smallStep.updated)
        assertTrue(smallStep.breakevenLocked)
        assertTrue(abs(smallStep.nextStopPrice - 100.08) <= 1e-6)
        assertTrue(abs(smallStep.nextHighWaterPrice - 102.8) <= 1e-6)

        val trail2 = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(currentStopPrice = 100.08, highWaterPrice = 102.8, currentPrice = 103.4),
        )
        assertEquals("ATR_TRAIL", trail2.action)
        assertTrue(trail2.updated && trail2.breakevenLocked)
        assertTrue(abs(trail2.nextStopPrice - 100.88) <= 1e-6)
        assertEquals(2, trail2.stepsMoved)

        val pullbackL = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(currentStopPrice = 100.88, highWaterPrice = 103.4, currentPrice = 101.5),
        )
        assertEquals("HOLD", pullbackL.action)
        assertFalse(pullbackL.updated)
        assertTrue(abs(pullbackL.nextStopPrice - 100.88) <= 1e-6)
        assertTrue(abs(pullbackL.nextHighWaterPrice - 103.4) <= 1e-6)

        val tighterL = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(currentStopPrice = 102.0, highWaterPrice = 103.4, currentPrice = 103.4),
        )
        assertEquals("HOLD", tighterL.action)
        assertFalse(tighterL.updated)
        assertTrue(tighterL.breakevenLocked)
        assertTrue(abs(tighterL.nextStopPrice - 102.0) <= 1e-6)

        val tickL = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(currentStopPrice = 100.08, highWaterPrice = 102.8, currentPrice = 103.4, tickSize = 0.05),
        )
        assertEquals("ATR_TRAIL", tickL.action)
        assertTrue(abs(tickL.nextStopPrice - 100.85) <= 1e-6)

        val highRL = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL.copy(currentPrice = 105.0))
        assertEquals("ATR_TRAIL", highRL.action)
        assertTrue(highRL.breakevenLocked)
        assertTrue(abs(highRL.nextStopPrice - 102.4) <= 1e-6)
        assertEquals(11, highRL.stepsMoved)

        val baseS = TrailingStopRatchetInput(
            side = "short",
            entryPrice = 100.0,
            initialStopPrice = 102.0,
            currentStopPrice = 102.0,
            highWaterPrice = 100.0,
            currentPrice = 98.0,
            atrValue = 1.6,
        )
        val at1RS = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseS)
        assertEquals("BREAKEVEN_LOCK", at1RS.action)
        assertTrue(at1RS.updated && at1RS.breakevenLocked)
        assertTrue(abs(at1RS.nextStopPrice - 99.92) <= 1e-6)

        val trail2S = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseS.copy(currentStopPrice = 99.92, highWaterPrice = 98.0, currentPrice = 96.6),
        )
        assertEquals("ATR_TRAIL", trail2S.action)
        assertTrue(abs(trail2S.nextStopPrice - 99.12) <= 1e-6)
        assertEquals(2, trail2S.stepsMoved)

        val tickS = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseS.copy(currentStopPrice = 99.92, highWaterPrice = 98.0, currentPrice = 96.6, tickSize = 0.05),
        )
        assertEquals("ATR_TRAIL", tickS.action)
        assertTrue(abs(tickS.nextStopPrice - 99.15) <= 1e-6)

        val pullbackS = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseS.copy(currentStopPrice = 99.12, highWaterPrice = 96.6, currentPrice = 98.5),
        )
        assertEquals("HOLD", pullbackS.action)
        assertTrue(abs(pullbackS.nextStopPrice - 99.12) <= 1e-6)

        val invSide = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL.copy(side = "flat"))
        assertEquals("INVALID_INPUT", invSide.action)
        val invR = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL.copy(initialStopPrice = 100.0))
        assertEquals("INVALID_INPUT", invR.action)
        val zeroAtr = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(baseL.copy(atrValue = 0.0, currentPrice = 102.0))
        assertEquals("BREAKEVEN_LOCK", zeroAtr.action)
        assertTrue(abs(zeroAtr.nextStopPrice - 100.08) <= 1e-6)
        assertEquals(0.0, zeroAtr.trailDistance)
        val crossL = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
            baseL.copy(highWaterPrice = 102.0, currentPrice = 100.05),
        )
        assertEquals("HOLD", crossL.action)
        assertFalse(crossL.updated)
    }
}
