package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class AutoBotFeeDragHelperTest {

    private fun trade(id: String, netPnlUsd: Double, feesUsd: Double) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + netPnlUsd + feesUsd,
        netPnlUsd = netPnlUsd,
        returnPct = 0.0,
        feesUsd = feesUsd,
    )

    @Test
    fun classifiesLowModerateAndHeavyFeeDragAccurately() {
        val low = AutoBotFeeDragHelper.analyze(
            listOf(trade("1", netPnlUsd = 95.0, feesUsd = 5.0)), // gross=100, fee=5%
        )
        assertEquals(FeeDragTier.LOW, low.tier)
        assertEquals(100.0, low.grossProfitUsd, 1e-6)
        assertNotNull(low.feeDragPct)
        assertEquals(5.0, low.feeDragPct!!, 1e-6)
        assertFalse(low.feeFlippedSign)

        val mod = AutoBotFeeDragHelper.analyze(
            listOf(trade("1", netPnlUsd = 80.0, feesUsd = 20.0)), // gross=100, fee=20%
        )
        assertEquals(FeeDragTier.MODERATE, mod.tier)
        assertEquals(20.0, mod.feeDragPct!!, 1e-6)

        val heavy = AutoBotFeeDragHelper.analyze(
            listOf(trade("1", netPnlUsd = 70.0, feesUsd = 30.0)), // gross=100, fee=30%
        )
        assertEquals(FeeDragTier.HEAVY, heavy.tier)
        assertEquals(30.0, heavy.feeDragPct!!, 1e-6)
    }

    @Test
    fun flagsFeeFlippedNegativeAndHandlesZeroGrossAndEmpty() {
        val flipped = AutoBotFeeDragHelper.analyze(
            listOf(
                trade("1", netPnlUsd = 10.0, feesUsd = 10.0), // gross=+20
                trade("2", netPnlUsd = -15.0, feesUsd = 5.0), // gross=-10, net=-5, grossNet=+10 -> FLIPPED!
            ),
        )
        assertTrue(flipped.feeFlippedSign)
        assertEquals(FeeDragTier.HEAVY, flipped.tier)
        assertEquals(10.0, flipped.grossNetUsd, 1e-6)
        assertEquals(-5.0, flipped.netPnlUsd, 1e-6)

        val zeroGrossWithFees = AutoBotFeeDragHelper.analyze(
            listOf(trade("1", netPnlUsd = -25.0, feesUsd = 5.0)),
        )
        assertEquals(FeeDragTier.HEAVY, zeroGrossWithFees.tier)
        assertEquals(100.0, zeroGrossWithFees.feeDragPct!!, 1e-6)

        val empty = AutoBotFeeDragHelper.analyze(emptyList())
        assertEquals(FeeDragTier.EMPTY, empty.tier)
        assertEquals(0, empty.totalTrades)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val titles = AppLang.entries.map { AutoBotFeeDragHelper.titleLabel(it) }.toSet()
        val heavyBadges = AppLang.entries.map { AutoBotFeeDragHelper.tierBadge(FeeDragTier.HEAVY, it) }.toSet()
        val flippedTags = AppLang.entries.map { AutoBotFeeDragHelper.flippedTag(it) }.toSet()
        assertEquals(5, titles.size)
        assertEquals(5, heavyBadges.size)
        assertEquals(5, flippedTags.size)
    }
}
