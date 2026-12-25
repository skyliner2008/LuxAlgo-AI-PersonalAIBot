package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PortfolioHelperTest {

    @Test
    fun positionNotionalFallsBackGracefullyAndGuardsNan() {
        val withMv = PositionItem(id = "1", symbol = "BTCUSDT", quantity = 0.1, marketValue = 9_500.0)
        val withCurrent = PositionItem(id = "2", symbol = "XAUUSD", quantity = 2.0, currentPrice = 2_650.0)
        val withEntry = PositionItem(id = "3", symbol = "EURUSD", quantity = 10_000.0, averageEntryPrice = 1.08)
        val nanPos = PositionItem(id = "4", symbol = "BAD", quantity = Double.NaN, currentPrice = Double.NaN)

        assertTrue(abs(PortfolioHelper.positionNotional(withMv) - 9_500.0) < 1e-6)
        assertTrue(abs(PortfolioHelper.positionNotional(withCurrent) - 5_300.0) < 1e-6)
        assertTrue(abs(PortfolioHelper.positionNotional(withEntry) - 10_800.0) < 1e-6)
        assertEquals(0.0, PortfolioHelper.positionNotional(nanPos))
    }

    @Test
    fun computeMetricsHandlesEmptyAndConcentration() {
        val empty = PortfolioHelper.computeMetrics(emptyList(), 100_000.0)
        assertEquals(0, empty.positionCount)
        assertNull(empty.topSymbol)

        val positions = listOf(
            PositionItem(id = "1", symbol = "btcusdt", quantity = 0.5, marketValue = 40_000.0, unrealizedPnl = 350.0),
            PositionItem(id = "2", symbol = "BTCUSDT", quantity = 0.1, marketValue = 10_000.0, unrealizedPnl = 0.0),
            PositionItem(id = "3", symbol = "XAUUSD", quantity = 10.0, marketValue = 25_000.0, unrealizedPnl = -120.0),
        )
        val m = PortfolioHelper.computeMetrics(positions, 100_000.0)
        assertEquals(3, m.positionCount)
        assertEquals(1, m.winningCount)
        assertEquals(1, m.losingCount)
        assertTrue(abs(m.totalNotionalUsd - 75_000.0) < 1e-4)
        assertTrue(abs(m.totalUnrealizedPnl - 230.0) < 1e-4)
        assertEquals("BTCUSDT", m.topSymbol)
        assertTrue(abs(m.maxConcentrationPct - 50.0) < 1e-4)
    }

    @Test
    fun sortPositionsOrdersByPnlSizeAndSymbol() {
        val list = listOf(
            PositionItem(id = "a", symbol = "XAUUSD", quantity = 1.0, marketValue = 15_000.0, unrealizedPnl = -50.0),
            PositionItem(id = "b", symbol = "AAPL", quantity = 10.0, marketValue = 3_000.0, unrealizedPnl = 200.0),
            PositionItem(id = "c", symbol = "BTCUSDT", quantity = 0.3, marketValue = 30_000.0, unrealizedPnl = 40.0),
        )
        assertEquals(listOf("b", "c", "a"), PortfolioHelper.sortPositions(list, PortfolioSortMode.PNL).map { it.id })
        assertEquals(listOf("c", "a", "b"), PortfolioHelper.sortPositions(list, PortfolioSortMode.SIZE).map { it.id })
        assertEquals(listOf("b", "c", "a"), PortfolioHelper.sortPositions(list, PortfolioSortMode.SYMBOL).map { it.id })
    }
}
