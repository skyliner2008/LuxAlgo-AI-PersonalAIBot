package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartWickPressureHelperTest {

    private fun bar(o: Double, h: Double, l: Double, c: Double, idx: Int) =
        MarketBar(1_700_000_000_000L + idx * 60_000L, o, h, l, c, 10.0)

    @Test
    fun classifiesBuySellIndecisionAndBalanced() {
        val buyRej = List(10) { i -> bar(108.0, 110.0, 100.0, 109.0, i) } // long lower wick
        val evalBuy = ChartWickPressureHelper.evaluate(buyRej)
        assertNotNull(evalBuy)
        assertEquals(ChartWickPressureState.BUY_REJECTION, evalBuy.state)
        assertEquals(10, evalBuy.sampleBars)
        assertTrue(evalBuy.lowerWickPct > 70.0)

        val sellRej = List(10) { i -> bar(102.0, 110.0, 100.0, 101.0, i) } // long upper wick
        val evalSell = ChartWickPressureHelper.evaluate(sellRej)
        assertNotNull(evalSell)
        assertEquals(ChartWickPressureState.SELL_REJECTION, evalSell.state)
        assertTrue(evalSell.upperWickPct > 70.0)

        val dojis = List(10) { i -> bar(105.0, 110.0, 100.0, 105.5, i) } // symmetric doji
        val evalDoji = ChartWickPressureHelper.evaluate(dojis)
        assertNotNull(evalDoji)
        assertEquals(ChartWickPressureState.INDECISION, evalDoji.state)
        assertEquals(10, evalDoji.dojiCount)

        val strongBody = List(10) { i -> bar(101.0, 110.0, 100.0, 109.0, i) }
        val evalBal = ChartWickPressureHelper.evaluate(strongBody)
        assertNotNull(evalBal)
        assertEquals(ChartWickPressureState.BALANCED, evalBal.state)
    }

    @Test
    fun guardsShortFlatAndNonFiniteBars() {
        assertNull(ChartWickPressureHelper.evaluate(emptyList()))
        assertNull(ChartWickPressureHelper.evaluate(List(4) { i -> bar(100.0, 105.0, 95.0, 102.0, i) }))
        assertNull(ChartWickPressureHelper.evaluate(List(10) { i -> bar(100.0, 100.0, 100.0, 100.0, i) }))

        val mixed = List(5) { i -> bar(101.0, 110.0, 100.0, 109.0, i) } +
            listOf(bar(Double.NaN, 110.0, 100.0, 105.0, 6))
        val res = ChartWickPressureHelper.evaluate(mixed)
        assertNotNull(res)
        assertEquals(5, res.sampleBars)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOfNotNull(
            ChartWickPressureHelper.evaluate(List(6) { i -> bar(108.0, 110.0, 100.0, 109.0, i) }),
            ChartWickPressureHelper.evaluate(List(6) { i -> bar(102.0, 110.0, 100.0, 101.0, i) }),
            ChartWickPressureHelper.evaluate(List(6) { i -> bar(105.0, 110.0, 100.0, 105.5, i) }),
            ChartWickPressureHelper.evaluate(List(6) { i -> bar(101.0, 110.0, 100.0, 109.0, i) }),
        )
        assertEquals(4, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartWickPressureHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
