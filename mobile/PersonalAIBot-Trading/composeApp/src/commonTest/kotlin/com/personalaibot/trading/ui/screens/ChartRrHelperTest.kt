package com.personalaibot.trading.ui.screens

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChartRrHelperTest {

    @Test
    fun buyAndSellBracketDirectionsAndHeadroom() {
        val buy = ChartRrHelper.computeBracketPreview(
            side = "buy",
            entryPrice = 100.0,
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            dailyHeadroom = 500.0,
        )
        assertTrue(abs(buy.slPrice - 99.0) < 1e-6)
        assertTrue(abs(buy.tpPrice - 102.5) < 1e-6)
        assertTrue(abs(buy.riskUsd - 100.0) < 1e-6)
        assertTrue(abs(buy.rewardUsd - 250.0) < 1e-6)
        assertEquals(RrQuality.STRONG, buy.quality)
        assertFalse(buy.exceedsHeadroom)
        assertEquals("1 : 2.5", ChartRrHelper.formatRrLabel(buy.rrRatio))

        val sell = ChartRrHelper.computeBracketPreview(
            side = "sell",
            entryPrice = 1.10000,
            notionalUsd = 10_000.0,
            slPct = 2.0,
            tpPct = 3.0,
            dailyHeadroom = 150.0,
        )
        assertTrue(abs(sell.slPrice - 1.12200) < 1e-6)
        assertTrue(abs(sell.tpPrice - 1.06700) < 1e-6)
        assertEquals(RrQuality.BALANCED, sell.quality)
        assertTrue(sell.exceedsHeadroom)
    }

    @Test
    fun qualityBoundariesAndInvalidGuard() {
        val poor = ChartRrHelper.computeBracketPreview("buy", 200.0, 5_000.0, 2.0, 1.5, 1_000.0)
        assertEquals(RrQuality.POOR, poor.quality)

        val invalid = ChartRrHelper.computeBracketPreview("buy", 200.0, 5_000.0, 0.0, 2.0, 1_000.0)
        assertNull(invalid.rrRatio)
        assertEquals(RrQuality.INVALID, invalid.quality)
        assertEquals("—", ChartRrHelper.formatRrLabel(invalid.rrRatio))

        val nanCase = ChartRrHelper.computeBracketPreview("buy", Double.NaN, Double.NaN, 1.0, 2.0, 500.0)
        assertEquals(0.0, nanCase.slPrice)
        assertEquals(0.0, nanCase.riskUsd)
    }

    @Test
    fun atrStepperClampsAndRrPresetRounds() {
        assertEquals(2.0, ChartRrHelper.stepBracketPct(1.5, 1.0, 0.5))
        assertEquals(1.0, ChartRrHelper.stepBracketPct(1.5, 1.0, -0.5))
        assertEquals(ChartRrHelper.MIN_BRACKET_PCT, ChartRrHelper.stepBracketPct(0.2, 2.0, -1.0))
        assertEquals(ChartRrHelper.MAX_BRACKET_PCT, ChartRrHelper.stepBracketPct(24.8, 2.0, 1.0))
        assertEquals(3.75, ChartRrHelper.applyRrPreset(1.25, 3.0))
        assertEquals(ChartRrHelper.MAX_BRACKET_PCT, ChartRrHelper.applyRrPreset(10.0, 3.0))
    }
}
