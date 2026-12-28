package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class VolTargetScalerParityTest {

    @Test
    fun capFloorReturnsWarmupAndExitExemptionsMatchWeb() {
        val calm = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 10.0, targetAnnualVolPct = 15.0),
        )
        assertTrue(calm.allowed)
        assertEquals("CLEAR_FULL", calm.band)
        assertFalse(calm.scaledDown)
        assertTrue(abs(calm.rawScale - 1.5) <= 1e-6)
        assertEquals(1.0, calm.scaleFactor)
        assertEquals(1.0, calm.riskMultiplier)

        val exactBnd = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 15.0, targetAnnualVolPct = 15.0),
        )
        assertTrue(exactBnd.allowed)
        assertEquals("CLEAR_FULL", exactBnd.band)
        assertEquals(1.0, exactBnd.scaleFactor)

        val scaled = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 30.0, targetAnnualVolPct = 15.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(scaled.allowed && scaled.scaledDown && !scaled.floorClamped)
        assertEquals("VOL_SCALED_DOWN", scaled.band)
        assertEquals("VOL_TARGET_SCALED_DOWN", scaled.reason)
        assertTrue(abs(scaled.scaleFactor - 0.5) <= 1e-6)
        assertTrue(abs(scaled.riskMultiplier - 0.4) <= 1e-6)

        val floored = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 120.0, targetAnnualVolPct = 15.0, baseRiskMultiplier = 0.8),
        )
        assertTrue(floored.allowed && floored.scaledDown && floored.floorClamped)
        assertEquals("VOL_FLOOR_CLAMPED", floored.band)
        assertEquals("VOL_TARGET_FLOOR_CLAMPED", floored.reason)
        assertTrue(abs(floored.scaleFactor - 0.25) <= 1e-6)
        assertTrue(abs(floored.riskMultiplier - 0.2) <= 1e-6)

        val maxCap = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 5.0, targetAnnualVolPct = 15.0, maxScale = 2.5),
        )
        assertTrue(maxCap.allowed)
        assertEquals("CLEAR_FULL", maxCap.band)
        assertEquals(1.0, maxCap.scaleFactor)

        val fromRet = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(
                realizedDailyReturns = listOf(0.02, -0.02, 0.02, -0.02, 0.0, Double.NaN),
                targetAnnualVolPct = 16.0,
                annualizationPeriods = 256.0,
            ),
        )
        assertTrue(fromRet.allowed)
        assertEquals("VOL_SCALED_DOWN", fromRet.band)
        assertEquals(5, fromRet.samplesUsed)
        assertTrue(abs(fromRet.realizedAnnualVolPct - 32.0) <= 1e-6)
        assertTrue(abs(fromRet.scaleFactor - 0.5) <= 1e-6)

        val warmup = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedDailyReturns = listOf(0.01, -0.01, 0.02)),
        )
        assertTrue(warmup.allowed)
        assertEquals("WARMUP_DEFAULT", warmup.band)
        assertEquals(3, warmup.samplesUsed)
        assertEquals(1.0, warmup.scaleFactor)

        val zeroVol = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 0.0),
        )
        assertTrue(zeroVol.allowed)
        assertEquals("CLEAR_FULL", zeroVol.band)
        assertEquals(1.0, zeroVol.scaleFactor)

        val invNeg = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = -5.0),
        )
        assertFalse(invNeg.allowed)
        assertEquals("INVALID_VOL_INPUT", invNeg.band)
        assertEquals("INVALID_VOLATILITY_INPUT", invNeg.reason)
        assertEquals(0.0, invNeg.riskMultiplier)

        val reduceEx = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = -5.0, baseRiskMultiplier = 0.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantVolTargetScaler.evaluateVolTargetScaler(
            VolTargetScalerInput(realizedAnnualVolPct = 120.0, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit)
        assertEquals("EXIT_EXEMPT", stopEx.band)
        assertEquals(1.0, stopEx.riskMultiplier)
    }
}
