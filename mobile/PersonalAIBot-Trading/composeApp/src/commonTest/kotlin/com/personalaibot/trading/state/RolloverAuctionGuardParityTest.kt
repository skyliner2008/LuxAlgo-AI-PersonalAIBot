package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RolloverAuctionGuardParityTest {

    @Test
    fun rolloverAndOpeningAuctionGuardMatchesWebParityVectors() {
        val min = 60_000L
        val fxHard = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("fx", 1_784_152_800_000L), // 2026-07-15T22:00:00Z
        )
        assertFalse(fxHard.allowed)
        assertEquals("HARD_BLOCK", fxHard.band)
        assertEquals("FX_ROLLOVER_ILLIQUIDITY_BLOCK", fxHard.reason)
        assertEquals(15L * min, fxHard.remainingWindowMs)

        val fxPreBuf = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("fx", 1_784_152_320_000L, baseRiskMultiplier = 0.8), // 21:52 UTC
        )
        assertTrue(fxPreBuf.allowed && fxPreBuf.taperApplied)
        assertEquals("BUFFER_TAPER", fxPreBuf.band)
        assertEquals("FX_ROLLOVER_BUFFER_TAPER", fxPreBuf.reason)
        assertEquals(3L * min, fxPreBuf.remainingWindowMs)
        assertTrue(abs(fxPreBuf.riskMultiplier - 0.4) <= 1e-6)

        val fxPostBuf = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("fx", 1_784_153_880_000L), // 22:18 UTC
        )
        assertTrue(fxPostBuf.allowed && fxPostBuf.taperApplied)
        assertEquals(2L * min, fxPostBuf.remainingWindowMs)

        val fxClear = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("fx", 1_784_154_060_000L), // 22:21 UTC
        )
        assertTrue(fxClear.allowed)
        assertEquals("CLEAR", fxClear.band)

        val metalsHard = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("metals", 1_784_152_500_000L), // 21:55 UTC
        )
        assertFalse(metalsHard.allowed)
        assertEquals(20L * min, metalsHard.remainingWindowMs)

        val eqEst = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_768_487_520_000L), // 2026-01-15T14:32:00Z (09:32 EST)
        )
        assertFalse(eqEst.allowed || eqEst.isUsEasternDst)
        assertEquals("EQUITY_OPEN_AUCTION_BLOCK", eqEst.reason)
        assertEquals(3L * min, eqEst.remainingWindowMs)

        val eqEdt = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_784_122_320_000L), // 2026-07-15T13:32:00Z (09:32 EDT)
        )
        assertFalse(eqEdt.allowed)
        assertTrue(eqEdt.isUsEasternDst)
        assertEquals("EQUITY_OPEN_AUCTION_BLOCK", eqEdt.reason)
        assertEquals(3L * min, eqEdt.remainingWindowMs)

        val eqEdtPost = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_784_122_680_000L), // 09:38 EDT
        )
        assertTrue(eqEdtPost.allowed && eqEdtPost.taperApplied)
        assertEquals("EQUITY_OPEN_AUCTION_TAPER", eqEdtPost.reason)
        assertTrue(abs(eqEdtPost.riskMultiplier - 0.5) <= 1e-6)

        val eqEdtClear = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_784_125_920_000L), // 10:32 EDT
        )
        assertTrue(eqEdtClear.allowed)
        assertEquals("CLEAR", eqEdtClear.band)

        val eqSat = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_784_381_520_000L), // 2026-07-18 Saturday
        )
        assertTrue(eqSat.allowed)
        assertEquals("CLEAR", eqSat.band)

        val cryptoClear = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("crypto", 1_784_152_800_000L),
        )
        assertTrue(cryptoClear.allowed)
        assertEquals("CLEAR", cryptoClear.band)

        val reduceEx = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("fx", 1_784_152_800_000L, baseRiskMultiplier = 0.0, isReduceOnly = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inHardBlock)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)

        val stopEx = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
            RolloverAuctionGuardInput("equity", 1_784_122_320_000L, isStopExit = true),
        )
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.inHardBlock)
        assertEquals("EXIT_EXEMPT", stopEx.band)

        assertFalse(QuantRolloverAuctionGuard.isUsEasternDstUtc(1_772_953_199_000L))
        assertTrue(QuantRolloverAuctionGuard.isUsEasternDstUtc(1_772_953_200_000L))
        assertTrue(QuantRolloverAuctionGuard.isUsEasternDstUtc(1_793_512_799_000L))
        assertFalse(QuantRolloverAuctionGuard.isUsEasternDstUtc(1_793_512_800_000L))
    }
}
