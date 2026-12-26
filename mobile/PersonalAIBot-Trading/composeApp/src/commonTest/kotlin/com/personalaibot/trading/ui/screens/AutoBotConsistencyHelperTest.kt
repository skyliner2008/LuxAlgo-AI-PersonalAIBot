package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotConsistencyHelperTest {

    // 2026-12-01T10:00:00Z = 1_796_119_200_000L
    private val dec1Ms = 1_796_119_200_000L
    private val dayMs = 86_400_000L

    private fun trade(id: String, dayOffset: Long, pnl: Double, closedAtMs: Long = dec1Ms + dayOffset * dayMs) =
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
    fun matchesWebRiskConsistencyGateGoldenVectors() {
        assertEquals("2026-12-01", AutoBotConsistencyHelper.utcDayKey(dec1Ms))
        assertNull(AutoBotConsistencyHelper.utcDayKey(0L))

        val passGate = AutoBotConsistencyHelper.evaluate(
            listOf(trade("1", 0, 250.0), trade("2", 1, 250.0), trade("3", 2, 250.0), trade("4", 3, 250.0)),
        )
        assertEquals(ConsistencyGateStatus.PASS, passGate.status)
        assertTrue(passGate.payoutEligible)
        assertEquals(0.0, passGate.extraProfitNeededUsd)
        assertTrue(abs((passGate.bestDaySharePct ?: 0.0) - 25.0) < 1e-6)

        val warnGate = AutoBotConsistencyHelper.evaluate(
            listOf(trade("1", 0, 350.0), trade("2", 1, 350.0), trade("3", 2, 300.0)),
        )
        assertEquals(ConsistencyGateStatus.WARN, warnGate.status)
        assertFalse(warnGate.payoutEligible)

        val breachGate = AutoBotConsistencyHelper.evaluate(
            listOf(trade("1", 0, 600.0), trade("2", 1, 400.0)),
        )
        assertEquals(ConsistencyGateStatus.BREACH, breachGate.status)
        assertTrue(abs(breachGate.extraProfitNeededUsd - 1000.0) < 1e-6)
        assertEquals("+$1000", AutoBotConsistencyHelper.formatNeedMore(breachGate.extraProfitNeededUsd))

        val lossGate = AutoBotConsistencyHelper.evaluate(
            listOf(trade("1", 0, 300.0), trade("2", 1, -500.0)),
        )
        assertEquals(ConsistencyGateStatus.NO_PROFIT, lossGate.status)
        assertTrue(abs(lossGate.extraProfitNeededUsd - 1200.0) < 1e-6)
    }

    @Test
    fun ignoresNonFinitePnlAndInvalidTimestamps() {
        val sum = AutoBotConsistencyHelper.evaluate(
            listOf(
                trade("bad1", 0, Double.NaN),
                trade("bad2", 0, 500.0, closedAtMs = 0L),
            ),
        )
        assertEquals(0, sum.closedTrades)
        assertEquals(ConsistencyGateStatus.NO_PROFIT, sum.status)
        assertEquals("—", AutoBotConsistencyHelper.formatSharePct(null))
    }

    @Test
    fun providesFiveLanguageLabels() {
        val sample = AutoBotConsistencySummary(2, 2, ConsistencyGateStatus.BREACH, "2026-12-01", 600.0, 1000.0, 60.0, 30.0, 1000.0, false)
        assertEquals(5, AppLang.entries.map { AutoBotConsistencyHelper.titleLabel(it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotConsistencyHelper.statusLabel(ConsistencyGateStatus.BREACH, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { AutoBotConsistencyHelper.footerHint(sample, it) }.toSet().size)
    }
}
