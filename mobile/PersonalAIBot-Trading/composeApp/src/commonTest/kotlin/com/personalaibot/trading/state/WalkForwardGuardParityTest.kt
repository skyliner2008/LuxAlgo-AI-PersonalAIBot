package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WalkForwardGuardParityTest {

    private fun repeatPairs(win: Double, loss: Double, pairs: Int): List<Double> =
        buildList { repeat(pairs) { add(win); add(loss) } }

    @Test
    fun walkForwardOverfitDecayGuardMatchesWeb() {
        val healthyIs = repeatPairs(2.0, -1.0, 10) // n=20, exp=+0.5, PF=2.0

        // 1. Insufficient sample (filters NaN/Inf cleanly)
        val cold = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = repeatPairs(2.0, -1.0, 6) + listOf(Double.NaN, Double.POSITIVE_INFINITY),
            outOfSampleRMultiples = listOf(1.0, -1.0, 1.0, -1.0, 1.0),
        )
        assertFalse(cold.sampleSufficient)
        assertEquals(12, cold.inSample.count)
        assertEquals("INSUFFICIENT_SAMPLE", cold.reason)
        assertTrue(cold.allowNewEntries)
        assertTrue(abs(cold.riskMultiplier - 1.0) <= 1e-6)

        // 2. Exact 0.60 boundary passes cleanly without IEEE-754 false trip
        val okBoundary = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = healthyIs,
            outOfSampleRMultiples = repeatPairs(1.6, -1.0, 5), // n=10, exp=+0.3, PF=1.6
        )
        assertTrue(okBoundary.sampleSufficient)
        assertNull(okBoundary.reason)
        assertFalse(okBoundary.overfitDetected)
        assertFalse(okBoundary.taperApplied)
        assertTrue(abs((okBoundary.expectancyDecayRatio ?: 0.0) - 0.6) <= 1e-6)
        assertTrue(abs((okBoundary.pfDecayRatio ?: 0.0) - 0.8) <= 1e-6)
        assertTrue(abs(okBoundary.riskMultiplier - 1.0) <= 1e-6)

        // 3. Expectancy decay below 0.60 applies automatic 0.5x risk taper
        val expDecay = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = healthyIs,
            outOfSampleRMultiples = repeatPairs(1.4, -1.0, 5), // exp=+0.2 (0.40x), PF=1.4 (0.70x)
        )
        assertEquals("OVERFIT_DECAY_TAPER", expDecay.reason)
        assertTrue(expDecay.expectancyDecayed)
        assertFalse(expDecay.pfDecayed)
        assertTrue(expDecay.overfitDetected)
        assertTrue(expDecay.taperApplied)
        assertTrue(expDecay.allowNewEntries)
        assertTrue(abs(expDecay.riskMultiplier - 0.5) <= 1e-6)

        // 4. Profit-factor-only decay triggers 0.5x taper even when expectancy ratio is 1.0x
        val pfOnly = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = repeatPairs(1.1, -0.1, 10), // exp=+0.5, PF=11.0
            outOfSampleRMultiples = repeatPairs(2.0, -1.0, 5), // exp=+0.5 (1.0x), PF=2.0 (2/11)
        )
        assertEquals("OVERFIT_DECAY_TAPER", pfOnly.reason)
        assertFalse(pfOnly.expectancyDecayed)
        assertTrue(pfOnly.pfDecayed)
        assertTrue(abs((pfOnly.pfDecayRatio ?: 0.0) - (2.0 / 11.0)) <= 1e-6)
        assertTrue(abs(pfOnly.riskMultiplier - 0.5) <= 1e-6)

        // 5. Negative OOS expectancy blocks new entries (0x)
        val negOos = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = healthyIs,
            outOfSampleRMultiples = repeatPairs(0.5, -1.5, 5), // exp=-0.5
        )
        assertEquals("OOS_NEGATIVE_EDGE", negOos.reason)
        assertFalse(negOos.allowNewEntries)
        assertTrue(negOos.overfitDetected)
        assertTrue(abs(negOos.riskMultiplier) <= 1e-6)

        // 6. Non-positive IS expectancy blocks new entries (0x)
        val negIs = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = repeatPairs(0.5, -1.0, 10), // exp=-0.25
            outOfSampleRMultiples = repeatPairs(2.0, -1.0, 5),
        )
        assertEquals("IS_NON_POSITIVE_EDGE", negIs.reason)
        assertFalse(negIs.allowNewEntries)
        assertTrue(abs(negIs.riskMultiplier) <= 1e-6)

        // 7. All-win OOS (infinite PF) passes cleanly
        val infPf = QuantPaperEngine.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = healthyIs,
            outOfSampleRMultiples = List(10) { 1.0 },
        )
        assertNull(infPf.reason)
        assertTrue(infPf.outOfSample.pfIsInfinite)
        assertNull(infPf.outOfSample.profitFactor)
        assertNull(infPf.pfDecayRatio)
        assertFalse(infPf.pfDecayed)
        assertTrue(abs((infPf.expectancyDecayRatio ?: 0.0) - 2.0) <= 1e-6)
        assertTrue(abs(infPf.riskMultiplier - 1.0) <= 1e-6)
    }

    @Test
    fun equityCurveMaRegimeFilterMatchesWeb() {
        val warmup = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(100_000.0, 101_000.0, 102_000.0, 103_000.0),
            windowTrades = 5,
        )
        assertFalse(warmup.sampleSufficient)
        assertEquals("WARMUP_INSUFFICIENT", warmup.regime)
        assertNull(warmup.movingAverage)
        assertTrue(abs(warmup.riskMultiplier - 1.0) <= 1e-6)

        val above = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(Double.NaN, -500.0, 100_000.0, 101_000.0, 102_000.0, 103_000.0, 104_000.0),
            windowTrades = 5,
        )
        assertTrue(above.sampleSufficient)
        assertEquals(5, above.validPointCount)
        assertEquals("ABOVE_ECMA_NORMAL", above.regime)
        assertTrue(abs((above.movingAverage ?: 0.0) - 102_000.0) <= 1e-6)
        assertTrue(abs((above.spreadPct ?: 0.0) - ((2_000.0 / 102_000.0) * 100.0)) <= 1e-6)
        assertFalse(above.belowMa || above.taperApplied)
        assertTrue(abs(above.riskMultiplier - 1.0) <= 1e-6)

        val below = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(104_000.0, 103_000.0, 102_000.0, 101_000.0, 99_000.0),
            windowTrades = 5,
        )
        assertEquals("BELOW_ECMA_TAPER", below.regime)
        assertEquals("ECMA_BELOW_MA_TAPER", below.reason)
        assertTrue(below.belowMa && below.taperApplied && below.allowOrder)
        assertTrue(abs((below.movingAverage ?: 0.0) - 101_800.0) <= 1e-6)
        assertTrue(abs(below.riskMultiplier - 0.5) <= 1e-6)

        val reclaimed = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(100_000.0, 100_000.0, 100_000.0, 100_000.0, 100_000.0),
            windowTrades = 5,
            priorBelowMa = true,
        )
        assertEquals("RECLAIMED_NORMAL", reclaimed.regime)
        assertEquals("ECMA_RECLAIMED", reclaimed.reason)
        assertTrue(reclaimed.reclaimed && !reclaimed.belowMa && !reclaimed.taperApplied)
        assertTrue(abs(reclaimed.riskMultiplier - 1.0) <= 1e-6)

        val exempt = QuantPaperEngine.evaluateEquityCurveMaFilter(
            equityCurve = listOf(104_000.0, 103_000.0, 102_000.0, 101_000.0, 99_000.0),
            windowTrades = 5,
            isReduceOnly = true,
        )
        assertEquals("REDUCE_ONLY_EXEMPT", exempt.regime)
        assertTrue(exempt.belowMa && !exempt.taperApplied && exempt.allowOrder)
        assertTrue(abs(exempt.riskMultiplier - 1.0) <= 1e-6)
    }
}
