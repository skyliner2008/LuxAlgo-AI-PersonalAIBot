package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AlertSideBalanceHelperTest {

    private fun alert(
        id: String,
        condition: String,
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = "BTCUSDT",
        condition = condition,
        targetPrice = 100_000.0,
        note = "",
        active = active,
        triggered = triggered,
    )

    @Test
    fun ignoresPausedAndTriggeredAlertsAndDetectsSkew() {
        val summary = AlertSideBalanceHelper.summarize(
            listOf(
                alert("1", "ABOVE"),
                alert("2", "ABOVE"),
                alert("3", "ABOVE"),
                alert("4", "BELOW"),
                alert("p", "BELOW", active = false), // paused ignored
                alert("t", "BELOW", active = false, triggered = true), // triggered ignored
            ),
        )
        assertEquals(3, summary.aboveCount)
        assertEquals(1, summary.belowCount)
        assertEquals(4, summary.totalActive)
        assertEquals(75.0, summary.aboveSharePct, 1e-6)
        assertEquals(AlertSideBias.UPSIDE_HEAVY, summary.bias)
        assertFalse(summary.isOneSided)

        val oneSidedDown = AlertSideBalanceHelper.summarize(
            listOf(alert("d1", "BELOW"), alert("d2", "BELOW")),
        )
        assertEquals(AlertSideBias.DOWNSIDE_HEAVY, oneSidedDown.bias)
        assertTrue(oneSidedDown.isOneSided)
    }

    @Test
    fun suppressesSingleAlertNoiseAndHandlesBalancedAndEmpty() {
        val single = AlertSideBalanceHelper.summarize(listOf(alert("1", "ABOVE")))
        assertEquals(AlertSideBias.BALANCED, single.bias)
        assertFalse(single.isOneSided)

        val balanced = AlertSideBalanceHelper.summarize(
            listOf(alert("1", "ABOVE"), alert("2", "BELOW")),
        )
        assertEquals(AlertSideBias.BALANCED, balanced.bias)
        assertEquals(50.0, balanced.aboveSharePct, 1e-6)

        val empty = AlertSideBalanceHelper.summarize(emptyList())
        assertEquals(AlertSideBias.EMPTY, empty.bias)
        assertEquals(0, empty.totalActive)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val upSet = AppLang.entries.map { AlertSideBalanceHelper.biasBadgeLabel(AlertSideBias.UPSIDE_HEAVY, it) }.toSet()
        val downSet = AppLang.entries.map { AlertSideBalanceHelper.biasBadgeLabel(AlertSideBias.DOWNSIDE_HEAVY, it) }.toSet()
        val oneSideSet = AppLang.entries.map { AlertSideBalanceHelper.oneSidedHint(it) }.toSet()
        assertEquals(5, upSet.size)
        assertEquals(5, downSet.size)
        assertEquals(5, oneSideSet.size)
    }
}
