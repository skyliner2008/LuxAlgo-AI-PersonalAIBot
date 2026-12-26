package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class AutoBotRrRealizationHelperTest {

    private fun trade(id: String, pnl: Double, reason: String = "MANUAL") = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
        closeReason = reason,
    )

    @Test
    fun classifiesOutperformOnTargetAndEarlyExitVsPlanned2R() {
        val out = AutoBotRrRealizationHelper.analyze(
            listOf(trade("w1", 240.0, "TP HIT"), trade("l1", -100.0, "SL HIT")),
        ) // 2.4R / 2.0R = 1.2x -> OUTPERFORM
        assertEquals(RrRealizationTier.OUTPERFORM, out.tier)
        assertEquals(1, out.tpHitCount)
        assertNotNull(out.captureRatio)
        assertEquals(1.2, out.captureRatio!!, 1e-6)

        val onTarget = AutoBotRrRealizationHelper.analyze(
            listOf(trade("w1", 160.0, "TP HIT"), trade("l1", -100.0, "SL HIT")),
        ) // 1.6R / 2.0R = 0.8x -> ON_TARGET
        assertEquals(RrRealizationTier.ON_TARGET, onTarget.tier)

        val early = AutoBotRrRealizationHelper.analyze(
            listOf(trade("w1", 80.0, "MANUAL"), trade("l1", -100.0, "SL HIT")),
        ) // 0.8R / 2.0R = 0.4x -> EARLY_EXIT
        assertEquals(RrRealizationTier.EARLY_EXIT, early.tier)
        assertEquals(1, early.manualExitCount)
        assertTrue((early.gapR ?: 0.0) < 0.0)
    }

    @Test
    fun returnsInsufficientWithoutBothWinAndLoss() {
        val winsOnly = AutoBotRrRealizationHelper.analyze(
            listOf(trade("w1", 100.0, "TP HIT"), trade("w2", 120.0, "TP HIT")),
        )
        assertEquals(RrRealizationTier.INSUFFICIENT, winsOnly.tier)

        val empty = AutoBotRrRealizationHelper.analyze(emptyList())
        assertEquals(RrRealizationTier.INSUFFICIENT, empty.tier)
        assertEquals(0, empty.totalTrades)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { AutoBotRrRealizationHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRrRealizationHelper.tierBadge(RrRealizationTier.EARLY_EXIT, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotRrRealizationHelper.captureLabel(it) }.toSet().size)
    }
}
