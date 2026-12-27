package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotRegimeDriftHelperTest {

    private fun trade(id: String, pnl: Double, ts: Long) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
        closeReason = "MANUAL",
        feesUsd = 0.0,
        closedAtMs = ts,
    )

    @Test
    fun detectsImprovingDecayingAndStableChronologicalHalves() {
        // Out-of-order input should sort chronologically by closedAtMs
        val improving = AutoBotRegimeDriftHelper.summarize(
            listOf(
                trade("6", 120.0, 6_000L),
                trade("1", -80.0, 1_000L),
                trade("5", 90.0, 5_000L),
                trade("2", -60.0, 2_000L),
                trade("4", 110.0, 4_000L),
                trade("3", 20.0, 3_000L),
            ),
        )
        assertEquals(RegimeDriftState.IMPROVING, improving.state)
        assertEquals(6, improving.validTrades)
        assertNotNull(improving.older)
        assertNotNull(improving.recent)
        assertTrue(improving.expectancyDeltaUsd > 100.0)
        assertTrue(improving.winRateDeltaPp > 50.0)

        val decaying = AutoBotRegimeDriftHelper.summarize(
            listOf(
                trade("1", 100.0, 1_000L),
                trade("2", 120.0, 2_000L),
                trade("3", 80.0, 3_000L),
                trade("4", -90.0, 4_000L),
                trade("5", -70.0, 5_000L),
                trade("6", 10.0, 6_000L),
            ),
        )
        assertEquals(RegimeDriftState.DECAYING, decaying.state)
        assertTrue(decaying.expectancyDeltaUsd < -100.0)

        val stable = AutoBotRegimeDriftHelper.summarize(
            listOf(
                trade("1", 50.0, 1_000L),
                trade("2", -30.0, 2_000L),
                trade("3", 40.0, 3_000L),
                trade("4", 55.0, 4_000L),
                trade("5", -25.0, 5_000L),
                trade("6", 40.0, 6_000L),
            ),
        )
        assertEquals(RegimeDriftState.STABLE, stable.state)
    }

    @Test
    fun guardsLowSampleAndNonFiniteTrades() {
        val low = AutoBotRegimeDriftHelper.summarize(
            listOf(
                trade("1", 10.0, 1_000L),
                trade("2", Double.NaN, 2_000L),
                trade("3", -5.0, 3_000L),
                trade("4", 8.0, 4_000L),
                trade("5", 6.0, 5_000L),
            ),
        )
        assertEquals(RegimeDriftState.LOW_SAMPLE, low.state)
        assertEquals(4, low.validTrades)
        assertNull(low.older)
        assertNull(low.recent)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val titles = AppLang.entries.map { AutoBotRegimeDriftHelper.cardTitle(it) }
        val hints = AppLang.entries.map { AutoBotRegimeDriftHelper.emptyHint(it) }
        assertEquals(AppLang.entries.size, titles.toSet().size)
        assertEquals(AppLang.entries.size, hints.toSet().size)

        for (st in RegimeDriftState.entries) {
            val badges = AppLang.entries.map { AutoBotRegimeDriftHelper.stateBadge(st, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val sample = AutoBotRegimeDriftHelper.summarize(
            listOf(
                trade("1", -50.0, 1L), trade("2", -30.0, 2L), trade("3", 20.0, 3L),
                trade("4", 80.0, 4L), trade("5", 60.0, 5L), trade("6", 90.0, 6L),
            ),
        )
        val texts = AppLang.entries.map { AutoBotRegimeDriftHelper.metricsText(sample, it) }
        assertEquals(AppLang.entries.size, texts.toSet().size)
    }
}
