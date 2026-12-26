package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.RiskHudSnapshot
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MenuRiskGuardHelperTest {

    @Test
    fun classifiesSafeCautionCriticalAndLockedTiers() {
        val safe = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 4_500.0, dailyLossPctUsed = 10.0),
            killSwitchOn = false,
        )
        assertEquals(MenuRiskTier.SAFE, safe.tier)
        assertTrue(abs(safe.headroomPct - 90.0) < 1e-6)

        val caution = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 2_250.0, dailyLossPctUsed = 55.0),
            killSwitchOn = false,
        )
        assertEquals(MenuRiskTier.CAUTION, caution.tier)

        val critical = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 900.0, dailyLossPctUsed = 82.0),
            killSwitchOn = false,
        )
        assertEquals(MenuRiskTier.CRITICAL, critical.tier)

        val lockedByKill = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 5_000.0, dailyLossPctUsed = 0.0),
            killSwitchOn = true,
        )
        assertEquals(MenuRiskTier.LOCKED, lockedByKill.tier)

        val lockedByBreach = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 0.0, dailyLossPctUsed = 100.0, breached = "daily-loss"),
            killSwitchOn = false,
        )
        assertEquals(MenuRiskTier.LOCKED, lockedByBreach.tier)
        assertEquals("daily-loss", lockedByBreach.breachedReason)
    }

    @Test
    fun fallsBackToMaxDailyLossAndGuardsNonFiniteValues() {
        val fallback = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = 1_000.0, dailyLossPctUsed = 0.0),
            killSwitchOn = false,
            maxDailyLossUsd = 4_000.0,
        )
        assertTrue(abs(fallback.usedPct - 75.0) < 1e-6)
        assertEquals(MenuRiskTier.CRITICAL, fallback.tier)

        val bad = MenuRiskGuardHelper.evaluate(
            RiskHudSnapshot(dailyHeadroom = Double.NaN, dailyLossPctUsed = Double.NaN),
            killSwitchOn = false,
        )
        assertEquals(0.0, bad.remainingUsd)
        assertEquals(MenuRiskTier.CRITICAL, bad.tier)
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        val safe = MenuRiskGuardHelper.evaluate(RiskHudSnapshot(), killSwitchOn = false)
        assertEquals(5, AppLang.entries.map { MenuRiskGuardHelper.tierLabel(MenuRiskTier.SAFE, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuRiskGuardHelper.tierLabel(MenuRiskTier.LOCKED, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuRiskGuardHelper.killBadgeLabel(true, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuRiskGuardHelper.killBadgeLabel(false, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { MenuRiskGuardHelper.bufferLabel(safe, it) }.toSet().size)
    }
}
