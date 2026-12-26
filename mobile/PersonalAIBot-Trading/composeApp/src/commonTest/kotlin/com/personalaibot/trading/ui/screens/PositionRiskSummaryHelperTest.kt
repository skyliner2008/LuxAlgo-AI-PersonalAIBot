package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PositionRiskSummaryHelperTest {

    @Test
    fun aggregatesNotionalRiskToSlRewardRatioAndUnprotectedCount() {
        val positions = listOf(
            // Long BTC: entry 50000, SL 49000 (risk 1000*0.1 = 100), TP 52000 (rew 200)
            PositionItem(
                id = "p1",
                symbol = "BTCUSDT",
                side = "long",
                quantity = 0.1,
                marketValue = 5050.0,
                averageEntryPrice = 50000.0,
                currentPrice = 50500.0,
                takeProfit = 52000.0,
                stopLoss = 49000.0,
                unrealizedPnl = 50.0,
            ),
            // Short SOL: entry 150, SL 155 (risk 5*10 = 50), TP 140 (rew 100)
            PositionItem(
                id = "p2",
                symbol = "SOLUSDT",
                side = "short",
                quantity = 10.0,
                marketValue = 1480.0,
                averageEntryPrice = 150.0,
                currentPrice = 148.0,
                takeProfit = 140.0,
                stopLoss = 155.0,
                unrealizedPnl = 20.0,
            ),
            // Unprotected ETH without SL (notional fallback = 2 * 2500 = 5000)
            PositionItem(
                id = "p3",
                symbol = "ETHUSDT",
                side = "long",
                quantity = 2.0,
                marketValue = 0.0,
                averageEntryPrice = 2500.0,
                currentPrice = 2500.0,
                takeProfit = null,
                stopLoss = null,
                unrealizedPnl = -10.0,
            ),
            // Dust position ignored
            PositionItem(id = "dust", symbol = "BTCUSDT", side = "long", quantity = 1e-10, marketValue = 999.0),
        )
        val sum = PositionRiskSummaryHelper.summarize(positions)
        assertEquals(3, sum.positionCount)
        assertTrue(abs(sum.totalNotionalUsd - 11530.0) < 1e-4)
        assertTrue(abs(sum.totalUnrealizedPnlUsd - 60.0) < 1e-4)
        assertTrue(abs(sum.totalRiskToSlUsd - 150.0) < 1e-4)
        assertEquals(1, sum.unprotectedCount)
        assertNotNull(sum.weightedRewardRiskRatio)
        assertTrue(abs(sum.weightedRewardRiskRatio - 2.0) < 1e-4)
        assertEquals("$11.5K", PositionRiskSummaryHelper.formatCompactUsd(sum.totalNotionalUsd))
        assertEquals("+$60", PositionRiskSummaryHelper.formatCompactUsd(sum.totalUnrealizedPnlUsd, signed = true))
    }

    @Test
    fun treatsProfitLockedStopsAsZeroRiskAndHandlesEmpty() {
        val empty = PositionRiskSummaryHelper.summarize(emptyList())
        assertEquals(0, empty.positionCount)
        assertNull(empty.weightedRewardRiskRatio)

        val profitLocked = PositionRiskSummaryHelper.summarize(
            listOf(
                PositionItem(
                    id = "lock1",
                    symbol = "BTCUSDT",
                    side = "long",
                    quantity = 0.2,
                    averageEntryPrice = 50000.0,
                    currentPrice = 52000.0,
                    stopLoss = 51000.0, // above entry => zero loss risk
                    unrealizedPnl = 400.0,
                ),
            ),
        )
        assertEquals(0.0, profitLocked.totalRiskToSlUsd)
        assertEquals(0, profitLocked.unprotectedCount)
        assertNull(profitLocked.weightedRewardRiskRatio)
    }

    @Test
    fun providesFiveLanguageLabels() {
        val sample = PortfolioPositionRiskSummary(2, 12500.0, -85.0, 250.0, 1, 2.0)
        assertEquals(5, AppLang.entries.map { PositionRiskSummaryHelper.headerLabel(sample, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { PositionRiskSummaryHelper.unprotectedChip(1, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { PositionRiskSummaryHelper.exposureChip(sample, it) }.size)
        assertEquals(5, AppLang.entries.map { PositionRiskSummaryHelper.riskSlChip(sample, it) }.size)
    }
}
