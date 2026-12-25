package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class AutoBotCooldownHelperTest {

    private fun closed(id: String, pnl: Double, ts: Long): ClosedTradeRecord = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 0.1,
        entryPrice = 50_000.0,
        exitPrice = 50_000.0 + pnl * 10.0,
        netPnlUsd = pnl,
        returnPct = pnl / 1_000.0,
        closedAtMs = ts,
    )

    @Test
    fun returnsClearOnEmptyOrWinningOrBreakevenBrokenStreak() {
        assertEquals(CooldownSeverity.CLEAR, AutoBotCooldownHelper.evaluate(emptyList()).severity)

        val brokenByWin = listOf(
            closed("w", 50.0, 4_000L),
            closed("l1", -100.0, 3_000L),
            closed("l2", -100.0, 2_000L),
            closed("l3", -100.0, 1_000L),
        )
        assertEquals(CooldownSeverity.CLEAR, AutoBotCooldownHelper.evaluate(brokenByWin).severity)

        val brokenByBe = listOf(
            closed("l1", -80.0, 4_000L),
            closed("be", 0.0, 3_000L),
            closed("l2", -80.0, 2_000L),
            closed("l3", -80.0, 1_000L),
        )
        val resBe = AutoBotCooldownHelper.evaluate(brokenByBe)
        assertEquals(1, resBe.consecutiveLosses)
        assertEquals(CooldownSeverity.CLEAR, resBe.severity)
    }

    @Test
    fun detectsWarnAtTwoAndCooldownAtThreePlusWithNewestFirstOrdering() {
        // Unsorted input — must sort newest-first by closedAtMs
        val twoLosses = listOf(
            closed("w", 100.0, 1_000L),
            closed("l1", -50.0, 2_000L),
            closed("l2", -75.0, 3_000L),
        )
        val warn = AutoBotCooldownHelper.evaluate(twoLosses)
        assertEquals(CooldownSeverity.WARN, warn.severity)
        assertEquals(2, warn.consecutiveLosses)
        assertTrue(abs(warn.streakLossUsd - 125.0) < 0.01)
        assertEquals(15, warn.recommendedPauseMin)
        assertEquals(3_000L, warn.lastLossAtMs)

        val threeLosses = twoLosses + closed("l3", -25.0, 4_000L)
        val cooldown = AutoBotCooldownHelper.evaluate(threeLosses)
        assertEquals(CooldownSeverity.COOLDOWN, cooldown.severity)
        assertEquals(3, cooldown.consecutiveLosses)
        assertTrue(abs(cooldown.streakLossUsd - 150.0) < 0.01)
        assertEquals(60, cooldown.recommendedPauseMin)
    }

    @Test
    fun ignoresNonFinitePnlAndProvidesAllFiveLanguageLabels() {
        val mixed = listOf(
            closed("bad", Double.NaN, 5_000L),
            closed("l1", -40.0, 4_000L),
            closed("l2", -60.0, 3_000L),
        )
        val summary = AutoBotCooldownHelper.evaluate(mixed)
        assertEquals(CooldownSeverity.WARN, summary.severity)
        assertEquals(2, summary.consecutiveLosses)

        for (lang in AppLang.entries) {
            assertTrue(AutoBotCooldownHelper.title(summary, lang).contains("2"))
            assertTrue(AutoBotCooldownHelper.subtitle(summary, lang).contains("100.00"))
            assertTrue(AutoBotCooldownHelper.pauseButtonLabel(lang).isNotBlank())
            assertTrue(AutoBotCooldownHelper.auditRiskLabel(lang).isNotBlank())
        }
    }
}
