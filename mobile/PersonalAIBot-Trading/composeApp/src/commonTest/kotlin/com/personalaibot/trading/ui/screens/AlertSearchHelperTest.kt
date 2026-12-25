package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AlertSearchHelperTest {

    @Test
    fun filterByQuery_matchesMultiTokenAcrossSymbolNoteAndCondition() {
        val list = listOf(
            PriceAlertItem("1", "FX:EURUSD", "BELOW", 1.07234, "London sweep", active = true, triggered = false),
            PriceAlertItem("2", "BTCUSDT", "ABOVE", 95000.0, "Breakout target", active = true, triggered = false),
            PriceAlertItem("3", "OANDA:XAUUSD", "BELOW", 2620.0, "Daily OB", active = false, triggered = false),
        )
        assertEquals(3, AlertSearchHelper.filterByQuery(list, "   ").size)
        assertEquals(listOf("1"), AlertSearchHelper.filterByQuery(list, "eur below sweep").map { it.id })
        assertEquals(listOf("2"), AlertSearchHelper.filterByQuery(list, "btc breakout").map { it.id })
        assertTrue(AlertSearchHelper.filterByQuery(list, "eur breakout").isEmpty())
    }

    @Test
    fun computeOffsetPrice_formats5dpFxAndStandardOffsets() {
        assertEquals(1.04500, AlertSearchHelper.computeOffsetPrice(1.10000, -5.0))
        assertEquals(1.12200, AlertSearchHelper.computeOffsetPrice(1.10000, 2.0))
        assertEquals(49500.0, AlertSearchHelper.computeOffsetPrice(50000.0, -1.0))
        assertEquals(52500.0, AlertSearchHelper.computeOffsetPrice(50000.0, 5.0))
        assertEquals("-5%", AlertSearchHelper.formatOffsetLabel(-5.0))
        assertEquals("+2%", AlertSearchHelper.formatOffsetLabel(2.0))
        assertEquals("BELOW", AlertSearchHelper.suggestedConditionForOffset(-1.0))
        assertEquals("ABOVE", AlertSearchHelper.suggestedConditionForOffset(1.0))
    }

    @Test
    fun computeOffsetPrice_guardsInvalidInputs() {
        assertEquals(0.0, AlertSearchHelper.computeOffsetPrice(0.0, 2.0))
        assertEquals(0.0, AlertSearchHelper.computeOffsetPrice(Double.NaN, 2.0))
        assertEquals(0.0, AlertSearchHelper.computeOffsetPrice(100.0, -100.0))
        assertEquals(0.0, AlertSearchHelper.computeOffsetPrice(100.0, Double.POSITIVE_INFINITY))
    }
}
