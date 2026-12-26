package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AlertGroupHelperTest {

    @Test
    fun groupsPrefixedAndBareSymbolsSortedByActiveThenTotal() {
        val alerts = listOf(
            PriceAlertItem(id = "1", symbol = "FX:EURUSD", condition = "ABOVE", targetPrice = 1.1, note = "", active = true, triggered = false),
            PriceAlertItem(id = "2", symbol = "EURUSD", condition = "BELOW", targetPrice = 1.08, note = "", active = false, triggered = true),
            PriceAlertItem(id = "3", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 95000.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "4", symbol = "BINANCE:BTCUSDT", condition = "BELOW", targetPrice = 90000.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "5", symbol = "SOLUSDT", condition = "ABOVE", targetPrice = 200.0, note = "", active = false, triggered = false),
        )
        val groups = AlertGroupHelper.groupBySymbol(alerts)
        assertEquals(3, groups.size)
        assertEquals("BTCUSDT", groups[0].bareSymbol)
        assertEquals(2, groups[0].activeCount)
        assertEquals("BTCUSDT 2", AlertGroupHelper.chipLabel(groups[0]))

        assertEquals("EURUSD", groups[1].bareSymbol)
        assertEquals(1, groups[1].activeCount)
        assertEquals(1, groups[1].triggeredCount)
        assertEquals("EURUSD 1·1!", AlertGroupHelper.chipLabel(groups[1]))

        assertEquals("SOLUSDT", groups[2].bareSymbol)
        assertEquals(1, groups[2].pausedCount)
    }

    @Test
    fun filtersAlertsByNormalizedBareTickerAndHandlesEmptyInput() {
        val alerts = listOf(
            PriceAlertItem(id = "1", symbol = "OANDA:XAUUSD", condition = "ABOVE", targetPrice = 2700.0, note = "", active = true),
            PriceAlertItem(id = "2", symbol = "BTCUSDT", condition = "BELOW", targetPrice = 90000.0, note = "", active = true),
        )
        assertEquals(1, AlertGroupHelper.filterBySymbol(alerts, "xauusd").size)
        assertEquals(2, AlertGroupHelper.filterBySymbol(alerts, null).size)
        assertEquals(2, AlertGroupHelper.filterBySymbol(alerts, "   ").size)
        assertTrue(AlertGroupHelper.groupBySymbol(emptyList()).isEmpty())
    }

    @Test
    fun providesDistinctFiveLanguageAllChipLabels() {
        val labels = AppLang.entries.map { AlertGroupHelper.allChipLabel(5, it) }
        assertEquals(5, labels.toSet().size)
        assertTrue(labels.all { it.contains("5") })
        assertTrue(AlertGroupHelper.allChipLabel(-3, AppLang.EN).contains("0"))
    }
}
