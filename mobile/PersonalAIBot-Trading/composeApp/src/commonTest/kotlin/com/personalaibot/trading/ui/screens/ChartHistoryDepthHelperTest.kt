package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartHistoryDepthHelperTest {

    private fun barsOf(count: Int, stepMs: Long = 900_000L): List<MarketBar> =
        List(count) { idx ->
            MarketBar(
                time = 1_700_000_000_000L + idx * stepMs,
                open = 100.0,
                high = 101.0,
                low = 99.0,
                close = 100.5,
                volume = 10.0,
            )
        }

    @Test
    fun classifiesShallowStandardExpandedAndCapped() {
        val shallow = ChartHistoryDepthHelper.evaluate(barsOf(50, stepMs = 60_000L))
        assertNotNull(shallow)
        assertEquals(ChartHistoryDepthState.SHALLOW, shallow.state)
        assertEquals("49m", shallow.spanLabel)

        val standard = ChartHistoryDepthHelper.evaluate(barsOf(800, stepMs = 900_000L))
        assertNotNull(standard)
        assertEquals(ChartHistoryDepthState.STANDARD, standard.state)
        assertEquals("8d", standard.spanLabel)

        val expanded = ChartHistoryDepthHelper.evaluate(barsOf(1_500, stepMs = 3_600_000L))
        assertNotNull(expanded)
        assertEquals(ChartHistoryDepthState.EXPANDED, expanded.state)
        assertEquals(50, expanded.fillPct)
        assertEquals("2.1mo", expanded.spanLabel)

        val capped = ChartHistoryDepthHelper.evaluate(barsOf(3_000, stepMs = 86_400_000L))
        assertNotNull(capped)
        assertEquals(ChartHistoryDepthState.CAPPED, capped.state)
        assertEquals(100, capped.fillPct)
        assertEquals("8.2y", capped.spanLabel)
    }

    @Test
    fun returnsNullOnFewerThanTwoBarsAndHandlesZeroTimestamps() {
        assertNull(ChartHistoryDepthHelper.evaluate(emptyList()))
        assertNull(ChartHistoryDepthHelper.evaluate(barsOf(1)))

        val zeroTs = listOf(
            MarketBar(0L, 10.0, 11.0, 9.0, 10.0),
            MarketBar(0L, 10.0, 11.0, 9.0, 10.0),
        )
        val res = ChartHistoryDepthHelper.evaluate(zeroTs)
        assertNotNull(res)
        assertEquals(0L, res.spanMs)
        assertEquals("—", res.spanLabel)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOfNotNull(
            ChartHistoryDepthHelper.evaluate(barsOf(50)),
            ChartHistoryDepthHelper.evaluate(barsOf(400)),
            ChartHistoryDepthHelper.evaluate(barsOf(1_200)),
            ChartHistoryDepthHelper.evaluate(barsOf(3_000)),
        )
        assertEquals(4, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartHistoryDepthHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
