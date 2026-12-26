package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AlertStaleAgeHelperTest {

    private val nowMs = 1_800_000_000_000L
    private val tenDaysAgo = (nowMs - 10L * AlertStaleAgeHelper.DAY_MS).toString()
    private val twoDaysAgo = (nowMs - 2L * AlertStaleAgeHelper.DAY_MS).toString()

    private fun alert(
        id: String,
        target: Double,
        createdAt: String,
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = "BTCUSDT",
        condition = "ABOVE",
        targetPrice = target,
        note = "",
        active = active,
        triggered = triggered,
        createdAt = createdAt,
    )

    @Test
    fun flagsAgedFarAndBothSkippingInactiveAlerts() {
        val prices = mapOf("BTCUSDT" to 100.0)
        val summary = AlertStaleAgeHelper.summarize(
            alerts = listOf(
                alert("aged", target = 102.0, createdAt = tenDaysAgo), // >7d only
                alert("far", target = 115.0, createdAt = twoDaysAgo), // >10% only
                alert("both", target = 120.0, createdAt = tenDaysAgo), // BOTH
                alert("fresh", target = 103.0, createdAt = twoDaysAgo), // ok
                alert("paused", target = 150.0, createdAt = tenDaysAgo, active = false), // skipped
                alert("trig", target = 150.0, createdAt = tenDaysAgo, active = false, triggered = true), // skipped
            ),
            nowMs = nowMs,
            priceForSymbol = { prices[it] },
        )

        assertEquals(2, summary.agedCount)
        assertEquals(2, summary.farCount)
        assertEquals(3, summary.totalFlagged)
        assertEquals(10, summary.oldestAgeDays)
        assertEquals(AlertStaleReason.AGED, summary.reasonsById["aged"])
        assertEquals(AlertStaleReason.FAR, summary.reasonsById["far"])
        assertEquals(AlertStaleReason.BOTH, summary.reasonsById["both"])
        assertTrue(summary.hasCleanupHints)
    }

    @Test
    fun staysSilentOnFreshCloseAlertsAndEmptyList() {
        val prices = mapOf("BTCUSDT" to 100.0)
        val fresh = AlertStaleAgeHelper.summarize(
            alerts = listOf(alert("ok", target = 104.0, createdAt = twoDaysAgo)),
            nowMs = nowMs,
            priceForSymbol = { prices[it] },
        )
        assertFalse(fresh.hasCleanupHints)
        assertEquals(0, fresh.totalFlagged)

        val empty = AlertStaleAgeHelper.summarize(emptyList(), nowMs = nowMs, priceForSymbol = { null })
        assertFalse(empty.hasCleanupHints)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val s = AlertStaleAgeSummary(2, 1, setOf("a", "b"), 10, emptyMap())
        assertEquals(5, AppLang.entries.map { AlertStaleAgeHelper.cleanupBadgeLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AlertStaleAgeHelper.bannerText(s, it) }.toSet().size)
    }
}
