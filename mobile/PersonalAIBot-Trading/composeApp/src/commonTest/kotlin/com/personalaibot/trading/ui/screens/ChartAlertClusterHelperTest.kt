package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartAlertClusterHelperTest {
    private fun alert(
        id: String,
        price: Double,
        cond: String = "ABOVE",
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = "BTCUSDT",
        condition = cond,
        targetPrice = price,
        note = "",
        active = active,
        triggered = triggered,
    )

    @Test
    fun detectsTightClusterAndOppositeConditionConflict() {
        val summary = ChartAlertClusterHelper.detect(
            listOf(
                alert("1", 100.00, "ABOVE"),
                alert("2", 100.15, "BELOW"), // 0.15% apart + opposite condition -> conflict!
                alert("3", 105.00, "ABOVE"), // isolated
                alert("4", 100.10, "ABOVE", active = false), // paused -> ignored
                alert("5", 100.12, "ABOVE", active = true, triggered = true), // triggered -> ignored
            ),
        )
        assertTrue(summary.hasClusters)
        assertEquals(3, summary.activeCount)
        assertEquals(1, summary.clusterCount)
        assertEquals(2, summary.clusteredAlertCount)
        assertTrue(summary.hasOverlapConflict)
        assertNotNull(summary.tightestGapPct)
        assertTrue(summary.tightestGapPct!! < 0.25)
    }

    @Test
    fun handlesSingleOrSpreadAlertsCleanly() {
        val single = ChartAlertClusterHelper.detect(listOf(alert("1", 100.0)))
        assertFalse(single.hasClusters)
        assertNull(single.tightestGapPct)

        val spread = ChartAlertClusterHelper.detect(
            listOf(alert("1", 100.0), alert("2", 101.0)), // 1% > 0.25%
        )
        assertFalse(spread.hasClusters)
        assertEquals(0, spread.clusterCount)
        assertFalse(spread.hasOverlapConflict)
    }

    @Test
    fun providesFiveDistinctLanguageBadgesForClusterAndConflict() {
        val cluster = ChartAlertClusterHelper.detect(
            listOf(alert("1", 100.0, "ABOVE"), alert("2", 100.1, "ABOVE")),
        )
        val conflict = ChartAlertClusterHelper.detect(
            listOf(alert("1", 100.0, "ABOVE"), alert("2", 100.1, "BELOW")),
        )
        assertEquals(5, AppLang.entries.map { ChartAlertClusterHelper.badgeText(cluster, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartAlertClusterHelper.badgeText(conflict, it) }.toSet().size)
        assertEquals("Cluster ×2", ChartAlertClusterHelper.badgeText(cluster, AppLang.EN))
        assertEquals("Conflict ×2", ChartAlertClusterHelper.badgeText(conflict, AppLang.EN))
    }
}
