package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.SignalOpportunityItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class OpportunityFilterHelperTest {

    private fun op(
        sym: String,
        bias: String,
        score: Int,
        confidence: Int,
        slPct: Double,
        tpPct: Double,
    ) = SignalOpportunityItem(
        symbol = sym,
        displaySymbol = sym,
        assetClass = "crypto",
        timeframe = "15m",
        price = 100.0,
        decimals = 2,
        bias = bias,
        score = score,
        confidence = confidence,
        rsi = 50.0,
        atrPct = 1.0,
        tpPct = tpPct,
        slPct = slPct,
        notionalUsd = 5_000.0,
    )

    @Test
    fun countsAndFiltersByBiasAndConfidence() {
        val sample = listOf(
            op("BTC", "long", 85, 78, 1.0, 2.0),
            op("ETH", "short", -65, 62, 1.5, 3.0),
            op("XAU", "long", 40, 55, 1.0, 3.0),
            op("EUR", "neutral", 10, 40, 0.5, 1.0),
        )
        val counts = OpportunityFilterHelper.countByBias(sample)
        assertEquals(4, counts.all)
        assertEquals(2, counts.longCount)
        assertEquals(1, counts.shortCount)
        assertEquals(1, counts.neutralCount)

        val longs = OpportunityFilterHelper.filterAndSort(sample, OpportunityBiasFilter.LONG, OpportunitySortMode.SCORE)
        assertEquals(listOf("BTC", "XAU"), longs.map { it.symbol })

        val highConf = OpportunityFilterHelper.filterAndSort(sample, OpportunityBiasFilter.ALL, OpportunitySortMode.SCORE, highConfidenceOnly = true)
        assertEquals(listOf("BTC"), highConf.map { it.symbol })
    }

    @Test
    fun sortsByScoreConfidenceAndRewardRisk() {
        val sample = listOf(
            op("A", "long", 50, 88, 1.0, 1.5), // rr 1.5
            op("B", "short", -90, 72, 1.0, 2.0), // rr 2.0, abs score 90
            op("C", "long", 60, 65, 1.0, 3.5), // rr 3.5
            op("D", "long", 20, 50, 0.0, 2.0), // rr 0.0 (safe guard)
        )
        assertEquals(listOf("B", "C", "A", "D"), OpportunityFilterHelper.filterAndSort(sample, OpportunityBiasFilter.ALL, OpportunitySortMode.SCORE).map { it.symbol })
        assertEquals(listOf("A", "B", "C", "D"), OpportunityFilterHelper.filterAndSort(sample, OpportunityBiasFilter.ALL, OpportunitySortMode.CONFIDENCE).map { it.symbol })
        assertEquals(listOf("C", "B", "A", "D"), OpportunityFilterHelper.filterAndSort(sample, OpportunityBiasFilter.ALL, OpportunitySortMode.RR).map { it.symbol })
    }

    @Test
    fun rewardRiskGuardsZeroAndNanSl() {
        assertEquals(0.0, OpportunityFilterHelper.rewardRiskRatio(op("Z", "long", 10, 50, 0.0, 2.0)))
        assertEquals(0.0, OpportunityFilterHelper.rewardRiskRatio(op("N", "long", 10, 50, Double.NaN, 2.0)))
        assertTrue(abs(OpportunityFilterHelper.rewardRiskRatio(op("OK", "short", -30, 60, 1.2, 3.0)) - 2.5) < 1e-6)
    }
}
