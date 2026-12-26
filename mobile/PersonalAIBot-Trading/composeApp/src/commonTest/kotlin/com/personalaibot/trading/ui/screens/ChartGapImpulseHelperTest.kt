package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartGapImpulseHelperTest {

    private fun bar(o: Double, h: Double, l: Double, c: Double, idx: Int) =
        MarketBar(1_700_000_000_000L + idx * 60_000L, o, h, l, c, 10.0)

    private fun baselineBars(count: Int = 18): MutableList<MarketBar> =
        MutableList(count) { i -> bar(100.0, 102.0, 98.0, 100.0, i) }

    @Test
    fun classifiesGapUpGapDownFlatAndCountsRecentGaps() {
        // Prior ATR(14) = 4.0, threshold = 0.35 * 4.0 = 1.4
        val upBars = baselineBars()
        upBars[15] = bar(102.5, 103.5, 99.5, 100.0, 15) // historical gap up (+2.5 vs 100), closes back at 100
        upBars.add(bar(104.0, 105.0, 103.0, 104.5, 18)) // latest gap up (+4.0 vs 100)
        val evalUp = ChartGapImpulseHelper.evaluate(upBars)
        assertNotNull(evalUp)
        assertEquals(ChartGapImpulseState.GAP_UP, evalUp.state)
        assertTrue(evalUp.gapPct > 3.9 && evalUp.gapPct < 4.1)
        assertTrue(evalUp.gapAtrRatio >= 0.45)
        assertEquals(2, evalUp.recentGapCount)

        val downBars = baselineBars()
        downBars.add(bar(97.0, 98.0, 96.0, 97.5, 18)) // -3.0 vs 100 => -0.75 ATR
        val evalDown = ChartGapImpulseHelper.evaluate(downBars)
        assertNotNull(evalDown)
        assertEquals(ChartGapImpulseState.GAP_DOWN, evalDown.state)
        assertTrue(evalDown.gapPct < -2.9 && evalDown.gapPct > -3.1)
        assertTrue(evalDown.gapAtrRatio >= 0.70)
        assertEquals(1, evalDown.recentGapCount)

        val flatBars = baselineBars()
        flatBars.add(bar(100.4, 102.0, 98.0, 100.2, 18)) // +0.4 vs 100 => 0.10 ATR
        val evalFlat = ChartGapImpulseHelper.evaluate(flatBars)
        assertNotNull(evalFlat)
        assertEquals(ChartGapImpulseState.FLAT, evalFlat.state)
        assertTrue(evalFlat.gapAtrRatio < ChartGapImpulseHelper.GAP_ATR_THRESHOLD)
        assertEquals(0, evalFlat.recentGapCount)
    }

    @Test
    fun guardsShortFlatZeroAndNonFiniteBars() {
        assertNull(ChartGapImpulseHelper.evaluate(emptyList()))
        assertNull(ChartGapImpulseHelper.evaluate(baselineBars(14)))
        assertNull(
            ChartGapImpulseHelper.evaluate(
                List(16) { i -> bar(100.0, 100.0, 100.0, 100.0, i) },
            ),
        )

        val zeroPrevClose = baselineBars()
        zeroPrevClose[zeroPrevClose.lastIndex] = bar(100.0, 102.0, 98.0, 0.0, 17)
        zeroPrevClose.add(bar(102.0, 103.0, 100.0, 101.0, 18))
        assertNull(ChartGapImpulseHelper.evaluate(zeroPrevClose))

        val nanCurrOpen = baselineBars()
        nanCurrOpen.add(bar(Double.NaN, 103.0, 100.0, 101.0, 18))
        assertNull(ChartGapImpulseHelper.evaluate(nanCurrOpen))
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val upBars = baselineBars().apply { add(bar(103.0, 104.0, 102.0, 103.5, 18)) }
        val dnBars = baselineBars().apply { add(bar(97.0, 98.0, 96.0, 97.5, 18)) }
        val flBars = baselineBars().apply { add(bar(100.2, 102.0, 98.0, 100.0, 18)) }
        val evals = listOfNotNull(
            ChartGapImpulseHelper.evaluate(upBars),
            ChartGapImpulseHelper.evaluate(dnBars),
            ChartGapImpulseHelper.evaluate(flBars),
        )
        assertEquals(3, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartGapImpulseHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
