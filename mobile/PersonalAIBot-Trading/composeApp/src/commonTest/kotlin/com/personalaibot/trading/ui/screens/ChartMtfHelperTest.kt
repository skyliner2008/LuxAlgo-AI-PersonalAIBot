package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ChartMtfHelperTest {

    private fun buildTrendBars(start: Double, step: Double, count: Int = 65): List<MarketBar> =
        List(count) { i ->
            val close = start + i * step
            val spread = (close * 0.006).coerceAtLeast(0.5)
            MarketBar(
                time = 1_766_500_000_000L + i * 900_000L,
                open = close - step * 0.4,
                high = close + spread,
                low = close - spread,
                close = close,
                volume = 100.0 + i,
            )
        }

    @Test
    fun classifiesMtfTrendsAndSummarizesConfluence() {
        val upBars = buildTrendBars(100.0, 1.0, 65)
        val downBars = buildTrendBars(200.0, -1.0, 65)
        val shortBars = buildTrendBars(100.0, 1.0, 10)

        assertEquals(MtfTrendDirection.BULL, ChartMtfHelper.classifyTrend("1h", upBars).direction)
        assertEquals(MtfTrendDirection.BEAR, ChartMtfHelper.classifyTrend("4h", downBars).direction)
        assertEquals(MtfTrendDirection.NEUTRAL, ChartMtfHelper.classifyTrend("1d", shortBars).direction)

        val mostlyBull = listOf(
            MtfTrendState("15m", MtfTrendDirection.BULL, 0.5),
            MtfTrendState("1h", MtfTrendDirection.BULL, 0.8),
            MtfTrendState("4h", MtfTrendDirection.BULL, 1.2),
            MtfTrendState("1d", MtfTrendDirection.NEUTRAL, 0.0),
        )
        assertEquals(MtfTrendDirection.BULL, ChartMtfHelper.summarizeConfluence(mostlyBull))

        val mixed = listOf(
            MtfTrendState("15m", MtfTrendDirection.BULL, 0.5),
            MtfTrendState("1h", MtfTrendDirection.BULL, 0.5),
            MtfTrendState("4h", MtfTrendDirection.BEAR, -0.4),
            MtfTrendState("1d", MtfTrendDirection.BEAR, -0.7),
        )
        assertEquals(MtfTrendDirection.NEUTRAL, ChartMtfHelper.summarizeConfluence(mixed))

        val mostlyBear = listOf(
            MtfTrendState("15m", MtfTrendDirection.BEAR, -0.5),
            MtfTrendState("1h", MtfTrendDirection.BEAR, -0.8),
            MtfTrendState("4h", MtfTrendDirection.BEAR, -1.2),
            MtfTrendState("1d", MtfTrendDirection.BEAR, -1.5),
        )
        assertEquals(MtfTrendDirection.BEAR, ChartMtfHelper.summarizeConfluence(mostlyBear))
    }

    @Test
    fun computesWilderAtrOrderPreviewWithMonotonicRiskAndCap() {
        val bars = buildTrendBars(50_000.0, 40.0, 60)
        val pLow = ChartMtfHelper.computeAtrOrderPreview(bars, 52_400.0, equity = 100_000.0, riskPct = 0.5)
        val pMid = ChartMtfHelper.computeAtrOrderPreview(bars, 52_400.0, equity = 100_000.0, riskPct = 0.75)
        val pHigh = ChartMtfHelper.computeAtrOrderPreview(bars, 52_400.0, equity = 100_000.0, riskPct = 1.0)

        assertTrue(pMid.atr14 > 0.0, "ATR(14) must be positive")
        assertTrue(pMid.slPct in 0.5..2.8, "SL% must stay clamped inside [0.5, 2.8]")
        assertEquals(2.0, pMid.riskReward, 0.01, "R:R must stay disciplined 2:1")
        assertTrue(pMid.notionalUsd >= pLow.notionalUsd && pHigh.notionalUsd >= pMid.notionalUsd, "Risk sizing must scale monotonically")
        assertTrue(pHigh.notionalUsd <= 20_000.0, "Notional must never exceed $20,000 cap")

        val smallAcct = ChartMtfHelper.computeAtrOrderPreview(bars, 52_400.0, equity = 10_000.0, riskPct = 1.0)
        assertTrue(smallAcct.notionalUsd <= 2_500.0, "Notional must respect 25% equity cap on $10K account")
    }
}
