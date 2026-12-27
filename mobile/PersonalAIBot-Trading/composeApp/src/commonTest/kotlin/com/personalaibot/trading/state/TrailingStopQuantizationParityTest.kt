package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TrailingStopQuantizationParityTest {

    @Test
    fun longShortActivationAndStepQuantizationMatchWebTo1e6() {
        val near = { a: Double, b: Double -> abs(a - b) <= 1e-6 }

        // Long BTC: activation=500, trail=400, step=100, tick=0.01
        val preAct = QuantPaperEngine.evaluateQuantizedTrailingStop("buy", 50_000.0, 50_000.0, 50_450.0, 49_500.0, 400.0, 500.0, 100.0, 0.01)
        assertFalse(preAct.activated)
        assertFalse(preAct.updated)
        assertTrue(near(preAct.nextStopPrice, 49_500.0))
        assertTrue(near(preAct.nextHighWaterPrice, 50_450.0))

        val moved = QuantPaperEngine.evaluateQuantizedTrailingStop("buy", 50_000.0, preAct.nextHighWaterPrice, 50_550.0, preAct.nextStopPrice, 400.0, 500.0, 100.0, 0.01)
        assertTrue(moved.activated)
        assertTrue(moved.updated)
        assertEquals(6L, moved.quantizedStepsMoved)
        assertTrue(near(moved.nextStopPrice, 50_100.0))
        assertTrue(near(moved.nextHighWaterPrice, 50_550.0))

        val subStep = QuantPaperEngine.evaluateQuantizedTrailingStop("buy", 50_000.0, moved.nextHighWaterPrice, 50_599.0, moved.nextStopPrice, 400.0, 500.0, 100.0, 0.01)
        assertTrue(subStep.activated)
        assertFalse(subStep.updated)
        assertEquals(0L, subStep.quantizedStepsMoved)
        assertTrue(near(subStep.nextStopPrice, 50_100.0))

        val pullback = QuantPaperEngine.evaluateQuantizedTrailingStop("buy", 50_000.0, subStep.nextHighWaterPrice, 50_300.0, subStep.nextStopPrice, 400.0, 500.0, 100.0, 0.01)
        assertFalse(pullback.updated)
        assertTrue(near(pullback.nextHighWaterPrice, 50_599.0))
        assertTrue(near(pullback.nextStopPrice, 50_100.0))

        // Short XAU: activation=20, trail=15, step=5, tick=0.01
        val shPre = QuantPaperEngine.evaluateQuantizedTrailingStop("sell", 2_500.0, 2_500.0, 2_485.0, 2_520.0, 15.0, 20.0, 5.0, 0.01)
        assertFalse(shPre.activated)
        assertTrue(near(shPre.nextStopPrice, 2_520.0))

        val shMove = QuantPaperEngine.evaluateQuantizedTrailingStop("sell", 2_500.0, shPre.nextHighWaterPrice, 2_478.0, shPre.nextStopPrice, 15.0, 20.0, 5.0, 0.01)
        assertTrue(shMove.activated)
        assertTrue(shMove.updated)
        assertEquals(5L, shMove.quantizedStepsMoved)
        assertTrue(near(shMove.nextStopPrice, 2_495.0))

        val shSub = QuantPaperEngine.evaluateQuantizedTrailingStop("sell", 2_500.0, shMove.nextHighWaterPrice, 2_476.0, shMove.nextStopPrice, 15.0, 20.0, 5.0, 0.01)
        assertFalse(shSub.updated)
        assertTrue(near(shSub.nextStopPrice, 2_495.0))

        val shRev = QuantPaperEngine.evaluateQuantizedTrailingStop("sell", 2_500.0, shSub.nextHighWaterPrice, 2_496.0, shSub.nextStopPrice, 15.0, 20.0, 5.0, 0.01)
        assertFalse(shRev.updated)
        assertTrue(near(shRev.nextHighWaterPrice, 2_476.0))
        assertTrue(near(shRev.nextStopPrice, 2_495.0))

        // FX fine step quantization
        val fx = QuantPaperEngine.evaluateQuantizedTrailingStop("buy", 1.10000, 1.10000, 1.10140, 1.09800, 0.00100, 0.00100, 0.00025, 0.00001)
        assertTrue(fx.activated)
        assertTrue(fx.updated)
        assertEquals(9L, fx.quantizedStepsMoved)
        assertTrue(near(fx.nextStopPrice, 1.10025))
    }
}
