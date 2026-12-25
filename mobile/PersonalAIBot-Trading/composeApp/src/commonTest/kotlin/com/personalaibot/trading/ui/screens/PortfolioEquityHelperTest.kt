package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class PortfolioEquityHelperTest {

    private fun trade(id: String, pnl: Double, ts: Long): ClosedTradeRecord = ClosedTradeRecord(
        id = id,
        symbol = "BTCUSDT",
        side = "long",
        quantity = 0.1,
        entryPrice = 50_000.0,
        exitPrice = 50_000.0 + pnl * 10.0,
        netPnlUsd = pnl,
        returnPct = pnl / 1_000.0,
        closedAtMs = ts,
    )

    @Test
    fun returnsNoTradesWhenEmptyAndHandlesNonFiniteInputs() {
        val empty = PortfolioEquityHelper.summarize(emptyList(), initialCapital = 100_000.0, lifetimeNetPnl = 0.0)
        assertEquals(PortfolioRecoveryStatus.NO_TRADES, empty.status)
        assertEquals(0, empty.tradeCount)
        assertEquals(0.0, empty.maxDrawdownUsd)
        assertEquals(1, empty.normalizedPoints.size)

        val nanOnly = PortfolioEquityHelper.summarize(
            listOf(trade("bad", Double.NaN, 1_000L)),
            initialCapital = Double.NaN,
            lifetimeNetPnl = Double.POSITIVE_INFINITY,
        )
        assertEquals(PortfolioRecoveryStatus.NO_TRADES, nanOnly.status)
        assertTrue(nanOnly.startEquity.isFinite())
    }

    @Test
    fun computesNormalizedCurveDrawdownSeriesAndPeakStatus() {
        // Newest first: +400 (ts=3), -200 (ts=2), +300 (ts=1) -> equity: 100000 -> 100300 -> 100100 -> 100500
        val newestFirst = listOf(
            trade("t3", 400.0, 3_000L),
            trade("t2", -200.0, 2_000L),
            trade("t1", 300.0, 1_000L),
        )
        val res = PortfolioEquityHelper.summarize(newestFirst, initialCapital = 100_000.0, lifetimeNetPnl = 500.0)
        assertEquals(PortfolioRecoveryStatus.AT_PEAK, res.status)
        assertEquals(4, res.normalizedPoints.size)
        assertEquals(0f, res.normalizedPoints.first())
        assertEquals(1f, res.normalizedPoints.last())
        assertTrue(abs(res.maxDrawdownUsd - 200.0) < 0.01)
        assertEquals(1f, res.drawdownSeries[2]) // deepest DD at t2
        assertEquals(0f, res.drawdownSeries.last()) // back at high watermark
    }

    @Test
    fun computesRecoveringUnderwaterStatusRecoveryPctAndFiveLangLabels() {
        val recovering = PortfolioEquityHelper.summarize(
            listOf(trade("t2", -1_000.0, 2_000L), trade("t1", 2_000.0, 1_000L)),
            initialCapital = 100_000.0,
            lifetimeNetPnl = 1_000.0,
        )
        assertEquals(PortfolioRecoveryStatus.RECOVERING, recovering.status)
        assertTrue(recovering.currentDrawdownPct > 0.0 && recovering.currentDrawdownPct < 3.0)

        val underwater = PortfolioEquityHelper.summarize(
            listOf(trade("t2", -5_000.0, 2_000L), trade("t1", 1_000.0, 1_000L)),
            initialCapital = 100_000.0,
            lifetimeNetPnl = -4_000.0,
        )
        assertEquals(PortfolioRecoveryStatus.UNDERWATER, underwater.status)
        assertTrue(abs(underwater.maxDrawdownUsd - 5_000.0) < 0.01)
        assertTrue(abs(underwater.recoveryNeededPct - ((101_000.0 / 96_000.0) - 1.0) * 100.0) < 0.01)

        for (status in PortfolioRecoveryStatus.entries) {
            for (lang in AppLang.entries) {
                assertTrue(PortfolioEquityHelper.statusLabel(status, lang).isNotBlank())
            }
        }
        assertEquals("AT PEAK", PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.AT_PEAK, AppLang.EN))
        assertEquals("ทำจุดสูงสุด", PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.AT_PEAK, AppLang.TH))
        assertEquals("新高", PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.AT_PEAK, AppLang.ZH))
        assertEquals("ĐỈNH MỚI", PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.AT_PEAK, AppLang.VI))
        assertEquals("PUNCAK", PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.AT_PEAK, AppLang.ID))
    }
}
