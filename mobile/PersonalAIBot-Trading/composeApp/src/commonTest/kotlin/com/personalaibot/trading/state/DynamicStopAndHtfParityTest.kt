package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Cross-platform parity & behavioral audit for Cycle 289:
 * Dynamic ATR Breakeven / Trailing-Stop ratchet and Multi-Timeframe HTF alignment weighting.
 * Golden vectors match `packages/llm-router/src/regime-scoring.ts` & Chaos Check 12 to <= 1e-6.
 */
class DynamicStopAndHtfParityTest {

    private fun assertNear(expected: Double, actual: Double?, tol: Double = 1e-6, label: String) {
        assertTrue(actual != null && abs(expected - actual) <= tol, "$label mismatch: expected=$expected actual=$actual")
    }

    private fun trendBars(up: Boolean, count: Int = 100): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var px = if (up) 100.0 else 220.0
        val t0 = 1_704_067_200_000L
        for (i in 0 until count) {
            val open = px
            val step = if (up) (if (i % 5 == 0) -0.25 else 0.70) else (if (i % 5 == 0) 0.25 else -0.70)
            val close = (open + step).coerceAtLeast(10.0)
            out += MarketBar(t0 + i * 900_000L, open, max(open, close) + 0.3, min(open, close) - 0.3, close, 1000.0)
            px = close
        }
        return out
    }

    @Test
    fun dynamicAtrBreakevenAndTrailingStopMatchWebGoldenVectors() {
        // Long side: entry=100, initial SL=97, ATR=2, round-trip fee buffer=8bp (0.0008)
        val noMove = QuantPaperEngine.computeDynamicStopUpdate("long", 100.0, 101.0, 97.0, 2.0)
        assertEquals(DynamicStopMode.UNCHANGED, noMove.mode)
        assertNear(97.0, noMove.nextStopLoss, label = "Long +0.5 ATR unchanged")

        val beLong = QuantPaperEngine.computeDynamicStopUpdate("long", 100.0, 102.0, 97.0, 2.0)
        assertEquals(DynamicStopMode.BREAKEVEN, beLong.mode)
        assertNear(100.08, beLong.nextStopLoss, label = "Long +1.0 ATR fee-covered breakeven")

        val trailLong = QuantPaperEngine.computeDynamicStopUpdate("long", 100.0, 104.0, beLong.nextStopLoss, 2.0)
        assertEquals(DynamicStopMode.TRAILING, trailLong.mode)
        assertNear(101.6, trailLong.nextStopLoss, label = "Long +2.0 ATR trailing stop")

        // Strict monotonic ratchet: pullback never loosens stop
        val pullbackLong = QuantPaperEngine.computeDynamicStopUpdate("long", 100.0, 103.0, trailLong.nextStopLoss, 2.0)
        assertEquals(DynamicStopMode.UNCHANGED, pullbackLong.mode)
        assertNear(101.6, pullbackLong.nextStopLoss, label = "Long pullback must not loosen stop")

        // Short side: entry=100, initial SL=103, ATR=2
        val beShort = QuantPaperEngine.computeDynamicStopUpdate("short", 100.0, 98.0, 103.0, 2.0)
        assertEquals(DynamicStopMode.BREAKEVEN, beShort.mode)
        assertNear(99.92, beShort.nextStopLoss, label = "Short +1.0 ATR fee-covered breakeven")

        val trailShort = QuantPaperEngine.computeDynamicStopUpdate("short", 100.0, 96.0, beShort.nextStopLoss, 2.0)
        assertEquals(DynamicStopMode.TRAILING, trailShort.mode)
        assertNear(98.4, trailShort.nextStopLoss, label = "Short +2.0 ATR trailing stop")

        val pullbackShort = QuantPaperEngine.computeDynamicStopUpdate("short", 100.0, 97.5, trailShort.nextStopLoss, 2.0)
        assertEquals(DynamicStopMode.UNCHANGED, pullbackShort.mode)
        assertNear(98.4, pullbackShort.nextStopLoss, label = "Short pullback must not loosen stop")

        // Null / invalid ATR leaves stop unchanged
        val nullSl = QuantPaperEngine.computeDynamicStopUpdate("long", 100.0, 110.0, null, 2.0)
        assertEquals(DynamicStopMode.UNCHANGED, nullSl.mode)
        assertNull(nullSl.nextStopLoss)
    }

    @Test
    fun markToMarketTrailingStopLocksWinningGainOnReversal() {
        val opened = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "TRL",
            action = "buy",
            price = 100.0,
            notionalUsd = 10_000.0,
            tpPct = 10.0,
            slPct = 3.0,
            positionId = "trl-1",
        )
        assertTrue(opened.accepted)
        val atrMap = mapOf("TRL" to 2.0)

        // Move up +2.0x ATR (104.0): SL ratchets from 97.0 -> 101.6
        val upMtm = QuantPaperEngine.markToMarket(opened.state, mapOf("TRL" to 104.0), trailingAtrBySymbolUpper = atrMap)
        assertTrue(upMtm.triggeredCloses.isEmpty())
        assertNear(101.6, upMtm.state.positions.single().stopLoss, label = "Mtm ratcheted SL")

        // Partial pullback to 103.0: SL stays locked at 101.6
        val pbMtm = QuantPaperEngine.markToMarket(upMtm.state, mapOf("TRL" to 103.0), trailingAtrBySymbolUpper = atrMap)
        assertTrue(pbMtm.triggeredCloses.isEmpty())
        assertNear(101.6, pbMtm.state.positions.single().stopLoss, label = "Mtm SL held on pullback")

        // Reversal to 101.5 hits trailing stop for a locked win instead of losing -3%
        val hitMtm = QuantPaperEngine.markToMarket(pbMtm.state, mapOf("TRL" to 101.5), trailingAtrBySymbolUpper = atrMap)
        assertEquals(listOf("trl-1" to "SL HIT"), hitMtm.triggeredCloses)
        val closed = QuantPaperEngine.closePaperPosition(hitMtm.state, "trl-1", "SL HIT")
        assertTrue(closed.realizedNetPnlUsd > 140.0, "Locked trailing win must exceed +$140 net, got ${closed.realizedNetPnlUsd}")
    }

    @Test
    fun htfAlignmentHelpersAndConfluenceWeightingWorkDeterministically() {
        assertEquals("long", QuantPaperEngine.computeHtfBiasFromEmas(110.0, 105.0, 100.0))
        assertEquals("short", QuantPaperEngine.computeHtfBiasFromEmas(90.0, 95.0, 100.0))
        assertEquals("neutral", QuantPaperEngine.computeHtfBiasFromEmas(102.0, 105.0, 100.0))
        assertNull(QuantPaperEngine.computeHtfBiasFromEmas(100.0, null, 100.0))

        val bullBars = trendBars(up = true, count = 100)
        val bearBars = trendBars(up = false, count = 100)
        assertEquals("long", QuantPaperEngine.deriveHtfBiasFromLtfBars(bullBars, factor = 4))
        assertEquals("short", QuantPaperEngine.deriveHtfBiasFromLtfBars(bearBars, factor = 4))

        val closes = bullBars.map { it.close }
        val ema20 = IndicatorMath.ema(closes, 20)
        val ema50 = IndicatorMath.ema(closes, 50)
        val base = QuantPaperEngine.computeConfluence(bullBars, closes.last(), ema20, ema50, "NEUTRAL", 55.0, 100_000.0, htfBias = null)
        val aligned = QuantPaperEngine.computeConfluence(bullBars, closes.last(), ema20, ema50, "NEUTRAL", 55.0, 100_000.0, htfBias = "long")
        val opposed = QuantPaperEngine.computeConfluence(bullBars, closes.last(), ema20, ema50, "NEUTRAL", 55.0, 100_000.0, htfBias = "short")

        assertTrue(aligned.score >= base.score, "HTF aligned must boost or cap-preserve score: base=${base.score} aligned=${aligned.score}")
        assertTrue(opposed.score < base.score, "HTF opposed must penalize score: base=${base.score} opposed=${opposed.score}")
        assertTrue(aligned.breakdown.contains("HTF+"))
        assertTrue(opposed.breakdown.contains("HTF-"))
    }
}
