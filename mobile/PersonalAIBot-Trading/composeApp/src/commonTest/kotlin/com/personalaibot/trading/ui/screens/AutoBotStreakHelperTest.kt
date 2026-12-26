package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals

class AutoBotStreakHelperTest {
    private fun tr(id: String, pnl: Double, closedAtMs: Long = 0L) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
        closedAtMs = closedAtMs,
    )

    @Test
    fun computesNewestFirstStreaksAndTiltTiers() {
        // Newest-first: L, L, W, W, W, BE, L, L, L, L (last 4 are oldest)
        val coolDown = AutoBotStreakHelper.analyze(
            listOf(
                tr("1", -50.0, 1000L),
                tr("2", -30.0, 900L),
                tr("3", 80.0, 800L),
                tr("4", 40.0, 700L),
                tr("5", 60.0, 600L),
                tr("6", 0.0, 500L), // breakeven breaks streak!
                tr("7", -10.0, 400L),
                tr("8", -10.0, 300L),
                tr("9", -10.0, 200L),
                tr("10", -10.0, 100L),
            ),
        )
        assertEquals(10, coolDown.totalTrades)
        assertEquals(StreakDirection.LOSS, coolDown.currentDirection)
        assertEquals(2, coolDown.currentCount)
        assertEquals(-80.0, coolDown.currentStreakPnlUsd, 1e-6)
        assertEquals(3, coolDown.maxWinStreak)
        assertEquals(4, coolDown.maxLossStreak)
        assertEquals(StreakTiltTier.COOL_DOWN, coolDown.tiltTier)
        assertEquals("2L", AutoBotStreakHelper.formatCurrentCode(coolDown))

        val tiltStop = AutoBotStreakHelper.analyze(
            listOf(tr("a", -20.0), tr("b", -15.0), tr("c", -25.0), tr("d", -10.0)),
        )
        assertEquals(StreakTiltTier.TILT_STOP, tiltStop.tiltTier)
        assertEquals(4, tiltStop.currentCount)

        val hotRun = AutoBotStreakHelper.analyze(
            listOf(tr("w1", 10.0), tr("w2", 20.0), tr("w3", 30.0), tr("l1", -5.0)),
        )
        assertEquals(StreakTiltTier.HOT_RUN, hotRun.tiltTier)
        assertEquals("3W", AutoBotStreakHelper.formatCurrentCode(hotRun))
    }

    @Test
    fun handlesEmptyAndBreakevenCurrentTrade() {
        val empty = AutoBotStreakHelper.analyze(emptyList())
        assertEquals(0, empty.totalTrades)
        assertEquals(StreakDirection.NONE, empty.currentDirection)
        assertEquals(StreakTiltTier.NEUTRAL, empty.tiltTier)
        assertEquals("—", AutoBotStreakHelper.formatCurrentCode(empty))

        val beLatest = AutoBotStreakHelper.analyze(listOf(tr("b", 0.0), tr("w1", 50.0), tr("w2", 40.0)))
        assertEquals(StreakDirection.NONE, beLatest.currentDirection)
        assertEquals(0, beLatest.currentCount)
        assertEquals(2, beLatest.maxWinStreak)
    }

    @Test
    fun allFiveLanguagesProduceDistinctStreakLabels() {
        assertEquals(5, AppLang.entries.map { AutoBotStreakHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotStreakHelper.currentLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotStreakHelper.maxWinLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotStreakHelper.maxLossLabel(it) }.toSet().size)
        StreakTiltTier.entries.forEach { tier ->
            val set = AppLang.entries.map { AutoBotStreakHelper.tierBadge(tier, it) }.toSet()
            assertEquals(5, set.size, "Expected 5 distinct labels for $tier, got $set")
        }
    }
}
