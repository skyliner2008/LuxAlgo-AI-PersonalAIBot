package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertProximityHelperTest {

    @Test
    fun classifiesNearNormalFarAndCrossedAlerts() {
        val nearAbove = PriceAlertItem(id = "1", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 100.8, note = "", active = true)
        val pNear = AlertProximityHelper.evaluate(nearAbove, 100.0)
        assertNotNull(pNear)
        assertEquals(AlertProximityTier.NEAR, pNear.tier)
        assertTrue(pNear.isNear)
        assertTrue(abs(pNear.distancePct - 0.8) < 1e-6)

        val normalBelow = PriceAlertItem(id = "2", symbol = "EURUSD", condition = "BELOW", targetPrice = 0.97, note = "", active = true)
        val pNorm = AlertProximityHelper.evaluate(normalBelow, 1.0)
        assertNotNull(pNorm)
        assertEquals(AlertProximityTier.NORMAL, pNorm.tier)
        assertFalse(pNorm.isNear)
        assertTrue(abs(pNorm.distancePct - (-3.0)) < 1e-6)

        val farAbove = PriceAlertItem(id = "3", symbol = "NVDA", condition = "ABOVE", targetPrice = 120.0, note = "", active = true)
        val pFar = AlertProximityHelper.evaluate(farAbove, 100.0)
        assertNotNull(pFar)
        assertEquals(AlertProximityTier.FAR, pFar.tier)

        val crossed = PriceAlertItem(id = "4", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 99.0, note = "", active = true)
        val pCross = AlertProximityHelper.evaluate(crossed, 100.0)
        assertNotNull(pCross)
        assertEquals(AlertProximityTier.CROSSED, pCross.tier)
        assertFalse(pCross.isNear)

        assertEquals(1, AlertProximityHelper.countNear(listOf(nearAbove, normalBelow, farAbove, crossed), priceForSymbol = { 100.0 }))
    }

    @Test
    fun returnsNullForInactiveTriggeredOrInvalidPrices() {
        val paused = PriceAlertItem(id = "p", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 101.0, note = "", active = false)
        val trig = PriceAlertItem(id = "t", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 101.0, note = "", active = true, triggered = true)
        val zeroTarget = PriceAlertItem(id = "z", symbol = "BTCUSDT", condition = "ABOVE", targetPrice = 0.0, note = "", active = true)
        assertNull(AlertProximityHelper.evaluate(paused, 100.0))
        assertNull(AlertProximityHelper.evaluate(trig, 100.0))
        assertNull(AlertProximityHelper.evaluate(zeroTarget, 100.0))
        assertNull(AlertProximityHelper.evaluate(paused.copy(active = true), null))
        assertNull(AlertProximityHelper.evaluate(paused.copy(active = true), Double.NaN))
    }

    @Test
    fun providesDistinctFiveLanguageNearAndCrossedBadges() {
        val near = AlertProximity(distancePct = 0.5, absDistancePct = 0.5, tier = AlertProximityTier.NEAR, isNear = true)
        val crossed = AlertProximity(distancePct = -0.2, absDistancePct = 0.2, tier = AlertProximityTier.CROSSED, isNear = false)
        val normal = AlertProximity(distancePct = -2.4, absDistancePct = 2.4, tier = AlertProximityTier.NORMAL, isNear = false)

        assertEquals(5, AppLang.entries.map { AlertProximityHelper.badgeLabel(near, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AlertProximityHelper.badgeLabel(crossed, it) }.toSet().size)
        assertEquals("-2.40%", AlertProximityHelper.badgeLabel(normal, AppLang.EN))
        assertTrue(AlertProximityHelper.badgeLabel(near, AppLang.EN).contains("+0.50%"))
    }
}
