package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AlertLadderHelperTest {

    @Test
    fun buildLadderPlan_generatesBalanced5dpFxLevels() {
        val plan = AlertLadderHelper.buildLadderPlan(
            symbol = "FX:EURUSD",
            currentPrice = 1.10000,
            existingAlerts = emptyList(),
            decimals = 5,
        )
        assertEquals(4, plan.levelsToAdd.size)
        assertEquals(0, plan.skippedCount)
        assertEquals(listOf("BELOW", "BELOW", "ABOVE", "ABOVE"), plan.levelsToAdd.map { it.condition })
        assertEquals(listOf("-2%", "-1%", "+1%", "+2%"), plan.levelsToAdd.map { it.label })
        assertTrue(abs(plan.levelsToAdd[0].targetPrice - 1.07800) < 1e-6)
        assertTrue(abs(plan.levelsToAdd[1].targetPrice - 1.08900) < 1e-6)
        assertTrue(abs(plan.levelsToAdd[2].targetPrice - 1.11100) < 1e-6)
        assertTrue(abs(plan.levelsToAdd[3].targetPrice - 1.12200) < 1e-6)
        val note = AlertLadderHelper.buildLadderNote("EURUSD", plan.levelsToAdd[2], "1.11100")
        assertEquals("S/R +1% · EURUSD >= 1.11100", note)
    }

    @Test
    fun buildLadderPlan_skipsActiveDuplicatesButIgnoresTriggeredPausedAndOtherSymbols() {
        val existing = listOf(
            PriceAlertItem(id = "1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 50520.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "2", symbol = "BINANCE:BTCUSDT", condition = "BELOW", targetPrice = 49000.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "3", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 51000.0, note = "", active = true, triggered = true),
            PriceAlertItem(id = "4", symbol = "BTCUSDT", condition = "BELOW", targetPrice = 49500.0, note = "", active = false, triggered = false),
            PriceAlertItem(id = "5", symbol = "ETHUSDT", condition = "BELOW", targetPrice = 49500.0, note = "", active = true, triggered = false),
        )
        val plan = AlertLadderHelper.buildLadderPlan(
            symbol = "BTCUSDT",
            currentPrice = 50000.0,
            existingAlerts = existing,
            decimals = 2,
        )
        assertEquals(2, plan.skippedCount)
        assertEquals(listOf("-1%", "+2%"), plan.levelsToAdd.map { it.label })
    }

    @Test
    fun buildLadderPlan_guardsInvalidPriceAndRounding() {
        assertTrue(AlertLadderHelper.buildLadderPlan("BTCUSDT", 0.0, emptyList()).levelsToAdd.isEmpty())
        assertTrue(AlertLadderHelper.buildLadderPlan("BTCUSDT", Double.NaN, emptyList()).levelsToAdd.isEmpty())
        assertTrue(AlertLadderHelper.buildLadderPlan("BTCUSDT", -100.0, emptyList()).levelsToAdd.isEmpty())
        assertEquals(1.07855, AlertLadderHelper.roundToDecimals(1.078549, 5))
    }
}
