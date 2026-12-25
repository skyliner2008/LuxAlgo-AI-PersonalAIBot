package com.personalaibot.trading.ui.screens

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChartRiskGuardHelperTest {

    @Test
    fun okAndNearHeadroomWarningStatesWorkAccurately() {
        val ok = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = 5_000.0,
            draftRiskUsd = 200.0,
            dailyHeadroomUsd = 2_000.0,
            maxPositionNotionalUsd = 20_000.0,
        )
        assertEquals(RiskGuardSeverity.OK, ok.severity)
        assertTrue(ok.canSubmit)
        assertTrue(ok.issues.isEmpty())
        assertEquals(25.0, ok.notionalUtilizationPct, 1e-6)
        assertEquals(10.0, ok.headroomUtilizationPct, 1e-6)

        val warn = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = 10_000.0,
            draftRiskUsd = 1_600.0,
            dailyHeadroomUsd = 2_000.0,
            maxPositionNotionalUsd = 20_000.0,
        )
        assertEquals(RiskGuardSeverity.WARNING, warn.severity)
        assertTrue(warn.canSubmit)
        assertEquals(RiskGuardIssue.NEAR_DAILY_HEADROOM, warn.primaryIssue)
    }

    @Test
    fun blocksNotionalCapAndDailyHeadroomBreaches() {
        val capBlock = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = 25_000.0,
            draftRiskUsd = 300.0,
            dailyHeadroomUsd = 3_000.0,
            maxPositionNotionalUsd = 20_000.0,
        )
        assertEquals(RiskGuardSeverity.BLOCKED, capBlock.severity)
        assertFalse(capBlock.canSubmit)
        assertTrue(capBlock.issues.contains(RiskGuardIssue.EXCEEDS_NOTIONAL_CAP))

        val hrBlock = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = 5_000.0,
            draftRiskUsd = 1_200.0,
            dailyHeadroomUsd = 1_000.0,
            maxPositionNotionalUsd = 20_000.0,
        )
        assertEquals(RiskGuardSeverity.BLOCKED, hrBlock.severity)
        assertFalse(hrBlock.canSubmit)
        assertTrue(hrBlock.issues.contains(RiskGuardIssue.EXCEEDS_DAILY_HEADROOM))
    }

    @Test
    fun blocksKillSwitchAccountBreachAndInvalidNotionalSafely() {
        val ks = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = 2_000.0,
            draftRiskUsd = 50.0,
            dailyHeadroomUsd = 2_000.0,
            maxPositionNotionalUsd = 20_000.0,
            killSwitchOn = true,
            accountBreached = true,
        )
        assertEquals(RiskGuardSeverity.BLOCKED, ks.severity)
        assertFalse(ks.canSubmit)
        assertEquals(RiskGuardIssue.KILL_SWITCH, ks.primaryIssue)
        assertTrue(ks.issues.contains(RiskGuardIssue.ACCOUNT_BREACHED))

        val bad = ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = Double.NaN,
            draftRiskUsd = Double.POSITIVE_INFINITY,
            dailyHeadroomUsd = 0.0,
            maxPositionNotionalUsd = 0.0,
        )
        assertEquals(RiskGuardSeverity.BLOCKED, bad.severity)
        assertTrue(bad.issues.contains(RiskGuardIssue.INVALID_NOTIONAL))
    }
}
