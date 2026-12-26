package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartCandlePatternHelperTest {

    private fun bar(open: Double, high: Double, low: Double, close: Double) = MarketBar(
        time = 1_700_000_000_000L,
        open = open,
        high = high,
        low = low,
        close = close,
    )

    @Test
    fun classifiesImpulseAndRejectionPinBars() {
        val impBull = ChartCandlePatternHelper.evaluateLatest(listOf(bar(101.0, 110.0, 100.0, 109.0)))
        assertNotNull(impBull)
        assertEquals(CandleMomentumPattern.IMPULSE_BULL, impBull.pattern)
        assertEquals(80.0, impBull.bodyRatioPct, 1e-6)

        val pinBull = ChartCandlePatternHelper.evaluateLatest(listOf(bar(108.0, 110.0, 100.0, 109.0)))
        assertNotNull(pinBull)
        assertEquals(CandleMomentumPattern.PIN_BULL, pinBull.pattern)
        assertEquals(80.0, pinBull.lowerWickPct, 1e-6)

        val pinBear = ChartCandlePatternHelper.evaluateLatest(listOf(bar(102.0, 110.0, 100.0, 101.0)))
        assertNotNull(pinBear)
        assertEquals(CandleMomentumPattern.PIN_BEAR, pinBear.pattern)
        assertEquals(80.0, pinBear.upperWickPct, 1e-6)
    }

    @Test
    fun classifiesDojiAndSkipsFlatOrEmptyBars() {
        val doji = ChartCandlePatternHelper.evaluateLatest(listOf(bar(105.0, 110.0, 100.0, 105.8)))
        assertNotNull(doji)
        assertEquals(CandleMomentumPattern.DOJI, doji.pattern)
        assertEquals(8.0, doji.bodyRatioPct, 1e-6)

        assertNull(ChartCandlePatternHelper.evaluateLatest(emptyList()))
        assertNull(ChartCandlePatternHelper.evaluateLatest(listOf(bar(100.0, 100.0, 100.0, 100.0))))
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForPinAndImpulse() {
        val pinBull = ChartCandlePatternHelper.evaluateLatest(listOf(bar(108.0, 110.0, 100.0, 109.0)))!!
        val impBear = ChartCandlePatternHelper.evaluateLatest(listOf(bar(109.0, 110.0, 100.0, 101.0)))!!
        val pinSet = AppLang.entries.map { ChartCandlePatternHelper.pillText(pinBull, it) }.toSet()
        val impSet = AppLang.entries.map { ChartCandlePatternHelper.pillText(impBear, it) }.toSet()
        assertEquals(5, pinSet.size)
        assertEquals(5, impSet.size)
        assertTrue(ChartCandlePatternHelper.pillText(pinBull, AppLang.EN).contains("PIN 80%"))
    }
}
