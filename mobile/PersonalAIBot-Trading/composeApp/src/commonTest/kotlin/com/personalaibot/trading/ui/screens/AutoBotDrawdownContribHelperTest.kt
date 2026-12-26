package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotDrawdownContribHelperTest {

    private fun trade(
        id: String,
        symbol: String,
        pnl: Double,
        reason: String = "SL HIT",
    ) = ClosedTradeRecord(
        id = id,
        symbol = symbol,
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnl,
        netPnlUsd = pnl,
        returnPct = pnl,
        closeReason = reason,
        feesUsd = 0.0,
        closedAtMs = 1_700_000_000_000L,
    )

    @Test
    fun attributesConcentratedAndSpreadLossesWithRecoveryPace() {
        val conc = AutoBotDrawdownContribHelper.summarize(
            listOf(
                trade("1", "btcusdt", -150.0, "SL HIT"),
                trade("2", "ETHUSDT", -50.0, "MANUAL"),
                trade("3", "SOLUSDT", 80.0, "TP HIT"), // deficit = 200 - 80 = 120, ceil(120/80) = 2 wins
                trade("4", "XRPUSDT", Double.NaN, "SL HIT"), // ignored
            ),
        )
        assertEquals(DrawdownContribState.CONCENTRATED, conc.state)
        assertEquals(3, conc.validTrades)
        assertEquals(2, conc.lossTrades)
        assertEquals("BTCUSDT", conc.topLossSymbol)
        assertTrue(conc.topLossSymbolSharePct > 74.9 && conc.topLossSymbolSharePct < 75.1)
        assertEquals(ExitReasonBucket.SL, conc.topLossReason)
        assertEquals(2, conc.recoveryTradesNeeded)

        val spread = AutoBotDrawdownContribHelper.summarize(
            listOf(
                trade("1", "BTCUSDT", -100.0, "SL HIT"),
                trade("2", "ETHUSDT", -90.0, "SL HIT"),
                trade("3", "SOLUSDT", -60.0, "MANUAL"),
                trade("4", "AVAXUSDT", 300.0, "TP HIT"), // profitable overall
            ),
        )
        assertEquals(DrawdownContribState.SPREAD, spread.state)
        assertEquals("BTCUSDT", spread.topLossSymbol)
        assertTrue(spread.topLossSymbolSharePct < 60.0)
        assertEquals(0, spread.recoveryTradesNeeded)
    }

    @Test
    fun handlesEmptyZeroLossAndAllLossWithoutAvgWin() {
        val empty = AutoBotDrawdownContribHelper.summarize(emptyList())
        assertEquals(DrawdownContribState.EMPTY, empty.state)
        assertNull(empty.topLossSymbol)
        assertNull(empty.recoveryTradesNeeded)

        val winOnly = AutoBotDrawdownContribHelper.summarize(
            listOf(trade("1", "BTCUSDT", 120.0, "TP HIT")),
        )
        assertEquals(DrawdownContribState.ZERO_LOSS, winOnly.state)
        assertEquals(0, winOnly.recoveryTradesNeeded)

        val lossOnly = AutoBotDrawdownContribHelper.summarize(
            listOf(trade("1", "ETHUSDT", -100.0, "SL HIT")),
        )
        assertEquals(DrawdownContribState.CONCENTRATED, lossOnly.state)
        assertNull(lossOnly.recoveryTradesNeeded)
    }

    @Test
    fun emitsDistinctFiveLanguageStringsAcrossStatesAndLabels() {
        val titles = AppLang.entries.map { AutoBotDrawdownContribHelper.cardTitle(it) }
        val empties = AppLang.entries.map { AutoBotDrawdownContribHelper.emptyHint(it) }
        val zeros = AppLang.entries.map { AutoBotDrawdownContribHelper.zeroLossHint(it) }
        val topSyms = AppLang.entries.map { AutoBotDrawdownContribHelper.topSymbolLabel(it) }
        val topReasons = AppLang.entries.map { AutoBotDrawdownContribHelper.topReasonLabel(it) }
        assertEquals(AppLang.entries.size, titles.toSet().size)
        assertEquals(AppLang.entries.size, empties.toSet().size)
        assertEquals(AppLang.entries.size, zeros.toSet().size)
        assertEquals(AppLang.entries.size, topSyms.toSet().size)
        assertEquals(AppLang.entries.size, topReasons.toSet().size)

        for (st in DrawdownContribState.entries) {
            val badges = AppLang.entries.map { AutoBotDrawdownContribHelper.stateBadge(st, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val deficitSample = AutoBotDrawdownContribHelper.summarize(
            listOf(trade("1", "BTCUSDT", -150.0), trade("2", "ETHUSDT", 50.0)),
        )
        val recLabels = AppLang.entries.map { AutoBotDrawdownContribHelper.recoveryText(deficitSample, it) }
        assertEquals(AppLang.entries.size, recLabels.toSet().size)
    }
}
