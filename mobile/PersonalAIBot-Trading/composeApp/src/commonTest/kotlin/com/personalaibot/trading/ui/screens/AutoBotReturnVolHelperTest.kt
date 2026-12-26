package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotReturnVolHelperTest {

    private fun trade(id: String, retPct: Double) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + retPct,
        netPnlUsd = retPct * 10.0,
        returnPct = retPct,
        closeReason = "TP HIT",
        feesUsd = 0.0,
        closedAtMs = 1_700_000_000_000L,
    )

    @Test
    fun classifiesSmoothVolatileAndTailRiskWithSharpeRatio() {
        val smooth = AutoBotReturnVolHelper.summarize(
            listOf(trade("1", 1.8), trade("2", 1.2), trade("3", 2.0), trade("4", 0.6), trade("5", 1.4)),
        )
        assertEquals(ReturnVolState.SMOOTH, smooth.state)
        assertEquals(5, smooth.validTrades)
        assertEquals(0, smooth.tailLossCount)
        val smoothSharpe = smooth.sharpePerTrade
        assertNotNull(smoothSharpe)
        assertTrue(smoothSharpe > 2.0)

        val tail = AutoBotReturnVolHelper.summarize(
            listOf(
                trade("1", 1.0),
                trade("2", 1.1),
                trade("3", 0.9),
                trade("4", 1.0),
                trade("5", 1.0),
                trade("6", -10.0), // >= 2σ negative tail outlier (n=6)
            ),
        )
        assertEquals(ReturnVolState.TAIL_RISK, tail.state)
        assertEquals(1, tail.tailLossCount)
        assertTrue(tail.worstReturnPct < -9.9)

        val vol = AutoBotReturnVolHelper.summarize(
            listOf(trade("1", 5.0), trade("2", -5.0), trade("3", 4.0), trade("4", -4.0)),
        )
        assertEquals(ReturnVolState.VOLATILE, vol.state)
        assertEquals(0, vol.tailLossCount)
    }

    @Test
    fun handlesEmptyShortAndNonFiniteReturns() {
        val empty = AutoBotReturnVolHelper.summarize(emptyList())
        assertEquals(ReturnVolState.EMPTY, empty.state)
        assertNull(empty.sharpePerTrade)

        val lowN = AutoBotReturnVolHelper.summarize(
            listOf(trade("1", 1.0), trade("2", Double.NaN), trade("3", 2.0)),
        )
        assertEquals(ReturnVolState.INSUFFICIENT, lowN.state)
        assertEquals(2, lowN.validTrades)
        assertNull(lowN.sharpePerTrade)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val titles = AppLang.entries.map { AutoBotReturnVolHelper.cardTitle(it) }
        val hints = AppLang.entries.map { AutoBotReturnVolHelper.emptyHint(it) }
        assertEquals(AppLang.entries.size, titles.toSet().size)
        assertEquals(AppLang.entries.size, hints.toSet().size)

        for (state in ReturnVolState.entries) {
            val badges = AppLang.entries.map { AutoBotReturnVolHelper.stateBadge(state, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val sample = AutoBotReturnVolHelper.summarize(
            listOf(trade("1", 1.8), trade("2", 1.2), trade("3", 2.0), trade("4", 0.6)),
        )
        val metrics = AppLang.entries.map { AutoBotReturnVolHelper.metricsText(sample, it) }
        assertEquals(AppLang.entries.size, metrics.toSet().size)
    }
}
