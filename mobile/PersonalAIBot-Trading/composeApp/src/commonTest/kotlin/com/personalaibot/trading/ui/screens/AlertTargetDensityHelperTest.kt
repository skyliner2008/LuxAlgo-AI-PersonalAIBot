package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AlertTargetDensityHelperTest {

    private fun alert(
        id: String,
        symbol: String,
        cond: String,
        price: Double,
        active: Boolean = true,
        triggered: Boolean = false,
    ) = PriceAlertItem(
        id = id,
        symbol = symbol,
        condition = cond,
        targetPrice = price,
        note = "",
        active = active,
        triggered = triggered,
    )

    @Test
    fun detectsRedundantCompactAndCleanSpacingPerBareSymbolAndSide() {
        val dup = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "BINANCE:BTCUSDT", "ABOVE", 100_000.0),
                alert("2", "btcusdt", "ABOVE", 100_150.0), // 0.15% -> redundant
                alert("3", "BTCUSDT", "BELOW", 100_100.0), // opposite side ignored in ABOVE pair
                alert("4", "BTCUSDT", "ABOVE", 100_120.0, triggered = true), // inactive ignored
            ),
        )
        assertEquals(AlertDensityState.REDUNDANT, dup.state)
        assertEquals(3, dup.totalActive)
        assertEquals(1, dup.comparedPairs)
        assertEquals(1, dup.redundantPairs)
        assertEquals("BTCUSDT", dup.tightestSymbol)
        val gap = dup.minGapPct
        assertNotNull(gap)
        assertTrue(gap > 0.14 && gap < 0.16)

        val compact = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "ETHUSDT", "ABOVE", 2_000.0),
                alert("2", "ETHUSDT", "ABOVE", 2_010.0), // 0.50% -> compact
            ),
        )
        assertEquals(AlertDensityState.COMPACT, compact.state)
        assertEquals(0, compact.redundantPairs)
        assertEquals(1, compact.compactPairs)

        val clean = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "SOLUSDT", "ABOVE", 100.0),
                alert("2", "SOLUSDT", "ABOVE", 103.0), // 3.0% -> clean
            ),
        )
        assertEquals(AlertDensityState.CLEAN, clean.state)
        assertEquals(0, clean.redundantPairs)
        assertEquals(0, clean.compactPairs)
    }

    @Test
    fun handlesEmptyDistinctSymbolsAndInvalidPrices() {
        val empty = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "BTCUSDT", "ABOVE", Double.NaN),
                alert("2", "BTCUSDT", "ABOVE", 0.0),
                alert("3", "BTCUSDT", "ABOVE", 100.0, active = false),
            ),
        )
        assertEquals(AlertDensityState.EMPTY, empty.state)
        assertNull(empty.minGapPct)

        val distinct = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "BTCUSDT", "ABOVE", 100_000.0),
                alert("2", "ETHUSDT", "ABOVE", 3_000.0),
            ),
        )
        assertEquals(AlertDensityState.CLEAN, distinct.state)
        assertEquals(0, distinct.comparedPairs)
        assertNull(distinct.minGapPct)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        for (state in AlertDensityState.entries) {
            val badges = AppLang.entries.map { AlertTargetDensityHelper.badgeLabel(state, it) }
            assertTrue(badges.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, badges.toSet().size)
        }

        val withPair = AlertTargetDensityHelper.summarize(
            listOf(
                alert("1", "BTCUSDT", "ABOVE", 100.0),
                alert("2", "BTCUSDT", "ABOVE", 100.1),
            ),
        )
        val pairTexts = AppLang.entries.map { AlertTargetDensityHelper.compactText(withPair, it) }
        assertEquals(AppLang.entries.size, pairTexts.toSet().size)

        val noPair = AlertTargetDensityHelper.summarize(
            listOf(alert("1", "BTCUSDT", "ABOVE", 100.0)),
        )
        val noPairTexts = AppLang.entries.map { AlertTargetDensityHelper.compactText(noPair, it) }
        assertEquals(AppLang.entries.size, noPairTexts.toSet().size)
    }
}
