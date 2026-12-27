package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ForcedDeleverageParityTest {

    @Test
    fun marginMaintenanceDeleverageWaterfallMatchesWeb() {
        val positions = listOf(
            DeleveragePositionInput("p1", "BTCUSDT", "long", 30_000.0, -1_200.0),
            DeleveragePositionInput("p2", "AAPL", "long", 20_000.0, -400.0),
            DeleveragePositionInput("p3", "EURUSD", "short", 20_000.0, 100.0),
        )
        val healthy = QuantPaperEngine.evaluateForcedDeleverageWaterfall(18_000.0, positions)
        assertEquals("HEALTHY", healthy.status)
        assertEquals(0, healthy.actions.size)

        val warning = QuantPaperEngine.evaluateForcedDeleverageWaterfall(13_000.0, positions)
        assertEquals("MARGIN_CALL_WARNING", warning.status)
        assertEquals(0, warning.actions.size)

        val oneStep = QuantPaperEngine.evaluateForcedDeleverageWaterfall(9_000.0, positions)
        assertEquals("DELEVERAGE_REQUIRED", oneStep.status)
        assertEquals(listOf("p1"), oneStep.actions.map { it.positionId })
        assertEquals(2, oneStep.remainingPositionsCount)
        assertTrue(abs((oneStep.postDeleverageMarginRatioPct ?: 0.0) - 75.0) <= 1e-6)

        val twoStep = QuantPaperEngine.evaluateForcedDeleverageWaterfall(5_000.0, positions)
        assertEquals("DELEVERAGE_REQUIRED", twoStep.status)
        assertEquals(listOf("p1", "p2"), twoStep.actions.map { it.positionId })
        assertEquals(1, twoStep.remainingPositionsCount)
        assertTrue(abs((twoStep.postDeleverageMarginRatioPct ?: 0.0) - 250.0) <= 1e-6)

        val fullLiq = QuantPaperEngine.evaluateForcedDeleverageWaterfall(500.0, positions)
        assertEquals("FULL_LIQUIDATION", fullLiq.status)
        assertEquals(0, fullLiq.remainingPositionsCount)
        assertNull(fullLiq.postDeleverageMarginRatioPct)

        val tied = QuantPaperEngine.evaluateForcedDeleverageWaterfall(
            1_000.0,
            listOf(
                DeleveragePositionInput("small", "EURUSD", "long", 20_000.0, 0.0),
                DeleveragePositionInput("big", "AAPL", "long", 20_000.0, 0.0),
            ),
        )
        assertEquals("big", tied.actions[0].positionId)
        assertEquals("HIGHEST_MARGIN_RELEASE", tied.actions[0].reason)
    }
}
