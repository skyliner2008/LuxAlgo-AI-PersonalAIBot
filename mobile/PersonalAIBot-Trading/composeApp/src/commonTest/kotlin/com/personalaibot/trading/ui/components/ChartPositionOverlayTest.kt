package com.personalaibot.trading.ui.components

import com.personalaibot.trading.model.PositionItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChartPositionOverlayTest {

    @Test
    fun filtersPositionsBySymbolDisplayOrBareTickerAndRejectsDustOrInvalidEntries() {
        val list = listOf(
            PositionItem("p1", "BTCUSDT", "long", 0.05, averageEntryPrice = 49_000.0, takeProfit = 51_000.0, stopLoss = 48_000.0, unrealizedPnl = 50.0),
            PositionItem("p2", "BTC-USD", "short", 0.02, averageEntryPrice = 49_500.0, takeProfit = 47_500.0, stopLoss = 50_500.0, unrealizedPnl = -12.5),
            PositionItem("p3", "BINANCE:BTCUSDT", "long", 1e-8, averageEntryPrice = 49_000.0), // dust
            PositionItem("p4", "BTCUSDT", "long", 0.1, averageEntryPrice = Double.NaN), // invalid
            PositionItem("p5", "ETHUSDT", "long", 1.0, averageEntryPrice = 3_400.0), // other symbol
        )
        val matched = ChartPositionOverlayHelper.filterActiveForSymbol(list, "BTCUSDT", "BTC-USD")
        assertEquals(listOf("p1", "p2"), matched.map { it.id })
    }

    @Test
    fun buildsEntryTpSlLinesWithExactColorsAndSolidVsDashedStyles() {
        val positions = listOf(
            PositionItem(
                id = "long-1",
                symbol = "BTCUSDT",
                side = "long",
                quantity = 0.05,
                averageEntryPrice = 50_000.0,
                takeProfit = 52_000.0,
                stopLoss = 49_000.0,
                unrealizedPnl = 125.5,
            ),
            PositionItem(
                id = "short-1",
                symbol = "ETHUSDT",
                side = "short",
                quantity = 1.0,
                averageEntryPrice = 3_500.0,
                takeProfit = null,
                stopLoss = 3_600.0,
                unrealizedPnl = -25.0,
            ),
        )
        val lines = ChartPositionOverlayHelper.buildLines(positions, decimals = 2)
        assertEquals(5, lines.size, "Long (3 lines) + Short without TP (2 lines) = 5 lines")

        val entryLong = lines[0]
        assertEquals("ENTRY", entryLong.kind)
        assertEquals(ChartPositionOverlayHelper.COLOR_LONG_ENTRY, entryLong.colorHex)
        assertFalse(entryLong.dashed)
        assertTrue(entryLong.label.contains("LONG") && entryLong.label.contains("+$125.50"))

        val tpLong = lines[1]
        assertEquals("TP", tpLong.kind)
        assertEquals(ChartPositionOverlayHelper.COLOR_TP, tpLong.colorHex)
        assertTrue(tpLong.dashed)

        val slLong = lines[2]
        assertEquals("SL", slLong.kind)
        assertEquals(ChartPositionOverlayHelper.COLOR_SL, slLong.colorHex)
        assertTrue(slLong.dashed)

        val entryShort = lines[3]
        assertEquals("ENTRY", entryShort.kind)
        assertEquals(ChartPositionOverlayHelper.COLOR_SHORT_ENTRY, entryShort.colorHex)
        assertTrue(entryShort.label.contains("SHORT") && entryShort.label.contains("-$25.00"))
    }
}
