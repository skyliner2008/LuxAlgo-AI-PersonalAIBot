package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AlertFilterHealthHelperTest {
    private val sampleAlerts = listOf(
        PriceAlertItem(id = "a1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.5, note = "", active = true),
        PriceAlertItem(id = "a2", symbol = "BTCUSDT", condition = "BELOW", targetPrice = 90.0, note = "", active = true),
        PriceAlertItem(id = "a3", symbol = "EURUSD", condition = "ABOVE", targetPrice = 1.085, note = "", active = true),
        PriceAlertItem(id = "a4", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 105.0, note = "", active = false, triggered = true),
    )

    private fun priceOf(sym: String): Double? = when (sym) {
        "BTCUSDT" -> 100.0
        "EURUSD" -> 1.080
        else -> null
    }

    @Test
    fun noFiltersReusesTotalNearCountAndReportsInactive() {
        val summary = AlertFilterHealthHelper.summarize(
            allAlerts = sampleAlerts,
            filteredAlerts = sampleAlerts,
            selectedSegment = 0,
            effectiveSymbolGroup = null,
            searchQuery = "  ",
            priceForSymbol = ::priceOf,
        )
        assertFalse(summary.hasActiveFilter)
        assertEquals(0, summary.activeFilterCount)
        assertEquals(4, summary.matchedCount)
        assertEquals(4, summary.totalCount)
        // a1 (+0.50% -> NEAR) and a3 (+0.46% -> NEAR)
        assertEquals(2, summary.totalNearCount)
        assertEquals(2, summary.filteredNearCount)
    }

    @Test
    fun countsStatusSymbolAndQueryFiltersAndScopesNearCount() {
        val filtered = listOf(sampleAlerts[0])
        val summary = AlertFilterHealthHelper.summarize(
            allAlerts = sampleAlerts,
            filteredAlerts = filtered,
            selectedSegment = 1,
            effectiveSymbolGroup = "BTCUSDT",
            searchQuery = "above",
            priceForSymbol = ::priceOf,
        )
        assertTrue(summary.hasActiveFilter)
        assertTrue(summary.statusFilterActive)
        assertTrue(summary.symbolFilterActive)
        assertTrue(summary.queryFilterActive)
        assertEquals(3, summary.activeFilterCount)
        assertEquals(1, summary.matchedCount)
        assertEquals(4, summary.totalCount)
        assertEquals(2, summary.totalNearCount)
        assertEquals(1, summary.filteredNearCount)

        // Segment 4 (AI/Logs) is not counted as an alert status filter
        val aiTab = AlertFilterHealthHelper.summarize(
            allAlerts = sampleAlerts,
            filteredAlerts = emptyList(),
            selectedSegment = 4,
            effectiveSymbolGroup = null,
            searchQuery = "",
            priceForSymbol = ::priceOf,
        )
        assertFalse(aiTab.statusFilterActive)
        assertEquals(0, aiTab.activeFilterCount)
    }

    @Test
    fun allFiveLanguagesProduceDistinctFilterNearAndResetLabels() {
        val s1 = AlertFilterHealthHelper.summarize(
            allAlerts = sampleAlerts,
            filteredAlerts = listOf(sampleAlerts[0], sampleAlerts[1]),
            selectedSegment = 1,
            effectiveSymbolGroup = null,
            searchQuery = "",
            priceForSymbol = ::priceOf,
        )
        val badgeSet = AppLang.entries.map { AlertFilterHealthHelper.filterBadgeText(s1, it) }.toSet()
        val nearSet = AppLang.entries.map { AlertFilterHealthHelper.nearPillText(2, it) }.toSet()
        val resetSet = AppLang.entries.map { AlertFilterHealthHelper.resetLabel(it) }.toSet()

        assertEquals(5, badgeSet.size)
        assertEquals(5, nearSet.size)
        assertEquals(5, resetSet.size)
        assertTrue(AlertFilterHealthHelper.filterBadgeText(s1, AppLang.EN).contains("1 filter · 2/4"))
    }
}
