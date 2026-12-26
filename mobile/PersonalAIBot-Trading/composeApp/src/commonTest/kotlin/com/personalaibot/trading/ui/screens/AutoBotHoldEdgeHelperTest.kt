package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotHoldEdgeHelperTest {

    private val base = 1_760_000_000_000L

    private fun trade(
        id: String,
        openedAtMs: Long,
        holdMs: Long,
        pnl: Double,
    ) = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 0.1,
        entryPrice = 100_000.0,
        exitPrice = 100_000.0,
        netPnlUsd = pnl,
        returnPct = pnl / 100.0,
        openedAtMs = openedAtMs,
        closedAtMs = if (openedAtMs > 0L) openedAtMs + holdMs else base + holdMs,
    )

    @Test
    fun bucketsAllFourDurationsAndSupportsLegacyPosIdFallback() {
        val summary = AutoBotHoldEdgeHelper.summarize(
            listOf(
                trade("t1", base, 5 * 60_000L, 40.0), // SCALP
                trade("pos-$base-2", 0L, 45 * 60_000L, 120.0), // INTRADAY via id fallback
                trade("t3", base, 6 * 3_600_000L, -80.0), // SWING
                trade("t4", base, 30 * 3_600_000L, -20.0), // POSITION
            ),
        )
        assertEquals(4, summary.validTrades)
        assertEquals(0, summary.skippedTrades)
        assertEquals(4, summary.rows.size)
        assertEquals(AutoBotHoldBucket.INTRADAY, summary.bestBucket)
        assertEquals(AutoBotHoldBucket.SWING, summary.weakBucket)
    }

    @Test
    fun skipsLegacyMissingTimestampsInvertedTimesAndNonFinitePnl() {
        val summary = AutoBotHoldEdgeHelper.summarize(
            listOf(
                trade("legacy-no-ts", 0L, 3_600_000L, 50.0),
                trade("inverted", base + 5_000L, -1_000L, 25.0),
                trade("nan-pnl", base, 60_000L, Double.NaN),
            ),
        )
        assertEquals(0, summary.validTrades)
        assertEquals(3, summary.skippedTrades)
        assertTrue(summary.rows.isEmpty())
        assertNull(summary.bestBucket)
        assertNull(summary.weakBucket)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForBucketsAndHeaders() {
        for (bucket in AutoBotHoldBucket.entries) {
            val labels = AppLang.entries.map { AutoBotHoldEdgeHelper.bucketLabel(bucket, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
        val titles = AppLang.entries.map { AutoBotHoldEdgeHelper.cardTitle(it) }
        assertEquals(AppLang.entries.size, titles.toSet().size)
        val bests = AppLang.entries.map { AutoBotHoldEdgeHelper.bestTag(it) }
        assertEquals(AppLang.entries.size, bests.toSet().size)
    }
}
