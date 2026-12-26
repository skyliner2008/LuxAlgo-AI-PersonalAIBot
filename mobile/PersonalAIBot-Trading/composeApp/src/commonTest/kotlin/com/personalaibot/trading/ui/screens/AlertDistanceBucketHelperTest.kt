package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AlertDistanceBucketHelperTest {

    private fun alert(
        id: String,
        symbol: String = "BTCUSDT",
        condition: String = "ABOVE",
        target: Double,
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = symbol,
        condition = condition,
        targetPrice = target,
        note = "",
        active = active,
        triggered = triggered,
    )

    @Test
    fun bucketsCrossedNearMidFarAndUnpricedSkippingInactive() {
        val prices = mapOf("BTCUSDT" to 100.0)
        val summary = AlertDistanceBucketHelper.summarize(
            alerts = listOf(
                alert("c1", target = 99.0, condition = "ABOVE"), // crossed
                alert("n1", target = 100.8, condition = "ABOVE"), // <=1% (0.8%)
                alert("m1", target = 103.0, condition = "ABOVE"), // 1-5% (3.0%)
                alert("f1", target = 110.0, condition = "ABOVE"), // >5% (10.0%)
                alert("u1", symbol = "SOLUSDT", target = 200.0), // unpriced
                alert("p1", target = 100.5, active = false), // paused skipped
                alert("t1", target = 100.5, active = false, triggered = true), // triggered skipped
            ),
            priceForSymbol = { prices[it] },
        )

        assertEquals(1, summary.crossedCount)
        assertEquals(1, summary.nearCount)
        assertEquals(1, summary.midCount)
        assertEquals(1, summary.farCount)
        assertEquals(1, summary.unpricedCount)
        assertEquals(4, summary.pricedTotal)
        assertEquals(5, summary.totalActive)
        assertEquals(50.0, summary.hotPct, 1e-6)
        assertTrue(summary.isHotCluster)

        val text = AlertDistanceBucketHelper.compactCountsText(summary, AppLang.EN)
        assertTrue(text.contains("HIT:1"))
        assertTrue(text.contains("≤1%:1"))
        assertTrue(text.contains("1-5%:1"))
        assertTrue(text.contains(">5%:1"))
        assertTrue(text.contains("?:1"))
    }

    @Test
    fun handlesCoolAndEmptyStatesWithoutFalseHotFlag() {
        val prices = mapOf("BTCUSDT" to 100.0)
        val cool = AlertDistanceBucketHelper.summarize(
            alerts = listOf(
                alert("m1", target = 103.0),
                alert("f1", target = 112.0),
            ),
            priceForSymbol = { prices[it] },
        )
        assertEquals(0, cool.crossedCount)
        assertEquals(0, cool.nearCount)
        assertEquals(0.0, cool.hotPct, 1e-6)
        assertFalse(cool.isHotCluster)

        val singleNear = AlertDistanceBucketHelper.summarize(
            alerts = listOf(alert("n1", target = 100.5)),
            priceForSymbol = { prices[it] },
        )
        assertEquals(100.0, singleNear.hotPct, 1e-6)
        assertFalse(singleNear.isHotCluster)

        val empty = AlertDistanceBucketHelper.summarize(emptyList()) { null }
        assertEquals(0, empty.totalActive)
        assertEquals(0, empty.pricedTotal)
        assertFalse(empty.isHotCluster)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val sections = AppLang.entries.map { AlertDistanceBucketHelper.sectionLabel(it) }.toSet()
        val hotBadges = AppLang.entries.map { AlertDistanceBucketHelper.hotBadgeLabel(it) }.toSet()
        assertEquals(5, sections.size)
        assertEquals(5, hotBadges.size)
    }
}
