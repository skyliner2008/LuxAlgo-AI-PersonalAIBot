package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartEmaStretchHelperTest {

    private fun flatBars(count: Int, price: Double = 100.0): List<MarketBar> =
        List(count) { idx ->
            MarketBar(
                time = 1_700_000_000_000L + idx * 60_000L,
                open = price,
                high = price + 0.5,
                low = price - 0.5,
                close = price,
                volume = 10.0,
            )
        }

    @Test
    fun classifiesBalancedExtendedHighAndExtendedLow() {
        val balanced = ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 100.5)
        assertNotNull(balanced)
        assertEquals(ChartEmaStretchState.BALANCED, balanced.state)
        assertEquals("+0.5%", ChartEmaStretchHelper.formatSignedPct(balanced.stretch20Pct))
        assertEquals("+0.5%", ChartEmaStretchHelper.formatSignedPct(balanced.stretch50Pct))

        val high = ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 103.0)
        assertNotNull(high)
        assertEquals(ChartEmaStretchState.EXTENDED_HIGH, high.state)
        assertEquals("+3.0%", ChartEmaStretchHelper.formatSignedPct(high.stretch20Pct))

        val low = ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 96.0)
        assertNotNull(low)
        assertEquals(ChartEmaStretchState.EXTENDED_LOW, low.state)
        assertEquals("-4.0%", ChartEmaStretchHelper.formatSignedPct(low.stretch50Pct))
    }

    @Test
    fun guardsShortSeriesAndNonPositiveActivePrice() {
        assertNull(ChartEmaStretchHelper.evaluate(emptyList()))
        assertNull(ChartEmaStretchHelper.evaluate(flatBars(ChartEmaStretchHelper.MIN_BARS - 1)))

        val fallback = ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = Double.NaN)
        assertNotNull(fallback)
        assertEquals(ChartEmaStretchState.BALANCED, fallback.state)
        assertEquals("0.0%", ChartEmaStretchHelper.formatSignedPct(-0.01))
        assertEquals("—", ChartEmaStretchHelper.formatSignedPct(Double.NaN))
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOfNotNull(
            ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 100.0),
            ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 104.0),
            ChartEmaStretchHelper.evaluate(flatBars(60, 100.0), activePrice = 96.0),
        )
        assertEquals(3, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartEmaStretchHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
