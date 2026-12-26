package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotPayoffHelperTest {

    private fun trade(id: String, pnl: Double) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
    )

    @Test
    fun computesPositiveEdgeAndBreakEvenWinRate() {
        // 2 wins avg $200, 2 losses avg $100 -> payoff = 2.0R, BE WR = 33.33%, actual WR = 50% -> +16.67% margin
        val summary = AutoBotPayoffHelper.analyze(
            listOf(
                trade("1", 150.0),
                trade("2", 250.0),
                trade("3", -100.0),
                trade("4", -100.0),
            ),
        )
        assertEquals(4, summary.totalTrades)
        assertEquals(200.0, summary.avgWinUsd!!, 1e-6)
        assertEquals(100.0, summary.avgLossUsd!!, 1e-6)
        assertEquals(2.0, summary.payoffRatio!!, 1e-6)
        assertEquals(100.0 / 3.0, summary.breakEvenWinRatePct!!, 1e-4)
        assertEquals(50.0, summary.winRatePct!!, 1e-6)
        assertEquals(PayoffEdgeTier.POSITIVE_EDGE, summary.tier)
        assertEquals("2.00R", AutoBotPayoffHelper.formatPayoff(summary.payoffRatio))
    }

    @Test
    fun classifiesNegativeEdgeAndMarginal() {
        // 1 win $50, 3 losses $100 -> payoff=0.5R, BE WR=66.67%, WR=25% -> -41.67% (NEGATIVE_EDGE)
        val neg = AutoBotPayoffHelper.analyze(
            listOf(trade("1", 50.0), trade("2", -100.0), trade("3", -100.0), trade("4", -100.0)),
        )
        assertEquals(PayoffEdgeTier.NEGATIVE_EDGE, neg.tier)
        assertTrue(neg.expectancyUsd!! < 0.0)

        // 2 wins $100, 2 losses $100 -> payoff=1.0R, BE WR=50%, WR=50% -> 0% (MARGINAL)
        val marg = AutoBotPayoffHelper.analyze(
            listOf(trade("1", 100.0), trade("2", 100.0), trade("3", -100.0), trade("4", -100.0)),
        )
        assertEquals(PayoffEdgeTier.MARGINAL, marg.tier)
        assertEquals(0.0, marg.edgeMarginPct!!, 1e-6)
    }

    @Test
    fun handlesInsufficientSamplesAndDistinctFiveLanguageLabels() {
        val winsOnly = AutoBotPayoffHelper.analyze(listOf(trade("1", 100.0), trade("2", 50.0)))
        assertEquals(PayoffEdgeTier.INSUFFICIENT, winsOnly.tier)
        assertNull(winsOnly.payoffRatio)

        val empty = AutoBotPayoffHelper.analyze(emptyList())
        assertEquals(PayoffEdgeTier.INSUFFICIENT, empty.tier)

        val titles = AppLang.entries.map { AutoBotPayoffHelper.titleLabel(it) }.toSet()
        val posBadges = AppLang.entries.map { AutoBotPayoffHelper.tierBadge(PayoffEdgeTier.POSITIVE_EDGE, it) }.toSet()
        val negBadges = AppLang.entries.map { AutoBotPayoffHelper.tierBadge(PayoffEdgeTier.NEGATIVE_EDGE, it) }.toSet()
        assertEquals(5, titles.size)
        assertEquals(5, posBadges.size)
        assertEquals(5, negBadges.size)
    }
}
