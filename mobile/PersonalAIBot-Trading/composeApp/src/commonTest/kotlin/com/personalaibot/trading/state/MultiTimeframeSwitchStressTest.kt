package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.network.MarketBarNormalizer
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Stress & Integrity Verification Suite for Multi-Timeframe & Symbol Switching
 * across BTCUSDT, OANDA:XAUUSD, EURUSD, AAPL, SET:PTT on 1m / 5m / 15m / 1h / 4h / 1d.
 */
class MultiTimeframeSwitchStressTest {

    private val symbolsWithAnchor = listOf(
        "BTCUSDT" to 49_300.0,
        "OANDA:XAUUSD" to 3_637.0,
        "EURUSD" to 1.0709,
        "AAPL" to 235.0,
        "SET:PTT" to 38.0,
    )

    private val timeframesWithStepMs = listOf(
        "1m" to 60_000L,
        "5m" to 300_000L,
        "15m" to 900_000L,
        "1h" to 3_600_000L,
        "4h" to 14_400_000L,
        "1d" to 86_400_000L,
    )

    @Test
    fun normalizerSanitizesCorruptAndDuplicateBarsAndSortsAscending() {
        val raw = listOf(
            MarketBar(time = 3_000L, open = 10.0, high = 12.0, low = 9.0, close = 11.0, volume = 50.0),
            MarketBar(time = 1_000L, open = 10.0, high = 9.0, low = 11.0, close = 10.5, volume = 10.0), // inverted high < low
            MarketBar(time = 2_000L, open = Double.NaN, high = 11.0, low = 9.0, close = 10.0, volume = 5.0),
            MarketBar(time = 2_000L, open = 9.5, high = 10.0, low = 9.0, close = 10.5, volume = -12.0), // duplicate valid timestamp, clamp wick & vol
            MarketBar(time = 0L, open = 10.0, high = 10.0, low = 10.0, close = 10.0, volume = 1.0), // bad time
            MarketBar(time = 4_000L, open = -1.0, high = 10.0, low = 9.0, close = 9.5, volume = 1.0), // negative price
        )
        val clean = MarketBarNormalizer.sanitize(raw)
        assertEquals(2, clean.size, "Expected exactly 2 valid unique bars")
        assertEquals(2_000L, clean[0].time)
        assertEquals(10.5, clean[0].high, "High must cover open/close")
        assertEquals(0.0, clean[0].volume, "Negative volume must clamp to 0")
        assertEquals(3_000L, clean[1].time)
    }

    @Test
    fun normalizerAggregatesHourlyYahooBarsIntoExact4HourCandles() {
        val base = 1_766_534_400_000L // aligned to 4h UTC boundary
        val hourly = listOf(
            MarketBar(base + 0 * 3_600_000L, 100.0, 104.0, 99.0, 102.0, 10.0),
            MarketBar(base + 1 * 3_600_000L, 102.0, 108.0, 101.0, 105.0, 20.0),
            MarketBar(base + 2 * 3_600_000L, 105.0, 106.0, 97.5, 103.0, 30.0),
            MarketBar(base + 3 * 3_600_000L, 103.0, 107.0, 100.0, 106.5, 40.0),
            MarketBar(base + 4 * 3_600_000L, 106.5, 110.0, 106.0, 109.0, 15.0),
        )
        val h4 = MarketBarNormalizer.aggregateToTimeframe(hourly, 4L * 3_600_000L)
        assertEquals(2, h4.size, "5 hourly bars aligned on 4h boundary must produce 2 4h bars")
        assertEquals(base, h4[0].time)
        assertEquals(100.0, h4[0].open)
        assertEquals(108.0, h4[0].high)
        assertEquals(97.5, h4[0].low)
        assertEquals(106.5, h4[0].close)
        assertEquals(100.0, h4[0].volume)
        assertEquals(base + 14_400_000L, h4[1].time)
        assertEquals(106.5, h4[1].open)
        assertEquals(109.0, h4[1].close)
    }

    @Test
    fun all5SymbolsAcrossAll6TimeframesProduceCleanBarsAndZeroNaNIndicators() {
        val coreIndicators = setOf(
            "ema-20-50",
            "sma-50-200",
            "bb-20-2",
            "supertrend",
            "rsi-14",
            "macd",
            "stoch",
            "atr-14",
            "adx-14",
            "smc-structure",
            "smc-ob",
            "smc-fvg",
            "vpvr",
        )
        for ((symbol, anchor) in symbolsWithAnchor) {
            for ((tf, expectedStepMs) in timeframesWithStepMs) {
                val bars = MarketBarNormalizer.sanitize(
                    SeedMarketData.generateSampleBars(symbol, anchor, tf, count = 120),
                )
                assertEquals(120, bars.size, "$symbol $tf must produce 120 valid bars")
                for (i in 1 until bars.size) {
                    assertTrue(bars[i].time > bars[i - 1].time, "$symbol $tf non-monotonic time at $i")
                    assertEquals(expectedStepMs, bars[i].time - bars[i - 1].time, "$symbol $tf wrong step at $i")
                }
                val lastClose = bars.last().close
                assertTrue(abs(lastClose - anchor) / anchor < 0.01, "$symbol $tf drifted from anchor: $lastClose vs $anchor")

                val rsi = SeedMarketData.computeRsi14(bars)
                assertTrue(rsi != null && rsi.isFinite() && rsi in 0.0..100.0, "$symbol $tf bad RSI: $rsi")

                val atr = IndicatorMath.atr(bars, 14).filterNotNull()
                assertTrue(atr.isNotEmpty() && atr.all { it.isFinite() && it >= 0.0 }, "$symbol $tf bad ATR")

                val bundle = IndicatorEngine.computeBundle(bars, coreIndicators)
                for (line in bundle.lines) {
                    assertTrue(
                        line.values.all { it == null || it.isFinite() },
                        "$symbol $tf non-finite overlay line '${line.id}'",
                    )
                }
                for (pane in bundle.subPanes) {
                    for (series in pane.series) {
                        assertTrue(
                            series.values.all { it == null || it.isFinite() },
                            "$symbol $tf non-finite subpane series '${pane.indicatorId}/${series.id}'",
                        )
                    }
                }
                for (box in bundle.boxes) {
                    assertTrue(
                        box.topPrice.isFinite() && box.bottomPrice.isFinite() && box.topPrice >= box.bottomPrice,
                        "$symbol $tf invalid box '${box.id}'",
                    )
                }
            }
        }
    }
}
