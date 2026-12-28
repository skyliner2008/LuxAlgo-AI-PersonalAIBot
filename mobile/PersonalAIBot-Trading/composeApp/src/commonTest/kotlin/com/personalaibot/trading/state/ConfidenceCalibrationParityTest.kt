package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ConfidenceCalibrationParityTest {

    private fun votes(vararg stances: String): List<AgentVoteInput> =
        stances.mapIndexed { idx, s -> AgentVoteInput("agent_$idx", s) }

    @Test
    fun confidenceCalibrationAndDisagreementDampenerMatchWeb() {
        // 1. Unanimous 4/4 aligned -> FULL_CONVICTION (1.0x)
        val full = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.80,
            votes = votes("long", "long", "long", "long"),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        assertEquals("FULL_CONVICTION", full.band)
        assertTrue(full.allowAutoEntry)
        assertFalse(full.taperApplied)
        assertNull(full.reason)
        assertTrue(abs(full.calibratedConfidence - 0.80) <= 1e-6)
        assertTrue(abs(full.riskMultiplier - 1.0) <= 1e-6)

        // 2. 3/4 agree + 1/4 neutral -> 0.625 inside [0.55, 0.65) -> 0.6x taper
        val tapered = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "buy",
            rawConfidence = 0.65,
            votes = votes("long", "long", "long", "neutral"),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        assertEquals("TAPERED_BAND", tapered.band)
        assertEquals("CONFIDENCE_TAPER_APPLIED", tapered.reason)
        assertTrue(tapered.allowAutoEntry && tapered.taperApplied)
        assertTrue(abs(tapered.calibratedConfidence - 0.625) <= 1e-6)
        assertTrue(abs(tapered.riskMultiplier - 0.6) <= 1e-6)

        // 3. Exact 0.55 and 0.65 boundary checks
        val bndLow = QuantPaperEngine.evaluateSignalConfidenceCalibration("long", 0.55, votes("long", "long"), "aligned", "aligned")
        val bndHigh = QuantPaperEngine.evaluateSignalConfidenceCalibration("long", 0.65, votes("long", "long"), "aligned", "aligned")
        assertEquals("TAPERED_BAND", bndLow.band)
        assertTrue(abs(bndLow.riskMultiplier - 0.6) <= 1e-6)
        assertEquals("FULL_CONVICTION", bndHigh.band)
        assertTrue(abs(bndHigh.riskMultiplier - 1.0) <= 1e-6)

        // 4. 2/4 agree + 2/4 oppose -> penalty 0.175 -> 0.545 < 0.55 -> blocked
        val split = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = 0.72,
            votes = votes("long", "long", "short", "short"),
            regimeAlignment = "aligned",
            mtfAlignment = "aligned",
        )
        assertEquals("BELOW_MIN_BLOCK", split.band)
        assertEquals("LOW_CALIBRATED_CONFIDENCE", split.reason)
        assertFalse(split.allowAutoEntry)
        assertTrue(abs(split.calibratedConfidence - 0.545) <= 1e-6)
        assertTrue(abs(split.riskMultiplier) <= 1e-6)

        // 5. Opposed regime + opposed MTF deducts 0.24 -> 0.54 < 0.55 -> blocked
        val oppAlign = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "short",
            rawConfidence = 0.78,
            votes = votes("short", "short", "short", "short"),
            regimeAlignment = "opposed",
            mtfAlignment = "opposed",
        )
        assertEquals("BELOW_MIN_BLOCK", oppAlign.band)
        assertTrue(abs(oppAlign.calibratedConfidence - 0.54) <= 1e-6)

        // 6. reduceOnly exempt & NaN/clamp bounds
        val reduceOnly = QuantPaperEngine.evaluateSignalConfidenceCalibration(
            proposedSide = "long",
            rawConfidence = Double.NaN,
            votes = votes("short", "short"),
            regimeAlignment = "opposed",
            mtfAlignment = "opposed",
            isReduceOnly = true,
        )
        assertEquals("REDUCE_ONLY_EXEMPT", reduceOnly.band)
        assertTrue(reduceOnly.allowAutoEntry)
        assertTrue(abs(reduceOnly.riskMultiplier - 1.0) <= 1e-6)
        assertTrue(abs(reduceOnly.calibratedConfidence) <= 1e-6)

        val clampedHi = QuantPaperEngine.evaluateSignalConfidenceCalibration("long", 1.4, votes("long"), "aligned", "aligned")
        assertTrue(abs(clampedHi.rawConfidence - 1.0) <= 1e-6)
    }
}
