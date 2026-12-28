package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OcoBracketGuardParityTest {

    @Test
    fun ocoBracketGeometrySiblingCancelAndNonWideningSlMatchWeb() {
        // 1. Valid long OCO bracket (R:R = 2.0, SL 100bp below mark, TP 200bp above mark)
        val okLong = QuantPaperEngine.validateOcoBracketInvariant(
            side = "buy",
            entryPrice = 50_000.0,
            markPrice = 50_000.0,
            quantity = 1.0,
            takeProfitPrice = 51_000.0,
            stopLossPrice = 49_500.0,
        )
        assertTrue(okLong.valid)
        assertNull(okLong.reason)
        assertTrue(abs((okLong.rewardToRisk ?: 0.0) - 2.0) <= 1e-6)
        assertTrue(abs((okLong.stopDistanceBps ?: 0.0) - 100.0) <= 1e-6)
        assertTrue(abs((okLong.takeProfitDistanceBps ?: 0.0) - 200.0) <= 1e-6)
        assertFalse(okLong.shouldCancelSibling)

        // 2. Geometry & min-distance rejections
        assertEquals("MISSING_BRACKET_LEG", QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 50_000.0).reason)
        assertEquals("TP_WRONG_SIDE_OF_ENTRY", QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 50_000.0, takeProfitPrice = 49_900.0, stopLossPrice = 49_000.0).reason)
        assertEquals("SL_WRONG_SIDE_OF_ENTRY", QuantPaperEngine.validateOcoBracketInvariant("sell", 50_000.0, 50_000.0, takeProfitPrice = 49_000.0, stopLossPrice = 49_900.0).reason)
        assertEquals("TP_TOO_CLOSE_TO_MARK", QuantPaperEngine.validateOcoBracketInvariant("buy", 50_000.0, 50_000.0, takeProfitPrice = 50_010.0, stopLossPrice = 49_500.0).reason)
        assertEquals("SL_TOO_CLOSE_TO_MARK", QuantPaperEngine.validateOcoBracketInvariant("sell", 50_000.0, 50_000.0, takeProfitPrice = 49_000.0, stopLossPrice = 50_010.0).reason)

        // 3. Sibling-cancel atomicity: full TP cancels SL; partial TP1 scales SL qty atomically
        val fullTp = QuantPaperEngine.validateOcoBracketInvariant(
            side = "buy",
            entryPrice = 50_000.0,
            markPrice = 51_000.0,
            quantity = 1.0,
            takeProfitPrice = 51_000.0,
            stopLossPrice = 49_500.0,
            triggeredLeg = "tp",
            triggeredFillQty = 1.0,
        )
        assertTrue(fullTp.valid)
        assertTrue(fullTp.shouldCancelSibling)
        assertEquals("sl", fullTp.siblingLegToCancel)
        assertTrue(abs(fullTp.siblingNextQty) <= 1e-6)

        val partialTp = QuantPaperEngine.validateOcoBracketInvariant(
            side = "sell",
            entryPrice = 50_000.0,
            markPrice = 49_500.0,
            quantity = 1.0,
            takeProfitPrice = 49_000.0,
            stopLossPrice = 50_500.0,
            triggeredLeg = "tp",
            triggeredFillQty = 0.5,
        )
        assertTrue(partialTp.valid)
        assertFalse(partialTp.shouldCancelSibling)
        assertEquals("sl", partialTp.siblingLegToCancel)
        assertTrue(abs(partialTp.siblingNextQty - 0.5) <= 1e-6)

        // 4. Non-widening stop reprice guard (long & short)
        val tightenLong = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 50_040.0, 52_000.0)
        assertTrue(tightenLong.allowed && tightenLong.changed)
        assertTrue(abs(tightenLong.effectiveStopPrice - 50_040.0) <= 1e-6)
        assertTrue(abs(tightenLong.improvementUsdPerUnit - 540.0) <= 1e-6)

        val widenLong = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 50_040.0, 49_800.0, 52_000.0)
        assertFalse(widenLong.allowed)
        assertEquals("STOP_WIDENING_FORBIDDEN", widenLong.reason)
        assertTrue(abs(widenLong.effectiveStopPrice - 50_040.0) <= 1e-6)

        val widenShort = QuantPaperEngine.evaluateNonWideningStopReprice("sell", 50_000.0, 50_200.0, 48_000.0)
        assertFalse(widenShort.allowed)
        assertEquals("STOP_WIDENING_FORBIDDEN", widenShort.reason)

        val crossLong = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 52_000.0, 52_000.0)
        assertEquals("STOP_WRONG_SIDE_OF_MARK", crossLong.reason)

        val closeLong = QuantPaperEngine.evaluateNonWideningStopReprice("buy", 49_500.0, 51_990.0, 52_000.0)
        assertEquals("STOP_TOO_CLOSE_TO_MARK", closeLong.reason)

        val noOpShort = QuantPaperEngine.evaluateNonWideningStopReprice("sell", 50_000.0, 50_000.0, 48_000.0)
        assertTrue(noOpShort.allowed && !noOpShort.changed)
        assertNull(noOpShort.reason)
    }
}
