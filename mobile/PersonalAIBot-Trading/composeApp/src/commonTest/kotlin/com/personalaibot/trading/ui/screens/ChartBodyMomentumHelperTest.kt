package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartBodyMomentumHelperTest {

    private fun bar(o: Double, h: Double, l: Double, c: Double, idx: Int) =
        MarketBar(1_700_000_000_000L + idx * 60_000L, o, h, l, c, 10.0)

    @Test
    fun classifiesBullBearChoppyAndNeutralWithStreakLength() {
        val bull = listOf(
            bar(102.0, 105.0, 99.0, 100.0, 0),
            bar(100.0, 110.0, 99.0, 109.0, 1),
            bar(101.0, 111.0, 100.0, 110.0, 2),
            bar(102.0, 112.0, 101.0, 111.0, 3),
            bar(103.0, 113.0, 102.0, 112.0, 4),
        )
        val evalBull = ChartBodyMomentumHelper.evaluate(bull)
        assertNotNull(evalBull)
        assertEquals(ChartBodyMomentumState.BULL_IMPULSE, evalBull.state)
        assertEquals(1, evalBull.streakDirection)
        assertEquals(4, evalBull.streakLength)
        assertTrue(evalBull.meanBodyPct >= 55.0)

        val bear = listOf(
            bar(100.0, 105.0, 99.0, 104.0, 0),
            bar(109.0, 110.0, 100.0, 101.0, 1),
            bar(109.0, 110.0, 100.0, 101.0, 2),
            bar(109.0, 110.0, 100.0, 101.0, 3),
            bar(109.0, 110.0, 100.0, 101.0, 4),
        )
        val evalBear = ChartBodyMomentumHelper.evaluate(bear)
        assertNotNull(evalBear)
        assertEquals(ChartBodyMomentumState.BEAR_IMPULSE, evalBear.state)
        assertEquals(-1, evalBear.streakDirection)
        assertEquals(4, evalBear.streakLength)

        val choppy = List(6) { i -> bar(105.0, 110.0, 100.0, 106.0, i) }
        val evalChop = ChartBodyMomentumHelper.evaluate(choppy)
        assertNotNull(evalChop)
        assertEquals(ChartBodyMomentumState.CHOPPY, evalChop.state)
        assertTrue(evalChop.meanBodyPct < 35.0)

        val neutral = listOf(
            bar(101.0, 110.0, 100.0, 108.0, 0),
            bar(108.0, 110.0, 100.0, 102.0, 1),
            bar(102.0, 110.0, 100.0, 108.0, 2),
            bar(108.0, 110.0, 100.0, 102.0, 3),
            bar(102.0, 110.0, 100.0, 108.0, 4),
        )
        val evalNeutral = ChartBodyMomentumHelper.evaluate(neutral)
        assertNotNull(evalNeutral)
        assertEquals(ChartBodyMomentumState.NEUTRAL, evalNeutral.state)
        assertEquals(1, evalNeutral.streakLength)
    }

    @Test
    fun guardsShortFlatAndNonFiniteBars() {
        assertNull(ChartBodyMomentumHelper.evaluate(emptyList()))
        assertNull(ChartBodyMomentumHelper.evaluate(List(4) { i -> bar(100.0, 105.0, 95.0, 104.0, i) }))
        assertNull(ChartBodyMomentumHelper.evaluate(List(6) { i -> bar(100.0, 100.0, 100.0, 100.0, i) }))

        val mixed = List(5) { i -> bar(101.0, 110.0, 100.0, 109.0, i) } +
            listOf(bar(Double.NaN, 110.0, 100.0, 105.0, 6))
        val res = ChartBodyMomentumHelper.evaluate(mixed)
        assertNotNull(res)
        assertEquals(5, res.sampleBars)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOfNotNull(
            ChartBodyMomentumHelper.evaluate(List(5) { i -> bar(101.0, 110.0, 100.0, 109.0, i) }),
            ChartBodyMomentumHelper.evaluate(List(5) { i -> bar(109.0, 110.0, 100.0, 101.0, i) }),
            ChartBodyMomentumHelper.evaluate(List(5) { i -> bar(105.0, 110.0, 100.0, 106.0, i) }),
            ChartBodyMomentumHelper.evaluate(
                listOf(
                    bar(101.0, 110.0, 100.0, 108.0, 0),
                    bar(108.0, 110.0, 100.0, 102.0, 1),
                    bar(102.0, 110.0, 100.0, 108.0, 2),
                    bar(108.0, 110.0, 100.0, 102.0, 3),
                    bar(102.0, 110.0, 100.0, 108.0, 4),
                ),
            ),
        )
        assertEquals(4, evals.size)
        for (eval in evals) {
            val labels = AppLang.entries.map { ChartBodyMomentumHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
