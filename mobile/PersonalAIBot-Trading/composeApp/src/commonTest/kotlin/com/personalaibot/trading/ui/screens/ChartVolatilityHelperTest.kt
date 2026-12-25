package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChartVolatilityHelperTest {

    private fun bar(idx: Int, high: Double, low: Double, close: Double = 100.0): MarketBar = MarketBar(
        time = idx * 60_000L,
        open = close,
        high = high,
        low = low,
        close = close,
        volume = 1_000.0,
    )

    @Test
    fun returnsUnknownForInsufficientOrInvalidBars() {
        val tooFew = (0 until ChartVolatilityHelper.MIN_BARS - 1).map { bar(it, 101.0, 99.0) }
        val resShort = ChartVolatilityHelper.classify(tooFew)
        assertFalse(resShort.valid)
        assertEquals(VolatilityRegime.UNKNOWN, resShort.regime)
        assertEquals("—", ChartVolatilityHelper.formatAtrPct(resShort))

        val corrupted = buildList {
            repeat(12) { add(bar(it, 101.0, 99.0)) }
            add(bar(12, Double.NaN, 99.0))
            add(bar(13, 98.0, 102.0)) // inverted
            add(bar(14, 101.0, 99.0, close = 0.0)) // non-positive close
            add(bar(15, Double.POSITIVE_INFINITY, 99.0))
        }
        val resCorrupt = ChartVolatilityHelper.classify(corrupted)
        assertFalse(resCorrupt.valid)
        assertEquals(VolatilityRegime.UNKNOWN, resCorrupt.regime)
    }

    @Test
    fun classifiesCalmNormalExpandingAndSpikeRegimes() {
        val steady = (0 until 30).map { bar(it, 101.0, 99.0, 100.0) }
        val normal = ChartVolatilityHelper.classify(steady, currentPrice = 100.0)
        assertTrue(normal.valid)
        assertEquals(VolatilityRegime.NORMAL, normal.regime)
        assertTrue(abs(normal.atrPct - 2.0) < 0.05)

        // currentPrice override scales atrPct cleanly
        val doubledRef = ChartVolatilityHelper.classify(steady, currentPrice = 200.0)
        assertTrue(abs(doubledRef.atrPct - 1.0) < 0.05)

        // 2 wide bars after 25 steady bars -> Wilder ATR expands into [1.25, 1.75)
        val expandingBars = (0 until 25).map { bar(it, 101.0, 99.0, 100.0) } +
            (25 until 27).map { bar(it, 106.0, 94.0, 100.0) }
        val expanding = ChartVolatilityHelper.classify(expandingBars, currentPrice = 100.0)
        assertEquals(VolatilityRegime.EXPANDING, expanding.regime)
        assertTrue(expanding.expansionRatio >= 1.25 && expanding.expansionRatio < 1.75)

        // 5 wide bars after 25 steady bars -> SPIKE (>= 1.75)
        val spikeBars = (0 until 25).map { bar(it, 101.0, 99.0, 100.0) } +
            (25 until 30).map { bar(it, 106.0, 94.0, 100.0) }
        val spike = ChartVolatilityHelper.classify(spikeBars, currentPrice = 100.0)
        assertEquals(VolatilityRegime.SPIKE, spike.regime)
        assertTrue(spike.expansionRatio >= 1.75)

        // 25 wide bars (median 10%) followed by 15 narrow bars (TR=2) -> CALM (< 0.75)
        val calmBars = (0 until 25).map { bar(it, 105.0, 95.0, 100.0) } +
            (25 until 40).map { bar(it, 101.0, 99.0, 100.0) }
        val calm = ChartVolatilityHelper.classify(calmBars, currentPrice = 100.0)
        assertEquals(VolatilityRegime.CALM, calm.regime)
        assertTrue(calm.expansionRatio < 0.75)
    }

    @Test
    fun formatsAtrPctAndReturnsAllFiveLanguageLabels() {
        val sample = ChartVolatilitySummary(
            atr14 = 1.244,
            atrPct = 1.244,
            medianRangePct = 1.0,
            expansionRatio = 1.244,
            regime = VolatilityRegime.NORMAL,
        )
        assertEquals("1.24%", ChartVolatilityHelper.formatAtrPct(sample))
        assertEquals("0.05%", ChartVolatilityHelper.formatAtrPct(sample.copy(atrPct = 0.05)))
        assertEquals("—", ChartVolatilityHelper.formatAtrPct(sample.copy(atrPct = Double.NaN)))
        assertEquals("—", ChartVolatilityHelper.formatAtrPct(sample.copy(regime = VolatilityRegime.UNKNOWN)))

        for (regime in listOf(
            VolatilityRegime.CALM,
            VolatilityRegime.NORMAL,
            VolatilityRegime.EXPANDING,
            VolatilityRegime.SPIKE,
        )) {
            for (lang in AppLang.entries) {
                val label = ChartVolatilityHelper.regimeLabel(regime, lang)
                assertTrue(label.isNotBlank() && label != "—")
            }
        }
        assertEquals("พุ่งแรง", ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, AppLang.TH))
        assertEquals("SPIKE", ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, AppLang.EN))
        assertEquals("剧烈", ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, AppLang.ZH))
        assertEquals("SỐC", ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, AppLang.VI))
        assertEquals("SPIKE", ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, AppLang.ID))
    }
}
