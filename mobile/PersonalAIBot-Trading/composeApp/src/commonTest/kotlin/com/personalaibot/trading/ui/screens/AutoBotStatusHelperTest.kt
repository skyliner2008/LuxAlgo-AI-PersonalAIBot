package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AutoBotStatusHelperTest {

    @Test
    fun evaluate_reportsReadyTargetProgressAndStopBasedRisk() {
        val positions = listOf(
            PositionItem(
                id = "p1",
                symbol = "BTCUSDT",
                side = "long",
                quantity = 0.2,
                marketValue = 18_000.0,
                averageEntryPrice = 90_000.0,
                currentPrice = 90_500.0,
                stopLoss = 88_500.0,
                unrealizedPnl = 100.0,
            ),
        )
        val res = AutoBotStatusHelper.evaluate(
            equityUsd = 100_000.0,
            dailyHeadroomUsd = 4_500.0,
            maxDailyLossUsd = 5_000.0,
            dailyLossPctUsed = 10.0,
            maxLossPctUsed = 5.0,
            breachedReason = null,
            killSwitchOn = false,
            maxPositionNotionalUsd = 25_000.0,
            riskPerTradePct = 0.75,
            positions = positions,
            realizedNetPnlUsd = 650.0,
            unrealizedPnlUsd = 100.0,
        )
        assertEquals(AutoBotBannerState.READY, res.bannerState)
        assertTrue(res.canResumeTrading)
        assertFalse(res.requiresResetAudit)
        assertEquals(90.0, res.dailyHeadroomRemainingPct)
        assertTrue(abs(res.dailyTargetUsd - 1_500.0) < 1e-6)
        assertTrue(abs(res.dailyTargetProgressPct - 50.0) < 1e-6)
        assertTrue(abs(res.openPositionRiskUsd - 300.0) < 1e-6)
        assertTrue(abs(res.exposureUtilizationPct - 72.0) < 1e-6)
    }

    @Test
    fun evaluate_prioritizesKillSwitchAndBreachOverCaution() {
        val kill = AutoBotStatusHelper.evaluate(
            equityUsd = 100_000.0,
            dailyHeadroomUsd = 5_000.0,
            maxDailyLossUsd = 5_000.0,
            dailyLossPctUsed = 0.0,
            maxLossPctUsed = 0.0,
            breachedReason = null,
            killSwitchOn = true,
            maxPositionNotionalUsd = 25_000.0,
            riskPerTradePct = 0.75,
            positions = emptyList(),
            realizedNetPnlUsd = 0.0,
            unrealizedPnlUsd = 0.0,
        )
        assertEquals(AutoBotBannerState.KILL_SWITCH, kill.bannerState)
        assertTrue(kill.requiresResetAudit)
        assertFalse(kill.canResumeTrading)

        val breached = AutoBotStatusHelper.evaluate(
            equityUsd = 94_000.0,
            dailyHeadroomUsd = 0.0,
            maxDailyLossUsd = 5_000.0,
            dailyLossPctUsed = 100.0,
            maxLossPctUsed = 60.0,
            breachedReason = "daily-loss",
            killSwitchOn = false,
            maxPositionNotionalUsd = 25_000.0,
            riskPerTradePct = 0.75,
            positions = emptyList(),
            realizedNetPnlUsd = -6_000.0,
            unrealizedPnlUsd = 0.0,
        )
        assertEquals(AutoBotBannerState.BREACHED, breached.bannerState)
        assertTrue(breached.requiresResetAudit)
        assertFalse(breached.canResumeTrading)
    }

    @Test
    fun evaluate_handlesCautionAndNaNInputsSafely() {
        val caution = AutoBotStatusHelper.evaluate(
            equityUsd = Double.NaN,
            dailyHeadroomUsd = 1_500.0,
            maxDailyLossUsd = 5_000.0,
            dailyLossPctUsed = Double.NaN,
            maxLossPctUsed = 30.0,
            breachedReason = null,
            killSwitchOn = false,
            maxPositionNotionalUsd = 0.0,
            riskPerTradePct = Double.NaN,
            positions = emptyList(),
            realizedNetPnlUsd = -500.0,
            unrealizedPnlUsd = Double.NaN,
        )
        assertEquals(AutoBotBannerState.CAUTION, caution.bannerState)
        assertTrue(abs(caution.dailyLossUsedPct - 70.0) < 1e-6)
        assertEquals(0.0, caution.dailyTargetProgressPct)
        assertTrue(caution.canResumeTrading)
    }
}
