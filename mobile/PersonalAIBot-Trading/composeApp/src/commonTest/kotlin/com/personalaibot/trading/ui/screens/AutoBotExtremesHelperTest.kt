package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotExtremesHelperTest {

    private fun tr(id: String, symbol: String, pnl: Double, fees: Double, ts: Long) = ClosedTradeRecord(
        id = id,
        symbol = symbol,
        side = "long",
        quantity = 0.1,
        entryPrice = 100.0,
        exitPrice = 100.0,
        netPnlUsd = pnl,
        returnPct = 1.0,
        feesUsd = fees,
        closedAtMs = ts,
    )

    @Test
    fun computesBestWorstFeeDragAndStreaks() {
        val summary = AutoBotExtremesHelper.summarize(
            listOf(
                tr("1", "BTCUSDT", 200.0, 20.0, 1_000L),
                tr("2", "ETHUSDT", -50.0, 5.0, 2_000L),
                tr("3", "SOLUSDT", -80.0, 5.0, 3_000L),
                tr("4", "BTCUSDT", 90.0, 10.0, 4_000L),
                tr("5", "XAUUSD", 120.0, 10.0, 5_000L),
            ),
        )
        assertEquals(5, summary.tradeCount)
        assertEquals("1", summary.bestTrade?.id)
        assertEquals("3", summary.worstTrade?.id)
        assertEquals(50.0, summary.totalFeesUsd)
        // grossAbs = (200+20)+(50+5)+(80+5)+(90+10)+(120+10) = 590
        assertTrue(abs(summary.feeDragPct - (50.0 / 590.0 * 100.0)) < 1e-6)
        assertEquals(StreakKind.WIN, summary.activeStreakKind)
        assertEquals(2, summary.activeStreakCount)
        assertEquals(2, summary.maxWinStreak)
        assertEquals(2, summary.maxLossStreak)
    }

    @Test
    fun handlesEmptyTradesAndNonFinitePnlOrFees() {
        val empty = AutoBotExtremesHelper.summarize(emptyList())
        assertEquals(0, empty.tradeCount)
        assertNull(empty.bestTrade)
        assertNull(empty.worstTrade)
        assertEquals(StreakKind.NONE, empty.activeStreakKind)
        assertEquals("—", AutoBotExtremesHelper.streakPillText(empty, AppLang.EN))

        val filtered = AutoBotExtremesHelper.summarize(
            listOf(
                tr("bad", "BTCUSDT", Double.NaN, 10.0, 5_000L),
                tr("be", "BTCUSDT", 0.0, Double.NaN, 4_000L),
            ),
        )
        assertEquals(1, filtered.tradeCount)
        assertEquals(0.0, filtered.totalFeesUsd)
        assertEquals(StreakKind.FLAT, filtered.activeStreakKind)
        assertEquals(1, filtered.activeStreakCount)
    }

    @Test
    fun providesDistinctFiveLanguageLabels() {
        val win = AutoBotExtremesHelper.summarize(listOf(tr("1", "BTCUSDT", 100.0, 2.0, 1_000L)))
        assertEquals(5, AppLang.entries.map { AutoBotExtremesHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotExtremesHelper.bestLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotExtremesHelper.worstLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotExtremesHelper.feesLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotExtremesHelper.streakPillText(win, it) }.toSet().size)
    }
}
