package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartMtfDivergenceHelperTest {

    private fun buildTrendBars(start: Double, step: Double, count: Int = 60): List<MarketBar> =
        List(count) { idx ->
            val close = start + idx * step
            MarketBar(
                time = 1_700_000_000_000L + idx * 60_000L,
                open = close - step * 0.5,
                high = close + 0.5,
                low = close - 0.5,
                close = close,
                volume = 100.0,
            )
        }

    private fun htf(vararg dirs: MtfTrendDirection): List<MtfTrendState> =
        dirs.mapIndexed { idx, dir -> MtfTrendState("H${idx + 1}", dir, 0.5) }

    @Test
    fun detectsAlignedBullAlignedBearDivergentAndNeutral() {
        val upBars = buildTrendBars(100.0, 1.0)
        val downBars = buildTrendBars(200.0, -1.0)

        val alignedBull = ChartMtfDivergenceHelper.evaluate(
            upBars,
            htf(MtfTrendDirection.BULL, MtfTrendDirection.BULL, MtfTrendDirection.NEUTRAL),
        )
        assertNotNull(alignedBull)
        assertEquals(MtfDivergenceState.ALIGNED_BULL, alignedBull.state)
        assertEquals(MtfTrendDirection.BULL, alignedBull.activeBias)
        assertEquals(MtfTrendDirection.BULL, alignedBull.htfBias)

        val alignedBear = ChartMtfDivergenceHelper.evaluate(
            downBars,
            htf(MtfTrendDirection.BEAR, MtfTrendDirection.BEAR, MtfTrendDirection.BEAR),
        )
        assertNotNull(alignedBear)
        assertEquals(MtfDivergenceState.ALIGNED_BEAR, alignedBear.state)

        val divergent = ChartMtfDivergenceHelper.evaluate(
            upBars,
            htf(MtfTrendDirection.BEAR, MtfTrendDirection.BEAR, MtfTrendDirection.BULL),
        )
        assertNotNull(divergent)
        assertEquals(MtfDivergenceState.DIVERGENT, divergent.state)

        val mixedHtf = ChartMtfDivergenceHelper.evaluate(
            upBars,
            htf(MtfTrendDirection.BULL, MtfTrendDirection.BEAR),
        )
        assertNotNull(mixedHtf)
        assertEquals(MtfDivergenceState.NEUTRAL, mixedHtf.state)
    }

    @Test
    fun returnsNullOnShortSeriesOrEmptyHtf() {
        assertNull(
            ChartMtfDivergenceHelper.evaluate(
                buildTrendBars(100.0, 1.0, count = 12),
                htf(MtfTrendDirection.BULL),
            ),
        )
        assertNull(ChartMtfDivergenceHelper.evaluate(buildTrendBars(100.0, 1.0), emptyList()))
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val upBars = buildTrendBars(100.0, 1.0)
        val downBars = buildTrendBars(200.0, -1.0)
        val evals = listOfNotNull(
            ChartMtfDivergenceHelper.evaluate(upBars, htf(MtfTrendDirection.BULL, MtfTrendDirection.BULL)),
            ChartMtfDivergenceHelper.evaluate(downBars, htf(MtfTrendDirection.BEAR, MtfTrendDirection.BEAR)),
            ChartMtfDivergenceHelper.evaluate(upBars, htf(MtfTrendDirection.BEAR, MtfTrendDirection.BEAR)),
            ChartMtfDivergenceHelper.evaluate(upBars, htf(MtfTrendDirection.BULL, MtfTrendDirection.BEAR)),
        )
        assertEquals(4, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartMtfDivergenceHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
