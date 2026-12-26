package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotSessionHelperTest {

    // 2026-12-26T00:00:00Z = 1_798_243_200_000L
    private val utcMidnightMs = 1_798_243_200_000L
    private val hourMs = 3_600_000L

    private fun trade(id: String, hourUtc: Int, pnl: Double, closedAtMs: Long = utcMidnightMs + hourUtc * hourMs) =
        ClosedTradeRecord(
            id = id,
            symbol = "BTCUSDT",
            side = "long",
            quantity = 0.1,
            entryPrice = 50000.0,
            exitPrice = 50000.0,
            netPnlUsd = pnl,
            returnPct = 1.0,
            closedAtMs = closedAtMs,
        )

    @Test
    fun classifiesUtcSessionsAndComputesParityMetrics() {
        val trades = listOf(
            trade("t1", 2, 200.0),   // Asia win
            trade("t2", 7, 100.0),   // Asia win (inf PF)
            trade("t3", 8, -80.0),   // London loss
            trade("t4", 13, 50.0),   // NY win
            trade("t5", 20, 0.0),    // NY breakeven
            trade("bad-ts", 0, 999.0, closedAtMs = 0L),
            trade("bad-nan", 4, Double.NaN),
        )
        val sum = AutoBotSessionHelper.summarize(trades)

        assertEquals(5, sum.validTrades)
        assertEquals(BotSessionId.ASIA, sum.bestSession)
        val asia = sum.buckets.first { it.session == BotSessionId.ASIA }
        val lon = sum.buckets.first { it.session == BotSessionId.LONDON }
        val ny = sum.buckets.first { it.session == BotSessionId.NY }

        assertEquals(2, asia.trades)
        assertEquals(300.0, asia.netPnlUsd)
        assertTrue(asia.profitFactorInfinite)
        assertEquals("∞", AutoBotSessionHelper.formatPf(asia))
        assertEquals("+$300", AutoBotSessionHelper.formatSignedUsd(asia.netPnlUsd))

        assertEquals(1, lon.trades)
        assertEquals(1, lon.losses)
        assertEquals("-80", lon.netPnlUsd.toInt().toString())
        assertEquals("-$80", AutoBotSessionHelper.formatSignedUsd(lon.netPnlUsd))

        assertEquals(2, ny.trades)
        assertEquals(1, ny.wins)
        assertEquals(1, ny.breakevens)
        assertEquals(50.0, ny.winRatePct)
    }

    @Test
    fun handlesEmptyAndInvalidTimestampsSafely() {
        val empty = AutoBotSessionHelper.summarize(emptyList())
        assertEquals(0, empty.validTrades)
        assertNull(empty.bestSession)
        assertNull(AutoBotSessionHelper.classifySession(0L))
        assertNull(AutoBotSessionHelper.classifySession(-1000L))
        assertEquals(BotSessionId.ASIA, AutoBotSessionHelper.classifySession(utcMidnightMs))
        assertEquals(BotSessionId.LONDON, AutoBotSessionHelper.classifySession(utcMidnightMs + 8 * hourMs))
        assertEquals(BotSessionId.NY, AutoBotSessionHelper.classifySession(utcMidnightMs + 13 * hourMs))
        assertEquals("—", AutoBotSessionHelper.formatSignedUsd(Double.NaN))
    }

    @Test
    fun providesFiveLanguageLabels() {
        assertEquals(5, AppLang.entries.map { AutoBotSessionHelper.cardTitle(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotSessionHelper.emptyHint(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotSessionHelper.bestTag(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotSessionHelper.sessionLabel(BotSessionId.NY, it) }.size)
    }
}
