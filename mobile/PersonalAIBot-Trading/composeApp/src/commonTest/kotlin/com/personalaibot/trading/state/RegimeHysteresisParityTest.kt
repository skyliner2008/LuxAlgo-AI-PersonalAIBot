package com.personalaibot.trading.state

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RegimeHysteresisParityTest {

    @Test
    fun twoBarConfirmationSuppressesWhipsawAndEntersSpikeImmediately() {
        assertEquals(2, QuantPaperEngine.DEFAULT_REGIME_CONFIRM_BARS)
        val raw = listOf(
            "trending",
            "choppy_range",
            "trending",
            "choppy_range",
            "choppy_range",
            "trending",
            "choppy_range",
            "trending",
            "volatility_spike",
            "trending",
            "trending",
        )
        val expected = listOf(
            "trending",
            "trending",
            "trending",
            "trending",
            "choppy_range",
            "choppy_range",
            "choppy_range",
            "choppy_range",
            "volatility_spike",
            "volatility_spike",
            "trending",
        )
        val res = QuantPaperEngine.resolveRegimeSequenceWithHysteresis(raw, 2)
        assertEquals(expected, res.regimes)
        assertEquals(3, res.transitionsCount)
        assertEquals(5, res.whipsawSuppressedCount)
        assertEquals("trending", res.finalRegime)
    }

    @Test
    fun singleStepHandlesResetAndEmptySequence() {
        val empty = QuantPaperEngine.resolveRegimeSequenceWithHysteresis(emptyList())
        assertTrue(empty.regimes.isEmpty())
        assertEquals(0, empty.transitionsCount)
        assertEquals(null, empty.finalRegime)

        val step1 = QuantPaperEngine.stepRegimeHysteresis("trending", "trending", 0, "choppy_range", 2)
        assertFalse(step1.transitioned)
        assertTrue(step1.whipsawSuppressed)
        assertEquals(1, step1.candidateStreak)
        assertEquals("trending", step1.confirmedRegime)

        val step2 = QuantPaperEngine.stepRegimeHysteresis(
            step1.confirmedRegime,
            step1.candidateRegime,
            step1.candidateStreak,
            "choppy_range",
            2,
        )
        assertTrue(step2.transitioned)
        assertFalse(step2.whipsawSuppressed)
        assertEquals(0, step2.candidateStreak)
        assertEquals("choppy_range", step2.confirmedRegime)
    }
}
