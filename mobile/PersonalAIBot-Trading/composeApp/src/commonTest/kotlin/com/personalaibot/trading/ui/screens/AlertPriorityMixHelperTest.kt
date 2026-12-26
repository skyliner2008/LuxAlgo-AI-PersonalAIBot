package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertPriorityMixHelperTest {

    private fun alert(
        id: String,
        symbol: String,
        condition: String = "ABOVE",
        note: String = "",
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = symbol,
        condition = condition,
        targetPrice = 100.0,
        note = note,
        active = active,
        triggered = triggered,
    )

    @Test
    fun detectsConcentratedAndCountsNotesAndCrossTriggers() {
        val res = AlertPriorityMixHelper.summarize(
            listOf(
                alert("1", "BINANCE:BTCUSDT", "ABOVE", note = "Breakout"),
                alert("2", "BTCUSDT", "BELOW"),
                alert("3", "btcUSDT", "CROSS", note = "Key level"),
                alert("4", "ETHUSDT", "ABOVE"),
                alert("5", "SOLUSDT", "ABOVE", triggered = true), // ignored
                alert("6", "XRPUSDT", "BELOW", active = false), // ignored
            ),
        )
        assertEquals(AlertPriorityState.CONCENTRATED, res.state)
        assertEquals(4, res.totalActive)
        assertEquals(2, res.distinctActiveSymbols)
        assertEquals("BTCUSDT", res.topSymbol)
        assertEquals(3, res.topSymbolCount)
        assertEquals(75.0, res.topSymbolSharePct, 1e-6)
        assertEquals(2, res.notedActiveCount)
        assertEquals(1, res.crossOrOtherCount)
        assertTrue(AlertPriorityMixHelper.compactText(res, AppLang.EN).contains("N:2"))
        assertTrue(AlertPriorityMixHelper.compactText(res, AppLang.EN).contains("X:1"))
    }

    @Test
    fun classifiesEmptySingleSidedAndDiversified() {
        val empty = AlertPriorityMixHelper.summarize(listOf(alert("1", "BTCUSDT", triggered = true)))
        assertEquals(AlertPriorityState.EMPTY, empty.state)
        assertNull(empty.topSymbol)

        val singleSided = AlertPriorityMixHelper.summarize(
            listOf(
                alert("1", "BTCUSDT", "ABOVE"),
                alert("2", "ETHUSDT", "ABOVE"),
            ),
        )
        assertEquals(AlertPriorityState.SINGLE_SIDED, singleSided.state)

        val broad = AlertPriorityMixHelper.summarize(
            listOf(
                alert("1", "BTCUSDT", "ABOVE"),
                alert("2", "ETHUSDT", "BELOW"),
            ),
        )
        assertEquals(AlertPriorityState.DIVERSIFIED, broad.state)
    }

    @Test
    fun emitsDistinctFiveLanguageBadgesForEveryState() {
        for (state in AlertPriorityState.entries) {
            val labels = AppLang.entries.map { AlertPriorityMixHelper.badgeLabel(state, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
