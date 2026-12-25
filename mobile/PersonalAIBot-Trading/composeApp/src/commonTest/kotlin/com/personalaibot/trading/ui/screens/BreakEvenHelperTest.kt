package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BreakEvenHelperTest {

    @Test
    fun computeBreakEvenPrice_clearsRoundTripTakerFeesForLongShortAnd5dpFx() {
        val longBe = BreakEvenHelper.computeBreakEvenPrice("long", 100_000.0)
        val shortBe = BreakEvenHelper.computeBreakEvenPrice("short", 100_000.0)
        assertTrue(longBe > 100_000.0)
        assertTrue(shortBe < 100_000.0)
        assertEquals(100_080.03, longBe)
        assertEquals(99_920.03, shortBe)

        val fxLongBe = BreakEvenHelper.computeBreakEvenPrice("buy", 1.10000)
        assertEquals(1.10088, fxLongBe)
        assertTrue(BreakEvenHelper.minBreakEvenBufferPct() >= 0.10)
    }

    @Test
    fun analyzePosition_reportsStopRiskFeeAndBreakEvenSafetyFlag() {
        val profitableLong = PositionItem(
            id = "p1",
            symbol = "BTCUSDT",
            side = "long",
            quantity = 0.5,
            averageEntryPrice = 90_000.0,
            currentPrice = 91_000.0,
            stopLoss = 88_000.0,
            unrealizedPnl = 500.0,
        )
        val a1 = BreakEvenHelper.analyzePosition(profitableLong)!!
        assertTrue(a1.isAboveBreakEven)
        assertTrue(abs((a1.stopRiskUsd ?: 0.0) - 1_000.0) < 1e-6)
        assertTrue(a1.estRoundTripFeeUsd > 35.0)
        assertTrue(a1.distanceToBePct > 1.0)

        val underwaterShort = PositionItem(
            id = "p2",
            symbol = "ETHUSDT",
            side = "short",
            quantity = 2.0,
            averageEntryPrice = 3_000.0,
            currentPrice = 3_050.0,
        )
        val a2 = BreakEvenHelper.analyzePosition(underwaterShort)!!
        assertFalse(a2.isAboveBreakEven)
        assertNull(a2.stopRiskUsd)
    }

    @Test
    fun analyzePosition_guardsDustAndInvalidInputs() {
        assertEquals(0.0, BreakEvenHelper.computeBreakEvenPrice("long", 0.0))
        assertEquals(0.0, BreakEvenHelper.computeBreakEvenPrice("long", Double.NaN))
        val dust = PositionItem(id = "d", symbol = "BTCUSDT", side = "long", quantity = 0.0, averageEntryPrice = 90_000.0)
        assertNull(BreakEvenHelper.analyzePosition(dust))
    }
}
