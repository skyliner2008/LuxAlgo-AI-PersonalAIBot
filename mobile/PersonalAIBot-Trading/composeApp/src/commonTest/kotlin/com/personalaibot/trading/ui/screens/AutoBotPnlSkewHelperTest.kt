package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotPnlSkewHelperTest {

    private fun trade(id: String, symbol: String, pnlUsd: Double) = ClosedTradeRecord(
        id = id,
        symbol = symbol,
        side = "long",
        quantity = 1.0,
        entryPrice = 100.0,
        exitPrice = 100.0 + pnlUsd,
        netPnlUsd = pnlUsd,
        returnPct = pnlUsd,
        closeReason = if (pnlUsd >= 0.0) "TP HIT" else "SL HIT",
        feesUsd = 0.0,
        closedAtMs = 1_700_000_000_000L,
    )

    @Test
    fun classifiesLotteryDrivenNegativeSkewAndBalanced() {
        val lottery = AutoBotPnlSkewHelper.summarize(
            listOf(
                trade("1", "BINANCE:BTCUSDT", 200.0), // 200 / 260 = 76.9%
                trade("2", "ETHUSDT", 30.0),
                trade("3", "SOLUSDT", 30.0),
                trade("4", "NVDA", -80.0),
            ),
        )
        assertEquals(PnlSkewState.LOTTERY_DRIVEN, lottery.state)
        assertEquals(4, lottery.validTrades)
        assertEquals(3, lottery.positiveCount)
        assertEquals(77, lottery.topWinSharePct)
        assertEquals("BTCUSDT", lottery.topWinSymbol)
        assertEquals(45.0, lottery.meanUsd)
        assertEquals(30.0, lottery.medianUsd)
        assertEquals(-20.0, lottery.netWithoutTopWinUsd)

        val negSkew = AutoBotPnlSkewHelper.summarize(
            listOf(
                trade("1", "BTCUSDT", 20.0),
                trade("2", "ETHUSDT", 20.0),
                trade("3", "SOLUSDT", 20.0),
                trade("4", "NVDA", -100.0),
            ),
        )
        assertEquals(PnlSkewState.NEGATIVE_SKEW, negSkew.state)
        assertEquals(-10.0, negSkew.meanUsd)
        assertEquals(20.0, negSkew.medianUsd)
        assertTrue(negSkew.skewGapUsd < -29.0)

        val balanced = AutoBotPnlSkewHelper.summarize(
            listOf(
                trade("1", "BTCUSDT", 40.0),
                trade("2", "ETHUSDT", 38.0),
                trade("3", "SOLUSDT", 36.0),
                trade("4", "NVDA", -32.0),
                trade("5", "AAPL", -30.0),
                trade("6", "MSFT", -28.0),
            ),
        )
        assertEquals(PnlSkewState.BALANCED, balanced.state)
        assertEquals(35, balanced.topWinSharePct)
        assertEquals(4.0, balanced.meanUsd)
        assertEquals(4.0, balanced.medianUsd)
    }

    @Test
    fun handlesEmptySingleWinAndNonFiniteTrades() {
        val empty = AutoBotPnlSkewHelper.summarize(
            listOf(trade("1", "BTCUSDT", Double.NaN)),
        )
        assertEquals(PnlSkewState.EMPTY, empty.state)
        assertEquals(0, empty.validTrades)
        assertNull(empty.topWinSymbol)

        val singleWin = AutoBotPnlSkewHelper.summarize(
            listOf(trade("1", "BTCUSDT", 50.0)),
        )
        assertEquals(PnlSkewState.BALANCED, singleWin.state)
        assertEquals(1, singleWin.positiveCount)
        assertEquals(100, singleWin.topWinSharePct)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val titles = AppLang.entries.map { AutoBotPnlSkewHelper.cardTitle(it) }
        val hints = AppLang.entries.map { AutoBotPnlSkewHelper.emptyHint(it) }
        assertEquals(AppLang.entries.size, titles.toSet().size)
        assertEquals(AppLang.entries.size, hints.toSet().size)

        for (state in PnlSkewState.entries) {
            val badges = AppLang.entries.map { AutoBotPnlSkewHelper.stateBadge(state, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val sample = AutoBotPnlSkewHelper.summarize(
            listOf(
                trade("1", "BTCUSDT", 200.0),
                trade("2", "ETHUSDT", 30.0),
                trade("3", "SOLUSDT", -50.0),
            ),
        )
        val metrics = AppLang.entries.map { AutoBotPnlSkewHelper.metricsText(sample, it) }
        assertEquals(AppLang.entries.size, metrics.toSet().size)
    }
}
