package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AutoBotSizingDriftHelperTest {

    private fun trade(id: String, qty: Double, entry: Double, closedAtMs: Long) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = qty,
        entryPrice = entry,
        exitPrice = entry + 1.0,
        netPnlUsd = 10.0,
        returnPct = 1.0,
        closedAtMs = closedAtMs,
    )

    @Test
    fun detectsConsistentDriftAndErraticLotSizing() {
        val consistent = AutoBotSizingDriftHelper.analyze(
            listOf(
                trade("1", 1.0, 1000.0, 100L),
                trade("2", 1.05, 1000.0, 200L),
                trade("3", 0.95, 1000.0, 300L),
            ),
        )
        assertEquals(SizingDriftTier.CONSISTENT, consistent.tier)
        assertTrue(consistent.cvPct <= AutoBotSizingDriftHelper.CONSISTENT_MAX_CV_PCT)
        assertFalse(consistent.isLatestSpike)

        val drift = AutoBotSizingDriftHelper.analyze(
            listOf(
                trade("1", 1.0, 1000.0, 100L),
                trade("2", 1.0, 1000.0, 200L),
                trade("3", 2.1, 1000.0, 300L), // avg=1366.7, 1.5x=2050 < 2100 -> DRIFT + latest spike!
            ),
        )
        assertEquals(SizingDriftTier.DRIFT, drift.tier)
        assertEquals(2.1, drift.maxMinRatio, 1e-6)
        assertTrue(drift.isLatestSpike)

        val erratic = AutoBotSizingDriftHelper.analyze(
            listOf(
                trade("1", 1.0, 1000.0, 100L),
                trade("2", 1.0, 1000.0, 200L),
                trade("3", 4.0, 1000.0, 300L), // 4.0x max/min & CV >= 60%
            ),
        )
        assertEquals(SizingDriftTier.ERRATIC, erratic.tier)
        assertTrue(erratic.maxMinRatio >= AutoBotSizingDriftHelper.ERRATIC_MIN_RATIO)
    }

    @Test
    fun guardsAgainstSmallSampleAndInvalidNotionals() {
        val small = AutoBotSizingDriftHelper.analyze(
            listOf(
                trade("1", 1.0, 1000.0, 100L),
                trade("2", 2.0, 1000.0, 200L),
                trade("bad", 0.0, 1000.0, 300L), // ignored
            ),
        )
        assertEquals(SizingDriftTier.INSUFFICIENT, small.tier)
        assertEquals(2, small.sampleCount)
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val titles = AppLang.entries.map { AutoBotSizingDriftHelper.titleLabel(it) }.toSet()
        val erraticBadges = AppLang.entries.map { AutoBotSizingDriftHelper.tierBadge(SizingDriftTier.ERRATIC, it) }.toSet()
        val latestLabels = AppLang.entries.map { AutoBotSizingDriftHelper.latestLabel(it) }.toSet()
        assertEquals(5, titles.size)
        assertEquals(5, erraticBadges.size)
        assertEquals(5, latestLabels.size)
    }
}
