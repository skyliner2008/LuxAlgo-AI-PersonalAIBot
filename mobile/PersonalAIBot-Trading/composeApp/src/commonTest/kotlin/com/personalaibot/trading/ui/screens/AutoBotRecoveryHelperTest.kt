package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotRecoveryHelperTest {

    @Test
    fun computesExactRecoveryReturnAndTiers() {
        assertEquals(0.0, AutoBotRecoveryHelper.recoveryReturnPct(0.0), 1e-9)
        assertEquals(0.0, AutoBotRecoveryHelper.recoveryReturnPct(-5.0), 1e-9)
        assertTrue(abs(AutoBotRecoveryHelper.recoveryReturnPct(10.0) - (100.0 / 9.0)) < 1e-6)
        assertEquals(25.0, AutoBotRecoveryHelper.recoveryReturnPct(20.0), 1e-6)
        assertEquals(100.0, AutoBotRecoveryHelper.recoveryReturnPct(50.0), 1e-6)

        val trades = listOf(
            ClosedTradeRecord(id = "1", symbol = "BTCUSDT", side = "long", quantity = 0.1, entryPrice = 50_000.0, exitPrice = 54_000.0, netPnlUsd = 400.0, returnPct = 8.0),
            ClosedTradeRecord(id = "2", symbol = "ETHUSDT", side = "short", quantity = 1.0, entryPrice = 3_000.0, exitPrice = 2_400.0, netPnlUsd = 600.0, returnPct = 20.0),
            ClosedTradeRecord(id = "3", symbol = "SOLUSDT", side = "long", quantity = 10.0, entryPrice = 150.0, exitPrice = 130.0, netPnlUsd = -200.0, returnPct = -13.3),
        )
        val crit = AutoBotRecoveryHelper.evaluate(
            currentEquity = 90_000.0,
            maxDrawdownUsd = 10_000.0,
            maxDrawdownPct = 10.0,
            recentClosedTrades = trades,
        )
        assertEquals(RecoveryTier.CRITICAL, crit.tier)
        assertEquals(10_000.0, crit.profitToReclaimUsd, 1e-6)
        assertEquals(20, crit.avgWinTradesNeeded) // avg win = $500 -> ceil(10000/500) = 20

        val rebuild = AutoBotRecoveryHelper.evaluate(
            currentEquity = 95_000.0,
            maxDrawdownUsd = 5_000.0,
            maxDrawdownPct = 5.0,
            highWaterMarkUsd = 100_000.0,
        )
        assertEquals(RecoveryTier.REBUILD, rebuild.tier)
        assertNull(rebuild.avgWinTradesNeeded)
    }

    @Test
    fun guardsNonFiniteAndReclaimedHighWaterMark() {
        val safe = AutoBotRecoveryHelper.evaluate(
            currentEquity = 105_000.0,
            maxDrawdownUsd = Double.NaN,
            maxDrawdownPct = Double.POSITIVE_INFINITY,
            highWaterMarkUsd = 100_000.0,
        )
        assertEquals(RecoveryTier.SAFE, safe.tier)
        assertEquals(0.0, safe.drawdownPct, 1e-9)
        assertEquals(0.0, safe.requiredReturnPct, 1e-9)
        assertEquals(0.0, safe.profitToReclaimUsd, 1e-9)
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { AutoBotRecoveryHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRecoveryHelper.tierLabel(RecoveryTier.CRITICAL, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRecoveryHelper.maxDdLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRecoveryHelper.needGainLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRecoveryHelper.reclaimLabel(it) }.toSet().size)
    }
}
