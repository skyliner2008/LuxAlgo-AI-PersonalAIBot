package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertRearmReadyHelperTest {

    private fun alert(
        id: String,
        symbol: String = "BTCUSDT",
        condition: String = "ABOVE",
        target: Double = 100.0,
        triggered: Boolean = true,
        active: Boolean = false,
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
    fun evaluatesAboveAndBelowPullbackAndRefireTiers() {
        // Active (untriggered) alert is ignored
        assertNull(AlertRearmReadyHelper.evaluate(alert("a0", triggered = false, active = true), 95.0))

        // ABOVE: safe pullback > 0.1%, razor-thin pullback, exact boundary, still above
        val aboveReady = AlertRearmReadyHelper.evaluate(alert("a1", condition = "ABOVE", target = 100.0), 98.8)
        assertNotNull(aboveReady)
        assertEquals(AlertRearmStatus.READY, aboveReady.status)
        assertEquals(1.2, aboveReady.clearancePct!!, 1e-6)

        val aboveClose = AlertRearmReadyHelper.evaluate(alert("a2", condition = "ABOVE", target = 100.0), 99.96)
        assertNotNull(aboveClose)
        assertEquals(AlertRearmStatus.CLOSE, aboveClose.status)

        val aboveExact = AlertRearmReadyHelper.evaluate(alert("a3", condition = "ABOVE", target = 100.0), 100.0)
        assertNotNull(aboveExact)
        assertEquals(AlertRearmStatus.WILL_REFIRE, aboveExact.status)

        val aboveHot = AlertRearmReadyHelper.evaluate(alert("a4", condition = "ABOVE", target = 100.0), 101.4)
        assertNotNull(aboveHot)
        assertEquals(AlertRearmStatus.WILL_REFIRE, aboveHot.status)
        assertEquals(-1.4, aboveHot.clearancePct!!, 1e-6)

        // BELOW: safe bounce above target vs still below target
        val belowReady = AlertRearmReadyHelper.evaluate(alert("b1", condition = "BELOW", target = 100.0), 100.8)
        assertNotNull(belowReady)
        assertEquals(AlertRearmStatus.READY, belowReady.status)
        assertEquals(0.8, belowReady.clearancePct!!, 1e-6)

        val belowHot = AlertRearmReadyHelper.evaluate(alert("b2", condition = "BELOW", target = 100.0), 99.3)
        assertNotNull(belowHot)
        assertEquals(AlertRearmStatus.WILL_REFIRE, belowHot.status)
    }

    @Test
    fun handlesMissingPriceAndInvalidConditionAsUnknown() {
        val noPx = AlertRearmReadyHelper.evaluate(alert("u1"), null)
        assertNotNull(noPx)
        assertEquals(AlertRearmStatus.UNKNOWN, noPx.status)
        assertNull(noPx.clearancePct)

        val badCond = AlertRearmReadyHelper.evaluate(alert("u2", condition = "CROSS"), 95.0)
        assertNotNull(badCond)
        assertEquals(AlertRearmStatus.UNKNOWN, badCond.status)

        val zeroTarget = AlertRearmReadyHelper.evaluate(alert("u3", target = 0.0), 95.0)
        assertNotNull(zeroTarget)
        assertEquals(AlertRearmStatus.UNKNOWN, zeroTarget.status)

        assertNull(AlertRearmReadyHelper.rowPillLabel(noPx, AppLang.EN))
    }

    @Test
    fun summarizeCountsAndCollectsOnlyReadyIds() {
        val prices = mapOf(
            "BTCUSDT" to 98.8, // ABOVE 100 -> READY
            "ETHUSDT" to 100.0, // ABOVE 100 -> WILL_REFIRE
            "SOLUSDT" to 99.96, // ABOVE 100 -> CLOSE
        )
        val alerts = listOf(
            alert("r1", symbol = "BTCUSDT", condition = "ABOVE", target = 100.0),
            alert("w1", symbol = "ETHUSDT", condition = "ABOVE", target = 100.0),
            alert("c1", symbol = "SOLUSDT", condition = "ABOVE", target = 100.0),
            alert("u1", symbol = "NVDA", condition = "ABOVE", target = 100.0),
            alert("act", symbol = "BTCUSDT", triggered = false, active = true),
        )
        val summary = AlertRearmReadyHelper.summarize(alerts, priceForSymbol = { prices[it] })
        assertEquals(4, summary.triggeredCount)
        assertEquals(1, summary.readyCount)
        assertEquals(1, summary.closeCount)
        assertEquals(1, summary.willRefireCount)
        assertEquals(1, summary.unknownCount)
        assertEquals(listOf("r1"), summary.readyIds)
        assertEquals(4, summary.evalsById.size)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsAndPrecisionFormatting() {
        val ready = AlertRearmEval("r", AlertRearmStatus.READY, 1.2)
        val close = AlertRearmEval("c", AlertRearmStatus.CLOSE, 0.04)
        val refire = AlertRearmEval("w", AlertRearmStatus.WILL_REFIRE, -1.4)

        val readySet = AppLang.entries.map { AlertRearmReadyHelper.rowPillLabel(ready, it)!! }.toSet()
        val closeSet = AppLang.entries.map { AlertRearmReadyHelper.rowPillLabel(close, it)!! }.toSet()
        val refireSet = AppLang.entries.map { AlertRearmReadyHelper.rowPillLabel(refire, it)!! }.toSet()
        val batchSet = AppLang.entries.map { AlertRearmReadyHelper.rearmReadyLabel(2, it) }.toSet()

        assertEquals(5, readySet.size)
        assertEquals(5, closeSet.size)
        assertEquals(5, refireSet.size)
        assertEquals(5, batchSet.size)
        assertTrue(AlertRearmReadyHelper.rowPillLabel(ready, AppLang.EN)!!.contains("+1.2%"))
        assertTrue(AlertRearmReadyHelper.rowPillLabel(close, AppLang.EN)!!.contains("+0.04%"))
        assertTrue(AlertRearmReadyHelper.rowPillLabel(refire, AppLang.EN)!!.contains("-1.4%"))
    }
}
