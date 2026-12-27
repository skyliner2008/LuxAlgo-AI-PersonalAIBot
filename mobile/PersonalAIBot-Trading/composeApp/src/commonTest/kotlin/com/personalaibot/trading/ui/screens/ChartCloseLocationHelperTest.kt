package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartCloseLocationHelperTest {

    private fun bar(h: Double, l: Double, c: Double, idx: Int) =
        MarketBar(1_700_000_000_000L + idx * 60_000L, (h + l) * 0.5, h, l, c, 10.0)

    @Test
    fun classifiesAccumulationDistributionAndBalanced() {
        val accum = List(6) { i -> bar(110.0, 100.0, 108.5, i) } // CLV=0.85
        val evalAcc = ChartCloseLocationHelper.evaluate(accum)
        assertNotNull(evalAcc)
        assertEquals(ChartClvState.ACCUMULATION, evalAcc.state)
        assertEquals(6, evalAcc.highCloseCount)
        assertTrue(evalAcc.meanClvPct > 84.0)

        val dist = List(6) { i -> bar(110.0, 100.0, 101.5, i) } // CLV=0.15
        val evalDist = ChartCloseLocationHelper.evaluate(dist)
        assertNotNull(evalDist)
        assertEquals(ChartClvState.DISTRIBUTION, evalDist.state)
        assertEquals(6, evalDist.lowCloseCount)
        assertTrue(evalDist.meanClvPct < 16.0)

        val mid = List(6) { i -> bar(110.0, 100.0, 105.0, i) } // CLV=0.50
        val evalMid = ChartCloseLocationHelper.evaluate(mid)
        assertNotNull(evalMid)
        assertEquals(ChartClvState.BALANCED, evalMid.state)
        assertEquals(0, evalMid.highCloseCount)
        assertEquals(0, evalMid.lowCloseCount)
    }

    @Test
    fun guardsShortFlatAndNonFiniteBars() {
        assertNull(ChartCloseLocationHelper.evaluate(emptyList()))
        assertNull(ChartCloseLocationHelper.evaluate(List(4) { i -> bar(110.0, 100.0, 108.0, i) }))
        assertNull(ChartCloseLocationHelper.evaluate(List(6) { i -> bar(100.0, 100.0, 100.0, i) }))

        val mixed = List(5) { i -> bar(110.0, 100.0, 108.0, i) } +
            listOf(bar(Double.NaN, 100.0, 105.0, 6))
        val res = ChartCloseLocationHelper.evaluate(mixed)
        assertNotNull(res)
        assertEquals(5, res.sampleBars)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOfNotNull(
            ChartCloseLocationHelper.evaluate(List(5) { i -> bar(110.0, 100.0, 108.5, i) }),
            ChartCloseLocationHelper.evaluate(List(5) { i -> bar(110.0, 100.0, 101.5, i) }),
            ChartCloseLocationHelper.evaluate(List(5) { i -> bar(110.0, 100.0, 105.0, i) }),
        )
        assertEquals(3, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartCloseLocationHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
