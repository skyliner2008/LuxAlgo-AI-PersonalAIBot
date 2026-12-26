package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class AutoBotExpectancyHelperTest {

    private fun tr(id: String, netPnlUsd: Double, feesUsd: Double) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 0.1,
        entryPrice = 100_000.0,
        exitPrice = 100_000.0,
        netPnlUsd = netPnlUsd,
        returnPct = 0.0,
        feesUsd = feesUsd,
    )

    @Test
    fun detectsHealthyHeavyDragFeeKilledAndNegativeGross() {
        val healthy = AutoBotExpectancyHelper.evaluate(
            listOf(tr("1", 100.0, 10.0), tr("2", -20.0, 10.0)),
        )
        assertEquals(FeeExpectancyState.HEALTHY, healthy.state)
        assertFalse(healthy.flippedByFees)
        assertEquals(40.0, healthy.netExpectancyUsd!!, 1e-6)
        assertEquals(50.0, healthy.grossExpectancyUsd!!, 1e-6)
        assertEquals(20.0, healthy.feeErosionPct!!, 1e-6)

        val drag = AutoBotExpectancyHelper.evaluate(
            listOf(tr("1", 20.0, 20.0), tr("2", 10.0, 20.0)),
        )
        assertEquals(FeeExpectancyState.HEAVY_DRAG, drag.state)
        assertTrue(drag.feeErosionPct!! >= 35.0)

        val killed = AutoBotExpectancyHelper.evaluate(
            listOf(tr("1", -5.0, 20.0), tr("2", 1.0, 20.0)),
        )
        assertEquals(FeeExpectancyState.FEE_KILLED, killed.state)
        assertTrue(killed.flippedByFees)
        assertTrue(killed.grossExpectancyUsd!! > 0.0)
        assertTrue(killed.netExpectancyUsd!! <= 0.0)

        val negGross = AutoBotExpectancyHelper.evaluate(
            listOf(tr("1", -50.0, 5.0), tr("2", -30.0, 5.0)),
        )
        assertEquals(FeeExpectancyState.NEGATIVE_GROSS, negGross.state)
    }

    @Test
    fun guardsEmptyAndNonFiniteInputs() {
        val empty = AutoBotExpectancyHelper.evaluate(emptyList())
        assertEquals(FeeExpectancyState.EMPTY, empty.state)
        assertEquals(0, empty.validTrades)

        val clean = AutoBotExpectancyHelper.evaluate(
            listOf(
                tr("1", Double.NaN, 99.0),
                tr("2", 20.0, Double.NaN),
            ),
        )
        assertEquals(1, clean.validTrades)
        assertEquals(0.0, clean.totalFeesUsd, 1e-6)
        assertNotNull(clean.grossExpectancyUsd)
    }

    @Test
    fun emitsDistinctFiveLanguageBadgesAndBridgeTexts() {
        for (state in FeeExpectancyState.entries) {
            val badges = AppLang.entries.map { AutoBotExpectancyHelper.stateBadge(state, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }
        val eval = AutoBotExpectancyHelper.evaluate(listOf(tr("1", 25.0, 5.0)))
        val bridges = AppLang.entries.map { AutoBotExpectancyHelper.bridgeText(eval, it) }
        assertEquals(AppLang.entries.size, bridges.toSet().size)
    }
}
