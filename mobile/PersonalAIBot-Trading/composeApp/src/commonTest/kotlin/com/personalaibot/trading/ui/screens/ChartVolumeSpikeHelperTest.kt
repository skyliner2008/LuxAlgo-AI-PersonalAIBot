package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartVolumeSpikeHelperTest {

    private fun buildBars(priorVolumes: List<Double>, latestVolume: Double): List<MarketBar> {
        val all = priorVolumes + latestVolume
        return all.mapIndexed { idx, vol ->
            MarketBar(
                time = 1_700_000_000_000L + idx * 60_000L,
                open = 100.0,
                high = 101.0,
                low = 99.0,
                close = 100.5,
                volume = vol,
            )
        }
    }

    @Test
    fun classifiesClimaxElevatedNormalAndDryStates() {
        val prior = List(20) { 100.0 }

        val climax = ChartVolumeSpikeHelper.evaluate(buildBars(prior, 280.0))
        assertNotNull(climax)
        assertEquals(ChartVolumeSpikeState.CLIMAX, climax.state)
        assertTrue(abs(climax.ratio - 2.8) < 1e-6)
        assertEquals(20, climax.baselineBars)

        val elevated = ChartVolumeSpikeHelper.evaluate(buildBars(prior, 175.0))
        assertNotNull(elevated)
        assertEquals(ChartVolumeSpikeState.ELEVATED, elevated.state)
        assertTrue(abs(elevated.ratio - 1.75) < 1e-6)

        val normal = ChartVolumeSpikeHelper.evaluate(buildBars(prior, 100.0))
        assertNotNull(normal)
        assertEquals(ChartVolumeSpikeState.NORMAL, normal.state)
        assertTrue(abs(normal.ratio - 1.0) < 1e-6)

        val dry = ChartVolumeSpikeHelper.evaluate(buildBars(prior, 40.0))
        assertNotNull(dry)
        assertEquals(ChartVolumeSpikeState.DRY, dry.state)
        assertTrue(abs(dry.ratio - 0.4) < 1e-6)
    }

    @Test
    fun returnsNullOnShortSeriesOrZeroAndSparseVolumes() {
        assertNull(ChartVolumeSpikeHelper.evaluate(buildBars(List(19) { 100.0 }, 200.0)))
        assertNull(ChartVolumeSpikeHelper.evaluate(buildBars(List(20) { 0.0 }, 0.0)))
        assertNull(ChartVolumeSpikeHelper.evaluate(buildBars(List(20) { 100.0 }, 0.0)))
        assertNull(ChartVolumeSpikeHelper.evaluate(buildBars(List(20) { Double.NaN }, 200.0)))

        val sparsePrior = List(15) { 0.0 } + List(5) { 100.0 }
        assertNull(ChartVolumeSpikeHelper.evaluate(buildBars(sparsePrior, 300.0)))

        val mixedPrior = List(8) { 0.0 } + List(12) { 100.0 }
        val valid = ChartVolumeSpikeHelper.evaluate(buildBars(mixedPrior, 260.0))
        assertNotNull(valid)
        assertEquals(12, valid.baselineBars)
        assertEquals(ChartVolumeSpikeState.CLIMAX, valid.state)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val prior = List(20) { 100.0 }
        val samples = listOf(280.0, 170.0, 105.0, 45.0)
        for (latest in samples) {
            val eval = ChartVolumeSpikeHelper.evaluate(buildBars(prior, latest))
            assertNotNull(eval)
            val labels = AppLang.entries.map { ChartVolumeSpikeHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
