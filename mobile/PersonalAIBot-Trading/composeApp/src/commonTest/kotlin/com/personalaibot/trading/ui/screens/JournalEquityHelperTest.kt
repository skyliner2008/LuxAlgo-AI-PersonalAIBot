package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class JournalEquityHelperTest {

    @Test
    fun buildEquityCurveHandlesEmptyChronologyDrawdownAndRollingWindow() {
        val empty = JournalEquityHelper.buildEquityCurve(emptyList(), initialCapital = 100_000.0, currentNetPnl = 0.0)
        assertEquals(listOf(100_000.0), empty.points)
        assertEquals(0, empty.tradeCount)
        assertEquals(0.0, empty.deltaUsd)
        assertEquals(0.0, empty.maxDrawdownUsd)

        // Newest-first input plus a non-finite record that must be dropped safely
        val newestFirst = listOf(
            ClosedTradeRecord("t3", "BTCUSDT", "long", 0.1, 60_000.0, 61_500.0, 150.0, 2.5, "TP HIT", 4.8, 3_000L),
            ClosedTradeRecord("bad", "ETHUSDT", "long", 1.0, 3_000.0, 3_000.0, Double.NaN, 0.0, "MANUAL", 0.0, 2_500L),
            ClosedTradeRecord("t2", "SPY", "short", 10.0, 500.0, 510.0, -100.0, -2.0, "SL HIT", 2.0, 2_000L),
            ClosedTradeRecord("t1", "AAPL", "long", 5.0, 200.0, 260.0, 300.0, 30.0, "TP HIT", 1.0, 1_000L),
        )
        // Simulate lifetime netPnl = 850.0 while recent window sums to 350.0 -> startEquity must align to 100,500.0
        val curve = JournalEquityHelper.buildEquityCurve(newestFirst, initialCapital = 100_000.0, currentNetPnl = 850.0)
        assertEquals(3, curve.tradeCount)
        assertEquals(listOf(100_500.0, 100_800.0, 100_700.0, 100_850.0), curve.points)
        assertTrue(abs(curve.peakEquity - 100_850.0) < 1e-6)
        assertTrue(abs(curve.maxDrawdownUsd - 100.0) < 1e-6)
        assertTrue(abs(curve.deltaUsd - 350.0) < 1e-6)
        assertTrue(abs(curve.endEquity - 100_850.0) < 1e-6)
    }

    @Test
    fun formatLedgerExportAndCsvEscapeCommasAndFormulaPrefixes() {
        val trades = listOf(
            ClosedTradeRecord("t1", "=CMD,AAPL", "long", 1.25, 1.07255, 1.07555, 30.0, 0.28, "TP,HIT", 0.5, 123456L),
        )
        val csv = JournalEquityHelper.formatLedgerCsv(trades)
        val lines = csv.lines()
        assertEquals(2, lines.size)
        assertEquals("Symbol,Side,Qty,Entry,Exit,Fees,NetPnL,ReturnPct,Reason,ClosedAtMs", lines[0])
        assertTrue(lines[1].startsWith("\"'=CMD,AAPL\",LONG,"), "Expected formula+comma safe escape, got: ${lines[1]}")
        assertTrue(lines[1].contains("\"TP,HIT\",123456"), "Expected quoted reason & timestamp, got: ${lines[1]}")

        val snapshot = JournalSnapshot(
            totalTrades = 1,
            closedTrades = 1,
            wins = 1,
            netPnl = 30.0,
            winRate = 1.0,
            profitFactor = null,
            edgeScore = 71.6,
            maxDrawdownUsd = 0.0,
            maxDrawdownPct = 0.0,
            recentClosedTrades = trades,
        )
        val export = JournalEquityHelper.formatLedgerExport(snapshot, "Prop 100K", initialCapital = 100_000.0)
        assertTrue(export.contains("PersonalAIBot-Trading — Paper Trade Ledger"))
        assertTrue(export.contains("Equity: $100,030.00"))
        assertTrue(export.contains("Edge: 71.6"))
        assertTrue(export.contains("Symbol,Side,Qty,Entry,Exit,Fees,NetPnL,ReturnPct,Reason,ClosedAtMs"))
    }
}
