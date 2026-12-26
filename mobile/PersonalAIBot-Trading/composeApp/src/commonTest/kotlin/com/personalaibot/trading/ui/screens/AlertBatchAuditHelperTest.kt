package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AlertBatchAuditHelperTest {

    private val nowMs = 1_766_700_000_000L

    @Test
    fun pausesOnlyActiveUntriggeredCrossedAlerts() {
        val alerts = listOf(
            PriceAlertItem(id = "c1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 50000.0, note = "crossed up", active = true, triggered = false),
            PriceAlertItem(id = "c2", symbol = "FX:EURUSD", condition = "BELOW", targetPrice = 1.10500, note = "crossed down", active = true, triggered = false),
            PriceAlertItem(id = "ok1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 55000.0, note = "still live", active = true, triggered = false),
            PriceAlertItem(id = "p1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 49000.0, note = "already paused", active = false, triggered = false),
            PriceAlertItem(id = "t1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 48000.0, note = "already triggered", active = false, triggered = true),
        )
        val prices = mapOf("BTCUSDT" to 50500.0, "FX:EURUSD" to 1.10100)
        val (updated, pausedCount) = AlertBatchAuditHelper.pauseCrossedFromPrices(alerts, nowMs) { prices[it] }

        assertEquals(2, pausedCount)
        assertFalse(updated[0].active)
        assertFalse(updated[0].triggered)
        assertFalse(updated[1].active)
        assertTrue(updated[2].active)
        assertFalse(updated[3].active)
        assertTrue(updated[4].triggered)
        assertFalse(updated[4].active)
    }

    @Test
    fun guardsStaleIdsEmptySummaryAndDeduplicatesTargets() {
        val alerts = listOf(
            PriceAlertItem(id = "dup", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "dup", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.0, note = "", active = true, triggered = false),
            PriceAlertItem(id = "tr", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.0, note = "", active = false, triggered = true),
        )
        val staleSummary = AlertAuditSummary(
            crossedIds = setOf("dup", "tr", "ghost"),
            staleTriggeredIds = emptySet(),
            crossedCount = 3,
            staleTriggeredCount = 0,
        )
        assertEquals(listOf("dup"), AlertBatchAuditHelper.crossedIdsToPause(alerts, staleSummary))

        val emptySummary = AlertAuditSummary(emptySet(), emptySet(), 0, 0)
        val (unchanged, zeroPaused) = AlertBatchAuditHelper.pauseCrossed(alerts, emptySummary)
        assertEquals(0, zeroPaused)
        assertEquals(alerts, unchanged)
    }

    @Test
    fun providesDistinctFiveLanguagePauseLabels() {
        val labels = AppLang.entries.map { AlertBatchAuditHelper.pauseCrossedLabel(3, it) }
        assertEquals(5, labels.toSet().size)
        assertTrue(labels.all { it.contains("3") })
        assertTrue(AlertBatchAuditHelper.pauseCrossedLabel(-5, AppLang.EN).contains("0"))
    }
}
