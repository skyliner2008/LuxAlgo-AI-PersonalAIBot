package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertsHelperTest {

    private fun sampleAlerts(): List<PriceAlertItem> = listOf(
        PriceAlertItem("p1", "AAPL", "BELOW", 190.0, "paused", active = false, triggered = false),
        PriceAlertItem("t1", "BTCUSDT", "ABOVE", 52000.0, "hit", active = false, triggered = true),
        PriceAlertItem("a1", "EURUSD", "BELOW", 1.065, "fx active", active = true, triggered = false),
        PriceAlertItem("a2", "OANDA:XAUUSD", "ABOVE", 2750.0, "gold active", active = true, triggered = false),
    )

    @Test
    fun filtersAndCountsStatusesWithActiveFirstOrder() {
        val list = sampleAlerts()
        val counts = AlertsHelper.countByStatus(list)
        assertEquals(AlertStatusCounts(total = 4, active = 2, triggered = 1, paused = 1), counts)
        assertEquals(2, AlertsHelper.countBadgeAlerts(list))

        val allOrdered = AlertsHelper.filterAlerts(list, AlertStatusFilter.ALL)
        assertEquals(listOf("a1", "a2", "t1", "p1"), allOrdered.map { it.id })
        assertEquals(listOf("a1", "a2"), AlertsHelper.filterAlerts(list, AlertStatusFilter.ACTIVE).map { it.id })
        assertEquals(listOf("t1"), AlertsHelper.filterAlerts(list, AlertStatusFilter.TRIGGERED).map { it.id })
        assertEquals(listOf("p1"), AlertsHelper.filterAlerts(list, AlertStatusFilter.PAUSED).map { it.id })
    }

    @Test
    fun toggleAndRearmResetTriggeredFlagSafely() {
        val triggered = PriceAlertItem("t1", "BTCUSDT", "ABOVE", 52000.0, "hit", active = false, triggered = true)
        val toggledTrig = AlertsHelper.toggleOrRearm(triggered)
        assertTrue(toggledTrig.active)
        assertFalse(toggledTrig.triggered)

        val rearmed = AlertsHelper.rearm(triggered)
        assertTrue(rearmed.active)
        assertFalse(rearmed.triggered)

        val active = PriceAlertItem("a1", "EURUSD", "BELOW", 1.065, "fx", active = true, triggered = false)
        assertFalse(AlertsHelper.toggleOrRearm(active).active)
        assertFalse(AlertsHelper.toggleOrRearm(active).triggered)
    }

    @Test
    fun editAndValidateRejectInvalidPricesAndRearmTriggered() {
        assertNull(AlertsHelper.validateTargetPrice(""))
        assertNull(AlertsHelper.validateTargetPrice("0"))
        assertNull(AlertsHelper.validateTargetPrice("-12.5"))
        assertNull(AlertsHelper.validateTargetPrice("NaN"))
        assertEquals(51250.5, AlertsHelper.validateTargetPrice("51,250.5"))
        assertEquals("1.07093", AlertsHelper.formatEditablePrice(1.07093))

        val triggered = PriceAlertItem("t1", "EURUSD", "ABOVE", 1.065, "old", active = false, triggered = true)
        assertNull(AlertsHelper.applyEdit(triggered, "INVALID", 1.08, "note"))
        assertNull(AlertsHelper.applyEdit(triggered, "BELOW", -5.0, "note"))

        val edited = AlertsHelper.applyEdit(triggered, "below", 1.055, "  ")
        assertTrue(edited != null)
        assertEquals("BELOW", edited.condition)
        assertEquals(1.055, edited.targetPrice)
        assertTrue(edited.active)
        assertFalse(edited.triggered)
        assertTrue(edited.note.contains("1.05500"))
    }

    @Test
    fun clearTriggeredKeepsActiveAndPausedAndFormatsSafeCsvAndText() {
        val list = listOf(
            PriceAlertItem("a1", "FX:EURUSD", "BELOW", 1.07093, "=SUM(1,2), \"test\"", active = true, triggered = false),
            PriceAlertItem("t1", "BTCUSDT", "ABOVE", 52000.0, "Breakout hit", active = false, triggered = true),
            PriceAlertItem("p1", "AAPL", "BELOW", 190.0, "Wait dip", active = false, triggered = false),
        )
        val cleared = AlertsHelper.clearTriggered(list)
        assertEquals(listOf("a1", "p1"), cleared.map { it.id })
        assertEquals(1, AlertsHelper.countBadgeAlerts(cleared))

        val csv = AlertsHelper.formatAlertsCsv(list)
        assertTrue(csv.startsWith("id,symbol,condition,targetPrice,status,note\n"))
        assertTrue(csv.contains("1.07093"))
        assertTrue(csv.contains("\"'=SUM(1,2), \"\"test\"\"\""))
        assertTrue(csv.contains(",TRIGGERED,Breakout hit"))

        val text = AlertsHelper.formatAlertsTextReport(list)
        assertTrue(text.contains("3: 1 active, 1 triggered, 1 paused"))
        assertTrue(text.contains("- [ACTIVE] FX:EURUSD BELOW 1.07093"))
    }

    @Test
    fun bulkPauseAndResumePreserveTriggeredAlertsAndBadgeCount() {
        val list = sampleAlerts()
        val paused = AlertsHelper.pauseAllActive(list)
        assertEquals(AlertStatusCounts(total = 4, active = 0, triggered = 1, paused = 3), AlertsHelper.countByStatus(paused))
        assertEquals(0, AlertsHelper.countBadgeAlerts(paused))
        assertTrue(paused.first { it.id == "t1" }.triggered)

        val resumed = AlertsHelper.resumeAllPaused(paused)
        assertEquals(AlertStatusCounts(total = 4, active = 3, triggered = 1, paused = 0), AlertsHelper.countByStatus(resumed))
        assertEquals(3, AlertsHelper.countBadgeAlerts(resumed))
        assertTrue(resumed.first { it.id == "t1" }.triggered)
        assertFalse(resumed.first { it.id == "t1" }.active)
    }
}
