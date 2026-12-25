package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChartCleanupHelperTest {

    @Test
    fun filtersSymbolAlertsWithBareTickerMatchAndStatusOrder() {
        val alerts = listOf(
            PriceAlertItem("p1", "FX:EURUSD", "BELOW", 1.055, "paused", active = false, triggered = false),
            PriceAlertItem("t1", "EURUSD", "ABOVE", 1.085, "hit", active = false, triggered = true),
            PriceAlertItem("a1", "FX:EURUSD", "ABOVE", 1.075, "live", active = true, triggered = false),
            PriceAlertItem("other", "BTCUSDT", "ABOVE", 60000.0, "unrelated", active = true, triggered = false),
        )
        val result = ChartCleanupHelper.alertsForSymbol(alerts, "FX:EURUSD", "EURUSD")
        assertEquals(listOf("a1", "t1", "p1"), result.map { it.id })
    }

    @Test
    fun validatesCloseablePositionsAndFiltersDustOrNaN() {
        val valid = PositionItem(
            id = "pos1",
            symbol = "BTCUSDT",
            side = "long",
            quantity = 0.1,
            averageEntryPrice = 50000.0,
            currentPrice = 51000.0,
            unrealizedPnl = 100.0,
            unrealizedPnlPct = 2.0,
        )
        val dust = valid.copy(id = "pos2", quantity = 1e-9)
        val nanPos = valid.copy(id = "pos3", unrealizedPnl = Double.NaN, averageEntryPrice = 0.0)
        assertTrue(ChartCleanupHelper.canClosePosition(valid))
        assertFalse(ChartCleanupHelper.canClosePosition(dust))
        assertFalse(ChartCleanupHelper.canClosePosition(nanPos))
        assertEquals(100.0, ChartCleanupHelper.positionsTotalPnl(listOf(valid, nanPos)), 1e-6)
    }

    @Test
    fun symbolsMatchHandlesPrefixesAndBlanksSafely() {
        assertTrue(ChartCleanupHelper.symbolsMatch("OANDA:XAUUSD", "xauusd"))
        assertFalse(ChartCleanupHelper.symbolsMatch("", "BTCUSDT"))
        assertFalse(ChartCleanupHelper.symbolsMatch("BTCUSDT", "ETHUSDT"))
    }
}
