package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartSqueezeHelperTest {

    private fun bar(i: Int, mid: Double, halfSpan: Double) = MarketBar(
        time = i.toLong() * 60_000L,
        open = mid,
        high = mid + halfSpan,
        low = mid - halfSpan,
        close = mid,
    )

    @Test
    fun detectsSqueezeAndExpansionAgainstAtr20() {
        val squeezeBars = List(25) { i ->
            val half = if (i < 20) 5.0 else 0.5 // early range=10, last 5 range=1 -> ratio << 0.6
            bar(i, 100.0, half)
        }
        val sqz = ChartSqueezeHelper.evaluate(squeezeBars)
        assertNotNull(sqz)
        assertEquals(ChartSqueezeState.SQUEEZE, sqz.state)
        assertTrue(sqz.ratio < ChartSqueezeHelper.SQUEEZE_MAX_RATIO)

        val expansionBars = List(25) { i ->
            val half = if (i < 20) 1.0 else 10.0 // early range=2, last 5 range=20 -> ratio >> 1.6
            bar(i, 100.0, half)
        }
        val exp = ChartSqueezeHelper.evaluate(expansionBars)
        assertNotNull(exp)
        assertEquals(ChartSqueezeState.EXPANSION, exp.state)
        assertTrue(exp.ratio > ChartSqueezeHelper.EXPANSION_MIN_RATIO)
    }

    @Test
    fun handlesNormalRegimeAndInsufficientBars() {
        val normalBars = List(25) { i -> bar(i, 100.0, 2.0) }
        val norm = ChartSqueezeHelper.evaluate(normalBars)
        assertNotNull(norm)
        assertEquals(ChartSqueezeState.NORMAL, norm.state)
        assertEquals(1.0, norm.ratio, 1e-3)

        assertNull(ChartSqueezeHelper.evaluate(List(20) { i -> bar(i, 100.0, 2.0) }))
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val sqz = ChartSqueezeEval(ChartSqueezeState.SQUEEZE, 0.42, 1.0, 2.4)
        val exp = ChartSqueezeEval(ChartSqueezeState.EXPANSION, 1.85, 4.0, 2.16)
        assertEquals(5, AppLang.entries.map { ChartSqueezeHelper.pillText(sqz, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { ChartSqueezeHelper.pillText(exp, it) }.toSet().size)
    }
}
