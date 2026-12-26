package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AutoBotCooldownGuardHelperTest {

    private fun lossTrade(id: String, ts: Long): ClosedTradeRecord = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "LONG",
        quantity = 0.1,
        entryPrice = 50_000.0,
        exitPrice = 49_500.0,
        netPnlUsd = -50.0,
        returnPct = -1.0,
        closedAtMs = ts,
    )

    private fun winTrade(id: String, ts: Long): ClosedTradeRecord = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "LONG",
        quantity = 0.1,
        entryPrice = 50_000.0,
        exitPrice = 50_800.0,
        netPnlUsd = 80.0,
        returnPct = 1.6,
        closedAtMs = ts,
    )

    @Test
    fun recommendsActiveReduceSizeAndCooldownAcrossCompositeStates() {
        val active = AutoBotCooldownGuardHelper.evaluate(
            currentEquity = 100_000.0,
            maxDrawdownUsd = 1_500.0,
            maxDrawdownPct = 1.5,
            tradesNewestFirst = listOf(winTrade("w1", 200L), lossTrade("l1", 100L)),
        )
        assertEquals(AutoBotGuardAction.ACTIVE, active.action)
        assertEquals(1.0, active.sizeMultiplier)
        assertEquals(0, active.recommendedPauseMin)
        assertFalse(active.triggeredByStreak)
        assertFalse(active.triggeredByDrawdown)

        val reduceByStreak = AutoBotCooldownGuardHelper.evaluate(
            currentEquity = 100_000.0,
            maxDrawdownUsd = 2_000.0,
            maxDrawdownPct = 2.0,
            tradesNewestFirst = listOf(lossTrade("l2", 300L), lossTrade("l1", 200L), winTrade("w1", 100L)),
        )
        assertEquals(AutoBotGuardAction.REDUCE_SIZE, reduceByStreak.action)
        assertEquals(0.5, reduceByStreak.sizeMultiplier)
        assertEquals(15, reduceByStreak.recommendedPauseMin)
        assertTrue(reduceByStreak.triggeredByStreak)
        assertFalse(reduceByStreak.triggeredByDrawdown)

        val reduceByDd = AutoBotCooldownGuardHelper.evaluate(
            currentEquity = 94_000.0,
            maxDrawdownUsd = 6_000.0,
            maxDrawdownPct = 6.0,
            tradesNewestFirst = listOf(winTrade("w1", 300L)),
        )
        assertEquals(AutoBotGuardAction.REDUCE_SIZE, reduceByDd.action)
        assertTrue(reduceByDd.triggeredByDrawdown)
        assertFalse(reduceByDd.triggeredByStreak)

        val cooldown = AutoBotCooldownGuardHelper.evaluate(
            currentEquity = 88_000.0,
            maxDrawdownUsd = 12_000.0,
            maxDrawdownPct = 12.0,
            tradesNewestFirst = listOf(lossTrade("l3", 400L), lossTrade("l2", 300L), lossTrade("l1", 200L)),
        )
        assertEquals(AutoBotGuardAction.COOLDOWN, cooldown.action)
        assertEquals(0.0, cooldown.sizeMultiplier)
        assertEquals(60, cooldown.recommendedPauseMin)
        assertTrue(cooldown.triggeredByStreak)
        assertTrue(cooldown.triggeredByDrawdown)
    }

    @Test
    fun handlesEmptyTradesAndZeroDrawdownSafely() {
        val res = AutoBotCooldownGuardHelper.evaluate(
            currentEquity = 100_000.0,
            maxDrawdownUsd = 0.0,
            maxDrawdownPct = 0.0,
            tradesNewestFirst = emptyList(),
        )
        assertEquals(AutoBotGuardAction.ACTIVE, res.action)
        assertEquals(0, res.consecutiveLosses)
        assertEquals(0.0, res.drawdownPct)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val groups = listOf(
            AppLang.entries.map { AutoBotCooldownGuardHelper.cardTitle(it) },
            AppLang.entries.map { AutoBotCooldownGuardHelper.streakLabel(it) },
            AppLang.entries.map { AutoBotCooldownGuardHelper.ddLabel(it) },
            AppLang.entries.map { AutoBotCooldownGuardHelper.sizeLabel(it) },
        ) + AutoBotGuardAction.entries.map { act ->
            AppLang.entries.map { AutoBotCooldownGuardHelper.actionLabel(act, it) }
        }
        for (group in groups) {
            assertTrue(group.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, group.toSet().size)
        }
    }
}
