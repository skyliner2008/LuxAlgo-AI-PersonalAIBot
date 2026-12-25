package com.personalaibot.trading.ui.components

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals

class ChartAlertOverlayTest {

    @Test
    fun filtersActiveAlertsMatchingSymbolOrBareTickerAndRejectsInvalidRows() {
        val alerts = listOf(
            PriceAlertItem("1", "BTCUSDT", "ABOVE", 52_000.0, "Breakout", active = true, triggered = false),
            PriceAlertItem("2", "BINANCE:BTCUSDT", "BELOW", 47_500.0, "Support", active = true, triggered = false),
            PriceAlertItem("3", "BTCUSDT", "ABOVE", 50_000.0, "Done", active = true, triggered = true),
            PriceAlertItem("4", "BTCUSDT", "BELOW", 45_000.0, "Paused", active = false, triggered = false),
            PriceAlertItem("5", "BTCUSDT", "ABOVE", Double.NaN, "NaN", active = true, triggered = false),
            PriceAlertItem("6", "BTCUSDT", "BELOW", -10.0, "Neg", active = true, triggered = false),
            PriceAlertItem("7", "ETHUSDT", "ABOVE", 4_000.0, "Other", active = true, triggered = false),
        )

        val matched = ChartAlertOverlayHelper.filterActiveForSymbol(alerts, "BTCUSDT")
        assertEquals(listOf("1", "2"), matched.map { it.id })

        val matchedFx = ChartAlertOverlayHelper.filterActiveForSymbol(
            listOf(
                PriceAlertItem("fx1", "EURUSD", "ABOVE", 1.09, "EUR", active = true, triggered = false),
                PriceAlertItem("fx2", "OANDA:XAUUSD", "BELOW", 3600.0, "Gold", active = true, triggered = false),
            ),
            "FX:EURUSD",
        )
        assertEquals(listOf("fx1"), matchedFx.map { it.id })
    }

    @Test
    fun suggestsAboveWhenTargetAtOrAboveCurrentAndBelowOtherwise() {
        assertEquals("ABOVE", ChartAlertOverlayHelper.suggestedCondition(50_000.0, 49_500.0))
        assertEquals("ABOVE", ChartAlertOverlayHelper.suggestedCondition(49_500.0, 49_500.0))
        assertEquals("BELOW", ChartAlertOverlayHelper.suggestedCondition(48_000.0, 49_500.0))
    }
}
