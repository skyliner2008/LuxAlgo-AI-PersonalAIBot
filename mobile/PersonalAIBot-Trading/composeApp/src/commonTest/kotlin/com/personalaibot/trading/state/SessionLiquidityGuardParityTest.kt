package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Golden parity vectors for [SessionLiquidityGuard] (TS == Kotlin <= 1e-6).
 * Wave 93, Cycle 526 — Chaos Check 105 (Mobile test #502).
 */
class SessionLiquidityGuardParityTest {
    @Test
    fun matchesWebSessionLiquidityGuardVectors() {
        val day0 = 1_784_073_600_000.0 // 2026-07-15T00:00:00Z
        val min = 60_000.0

        val cryptoRoll = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "crypto", nowMs = day0 + (22 * 60 + 5) * min, baseRiskMultiplier = 0.8),
        )
        assertTrue(cryptoRoll.allowed && cryptoRoll.band == "CRYPTO_24_7_EXEMPT" && cryptoRoll.reason == null)
        assertEquals(1325, cryptoRoll.minuteOfDayUtc)
        assertTrue(abs(cryptoRoll.riskMultiplier - 0.8) <= 1e-6)

        val fxLiquid = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "fx", nowMs = day0 + (14 * 60) * min, baseRiskMultiplier = 0.8),
        )
        assertTrue(fxLiquid.allowed && fxLiquid.band == "LIQUID_SESSION_CLEAR" && fxLiquid.reason == null)
        assertEquals(840, fxLiquid.minuteOfDayUtc)
        assertTrue(abs(fxLiquid.riskMultiplier - 0.8) <= 1e-6)

        val fxThin = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "fx", nowMs = day0 + (2 * 60 + 30) * min, baseRiskMultiplier = 0.8),
        )
        assertTrue(fxThin.allowed && fxThin.band == "THIN_SESSION_TAPER_HALF" && fxThin.reason == "THIN_SESSION_TAPER")
        assertEquals(150, fxThin.minuteOfDayUtc)
        assertTrue(abs(fxThin.riskMultiplier - 0.4) <= 1e-6)

        val fxRollBlk = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "metals", nowMs = day0 + (22 * 60) * min, baseRiskMultiplier = 0.8),
        )
        assertFalse(fxRollBlk.allowed)
        assertEquals("ROLLOVER_LIQUIDITY_BLOCKED", fxRollBlk.band)
        assertEquals("ROLLOVER_LIQUIDITY_BLOCKED", fxRollBlk.reason)
        assertEquals(0.0, fxRollBlk.riskMultiplier)

        val capped = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "equity", nowMs = day0 + (23 * 60) * min, taperScale = 1.8),
        )
        assertTrue(capped.allowed && capped.scaleFactor == 1.0)

        val invTime = SessionLiquidityGuard.evaluate(SessionLiquidityGuard.Input(assetClass = "fx", nowMs = Double.NaN))
        val invAsset = SessionLiquidityGuard.evaluate(SessionLiquidityGuard.Input(assetClass = "   ", nowMs = day0 + 60 * min))
        assertFalse(invTime.allowed)
        assertEquals("INVALID_SESSION_LIQUIDITY_INPUT", invTime.band)
        assertFalse(invAsset.allowed)
        assertEquals("INVALID_SESSION_LIQUIDITY_INPUT", invAsset.band)

        val reduceEx = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "", nowMs = 0.0, isReduceOnly = true),
        )
        val stopEx = SessionLiquidityGuard.evaluate(
            SessionLiquidityGuard.Input(assetClass = "fx", nowMs = day0 + (22 * 60) * min, isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band == "EXIT_EXEMPT" && reduceEx.riskMultiplier == 1.0)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.band == "EXIT_EXEMPT" && stopEx.riskMultiplier == 1.0)
        assertNull(reduceEx.reason)
    }
}
