package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MarketBarStitchTest {

    @Test
    fun stitchOlderBarsSanitizesDedupesAndEnforcesMonotonicOrder() {
        val older = listOf(
            MarketBar(time = 2_000L, open = 101.0, high = 102.0, low = 99.0, close = 100.0, volume = 5.0),
            MarketBar(time = 1_000L, open = 100.0, high = 101.0, low = 99.0, close = 100.5, volume = -3.0),
            MarketBar(time = 1_500L, open = Double.NaN, high = 101.0, low = 99.0, close = 100.0, volume = 1.0),
            MarketBar(time = 1_600L, open = 100.0, high = 98.0, low = 99.0, close = 98.5, volume = 2.0), // inverted
            MarketBar(time = 3_000L, open = 105.0, high = 106.0, low = 104.0, close = 105.5, volume = 10.0), // overlaps existing
        )
        val existing = listOf(
            MarketBar(time = 4_000L, open = 107.0, high = 107.5, low = 106.5, close = 109.0, volume = 8.0), // high < close -> clamped
            MarketBar(time = 3_000L, open = 105.0, high = 108.0, low = 104.0, close = 107.0, volume = 12.0), // preferred
        )

        val stitched = MarketBarNormalizer.stitchOlderBars(existing = existing, older = older)
        assertEquals(listOf(1_000L, 2_000L, 3_000L, 4_000L), stitched.map { it.time })
        // Negative volume clamped to 0.0
        assertEquals(0.0, stitched[0].volume)
        // Duplicate timestamp keeps existing bar (close 107.0, volume 12.0)
        assertEquals(107.0, stitched[2].close)
        assertEquals(12.0, stitched[2].volume)
        // High clamped up to close
        assertEquals(109.0, stitched[3].high)
        // Strictly ascending timestamps
        for (i in 1 until stitched.size) {
            assertTrue(stitched[i].time > stitched[i - 1].time)
        }
    }

    @Test
    fun stitchOlderBarsRespectsMaxBarsKeepingNewest() {
        val older = (1..5).map { idx ->
            MarketBar(time = idx * 1_000L, open = 10.0, high = 11.0, low = 9.0, close = 10.5, volume = 1.0)
        }
        val existing = (6..8).map { idx ->
            MarketBar(time = idx * 1_000L, open = 10.0, high = 11.0, low = 9.0, close = 10.5, volume = 1.0)
        }
        val capped = MarketBarNormalizer.stitchOlderBars(existing = existing, older = older, maxBars = 4)
        assertEquals(listOf(5_000L, 6_000L, 7_000L, 8_000L), capped.map { it.time })
    }

    @Test
    fun detectBarGapsFlagsMissingIntervalsWithoutMutatingBars() {
        val tfMs = 15 * 60_000L
        val base = 1_784_150_400_000L
        fun bar(idx: Int) = MarketBar(time = base + idx * tfMs, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 10.0)

        val clean = MarketBarNormalizer.detectBarGaps(listOf(bar(0), bar(1), bar(2), bar(3)), expectedIntervalMs = tfMs)
        assertEquals(0, clean.gapCount)
        assertEquals(0, clean.totalMissingBars)
        assertEquals(1.0, clean.continuityRatio)

        val gappedInput = listOf(bar(0), bar(1), bar(4), bar(5), bar(7))
        val report = MarketBarNormalizer.detectBarGaps(gappedInput, expectedIntervalMs = tfMs)
        assertEquals(5, report.totalBars)
        assertEquals(2, report.gapCount)
        assertEquals(3, report.totalMissingBars)
        assertEquals(2, report.maxGapBars)
        assertEquals(0.625, report.continuityRatio)
        assertEquals(2, report.gaps.size)
        // Original list preserved untouched
        assertEquals(5, gappedInput.size)
    }

    @Test
    fun auditBarSeriesEnforcesDepthGuardAndReportsGapsWithoutMutatingPrices() {
        val tfMs = 4 * 60 * 60_000L
        assertEquals(tfMs, MarketBarNormalizer.timeframeToIntervalMs("4h"))
        val base = 1_784_150_400_000L
        val raw = listOf(0, 1, 2, 5, 6, 7).map { idx ->
            MarketBar(time = base + idx * tfMs, open = 100.0 + idx, high = 102.0 + idx, low = 99.0 + idx, close = 101.0 + idx, volume = 10.0)
        }
        val (bounded, report) = MarketBarNormalizer.auditBarSeries(raw, timeframe = "4h", maxDepth = 4)
        assertEquals(4, bounded.size)
        assertEquals(raw.last().close, bounded.last().close)
        assertEquals(1, report.gapCount)
        assertEquals(2, report.totalMissingBars)
        // Non-positive maxDepth clamped safely to 1 newest bar
        val (minOne, minReport) = MarketBarNormalizer.auditBarSeries(raw, timeframe = "4h", maxDepth = 0)
        assertEquals(1, minOne.size)
        assertEquals(raw.last().time, minOne.first().time)
        assertEquals(0, minReport.gapCount)
    }

    @Test
    fun aggregateToTimeframeHandlesPartialUnsortedDupAndNanVolume() {
        val h1 = 3_600_000L
        val h4 = 4L * h1
        val b0 = 400_000L * h4
        val raw = listOf(
            MarketBar(time = b0 + 2 * h1, open = 102.0, high = 110.0, low = 101.0, close = 108.0, volume = Double.NaN),
            MarketBar(time = b0, open = 100.0, high = 103.0, low = 98.0, close = 101.0, volume = 10.0),
            MarketBar(time = b0 + h1, open = 101.0, high = 104.0, low = 99.0, close = 102.0, volume = -5.0),
            MarketBar(time = b0 + h1, open = 101.5, high = 105.0, low = 99.5, close = 103.0, volume = 20.0),
            MarketBar(time = b0 + h4, open = 109.0, high = 112.0, low = 107.0, close = 111.0, volume = 7.0),
        )
        val agg = MarketBarNormalizer.aggregateToTimeframe(raw, h4)
        assertEquals(2, agg.size)
        assertEquals(b0, agg[0].time)
        assertEquals(100.0, agg[0].open)
        assertEquals(110.0, agg[0].high)
        assertEquals(98.0, agg[0].low)
        assertEquals(108.0, agg[0].close)
        assertEquals(30.0, agg[0].volume)
        assertEquals(b0 + h4, agg[1].time)
        assertEquals(111.0, agg[1].close)
        assertEquals(7.0, agg[1].volume)
        // Non-positive bucketMs returns sanitized base bars unchanged
        assertEquals(4, MarketBarNormalizer.aggregateToTimeframe(raw, 0L).size)
    }

    @Test
    fun symbolNormalizationHandlesSlashesWhitespaceAndShorthands() {
        assertEquals("BTCUSD", GeminiRoutingConfig.normalizeCanonicalSymbol(" btc\u200B\u2060/usd "))
        assertEquals("BTCUSDT", GeminiRoutingConfig.normalizeCanonicalSymbol(":BTCUSDT"))
        assertEquals("gemini-4-live", GeminiRoutingConfig.sanitizeLiveModel(" gemini-4\u200B-live "))
        assertEquals("OANDA:XAUUSD", GeminiRoutingConfig.normalizeCanonicalSymbol("oanda:xau\u200B/usd"))
        assertEquals("BTCUSDT", GeminiRoutingConfig.toBinanceSymbol(" btc\u200B/usd "))
        assertTrue(GeminiRoutingConfig.isCryptoSymbol(" btc\u200B\u2060-usd "))
        assertEquals("FX:EURUSD", GeminiRoutingConfig.normalizeCanonicalSymbol(" fx:eur/usd "))
        assertEquals("SET:PTT", GeminiRoutingConfig.normalizeCanonicalSymbol("set:ptt"))
        assertEquals("", GeminiRoutingConfig.normalizeCanonicalSymbol("   "))
        assertEquals("BTCUSDT", GeminiRoutingConfig.toBinanceSymbol(" btc/usd "))
        assertEquals("SOLUSDT", GeminiRoutingConfig.toBinanceSymbol("SOL-USD"))
        assertEquals("ETHUSDT", GeminiRoutingConfig.toBinanceSymbol("eth/usdt"))
        assertEquals("", GeminiRoutingConfig.toBinanceSymbol("   "))
        assertTrue(GeminiRoutingConfig.isCryptoSymbol(" btc-usd "))
        assertTrue(GeminiRoutingConfig.isCryptoSymbol("eth/usd"))
    }

    @Test
    fun fallbackQuoteGuardRejectsZeroNonFiniteAndInvertedSpreadQuotes() {
        assertTrue(MarketBarFetchHelper.isUsableFallbackQuote(close = 2650.5, bid = 2650.0, ask = 2651.0))
        assertTrue(MarketBarFetchHelper.isUsableFallbackQuote(close = 50_000.0))
        assertTrue(!MarketBarFetchHelper.isUsableFallbackQuote(close = 0.0))
        assertTrue(!MarketBarFetchHelper.isUsableFallbackQuote(close = Double.NaN))
        assertTrue(!MarketBarFetchHelper.isUsableFallbackQuote(close = 2650.5, bid = 2652.0, ask = 2651.0))
        assertTrue(!MarketBarFetchHelper.isUsableFallbackQuote(close = 2650.5, bid = 2650.0))
    }

    @Test
    fun gapDetectionHandlesDuplicateUnsortedBarsAndWeekendTolerance() {
        val tfMs = 15 * 60_000L
        val base = 1_784_150_400_000L
        fun bar(idx: Int, close: Double = 101.0) = MarketBar(time = base + idx * tfMs, open = 100.0, high = 102.0, low = 99.0, close = close, volume = 10.0)
        val raw = listOf(bar(4, 104.0), bar(0, 100.0), bar(1, 101.0), bar(1, 101.5))
        val clean = MarketBarNormalizer.sanitize(raw)
        assertEquals(listOf(base, base + tfMs, base + 4 * tfMs), clean.map { it.time })
        assertEquals(101.5, clean[1].close)
        val report = MarketBarNormalizer.detectBarGaps(clean, expectedIntervalMs = tfMs)
        assertEquals(1, report.gapCount)
        assertEquals(2, report.totalMissingBars)
    }

    @Test
    fun feedCacheKeyAndTtlHandleBlankPrefixAndMixedCaseBoundaries() {
        assertEquals("", MarketBarFetchHelper.feedCacheKey("   \u200B\uFEFF", "15m"))
        assertEquals("", MarketBarFetchHelper.feedCacheKey("BINANCE:", "1m"))
        assertEquals("BTCUSDT:1m", MarketBarFetchHelper.feedCacheKey(":btcusdt", " 1\u200BM "))
        assertEquals("OANDA:XAUUSD:15m", MarketBarFetchHelper.feedCacheKey(" oanda : xau\u200B/usd ", " 1\u20605M "))
        assertEquals(15_000L, MarketBarFetchHelper.feedCacheTtlMs(" 1\u200BM "))
        assertEquals(30_000L, MarketBarFetchHelper.feedCacheTtlMs("5m"))
        assertEquals(60_000L, MarketBarFetchHelper.feedCacheTtlMs("15m"))
        assertEquals(120_000L, MarketBarFetchHelper.feedCacheTtlMs("4h"))
    }

    @Test
    fun detectBarGapsGuardsNonFiniteMultiplierAndAuditClampsNonPositiveDepth() {
        val tfMs = 15 * 60_000L
        val base = 1_784_150_400_000L
        fun bar(idx: Int) = MarketBar(time = base + idx * tfMs, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 1.0)
        val gapped = listOf(bar(0), bar(1), bar(4))
        val nanReport = MarketBarNormalizer.detectBarGaps(gapped, expectedIntervalMs = tfMs, maxGapMultiplier = Double.NaN)
        assertEquals(1, nanReport.gapCount)
        assertEquals(2, nanReport.totalMissingBars)
        val (boundedNeg, _) = MarketBarNormalizer.auditBarSeries(gapped, timeframe = "15m", maxDepth = -5)
        assertEquals(1, boundedNeg.size)
        assertEquals(bar(4).time, boundedNeg.first().time)
    }

    @Test
    fun aggregateToTimeframeGuardsVolumeOverflowAndUnknownTimeframeFallback() {
        val base = 1_784_150_400_000L
        val overflowBars = listOf(
            MarketBar(time = base, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 1e308),
            MarketBar(time = base + 60_000L, open = 101.0, high = 103.0, low = 100.0, close = 102.0, volume = 1e308),
        )
        val agg = MarketBarNormalizer.aggregateToTimeframe(overflowBars, 3_600_000L)
        assertEquals(1, agg.size)
        assertEquals(0.0, agg.first().volume)
        assertEquals(900_000L, MarketBarNormalizer.timeframeToIntervalMs("unknown_tf"))
        assertEquals(3_600_000L, MarketBarNormalizer.timeframeToIntervalMs(" 1\u200B\u2060H "))
        val singlePass = (0 until 1_500).map { i ->
            MarketBar(time = base + i * 1_000L, open = 100.0 + i * 0.01, high = 101.0 + i * 0.01, low = 99.0 + i * 0.01, close = 100.5 + i * 0.01, volume = 1.0)
        }
        val aggHuge = MarketBarNormalizer.aggregateToTimeframe(singlePass, 86_400_000L)
        assertEquals(1, aggHuge.size)
        assertEquals(1_500.0, aggHuge.first().volume)
    }

    @Test
    fun computeFeedChangePctGuardsOverflowNegativeAndNonFinitePrices() {
        val base = 1_784_150_400_000L
        val bars = listOf(MarketBar(time = base, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 10.0))
        assertEquals(2.34, MarketBarFetchHelper.computeFeedChangePct(bars, 102.345))
        assertEquals(0.0, MarketBarFetchHelper.computeFeedChangePct(bars, -10.0))
        assertEquals(0.0, MarketBarFetchHelper.computeFeedChangePct(bars, 0.0))
        assertEquals(0.0, MarketBarFetchHelper.computeFeedChangePct(bars, Double.NaN))
        assertEquals(
            0.0,
            MarketBarFetchHelper.computeFeedChangePct(
                listOf(MarketBar(time = base, open = 1e-308, high = 1e-308, low = 1e-308, close = 1e-308, volume = 1.0)),
                1e10,
            ),
        )
    }

    @Test
    fun sanitizeNormalizesNegZeroVolumeAndDeduplicatesLatestBar() {
        val base = 1_784_150_400_000L
        val clean = MarketBarNormalizer.sanitize(
            listOf(
                MarketBar(time = base, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = -0.0),
                MarketBar(time = base, open = 100.0, high = 103.0, low = 98.0, close = 102.0, volume = -0.0),
            ),
        )
        assertEquals(1, clean.size)
        assertEquals(102.0, clean.first().close)
        assertEquals(0.0, clean.first().volume)
        assertEquals(0.0.toBits(), clean.first().volume.toBits())
    }

    @Test
    fun detectBarGapsSurvivesHugeDeltaOverflowAndNegativeMaxGaps() {
        val base = 1_000L
        val hugeGap = listOf(
            MarketBar(time = base, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 1.0),
            MarketBar(time = base + 5_000L * 86_400_000L, open = 100.0, high = 102.0, low = 99.0, close = 101.0, volume = 1.0),
        )
        val report = MarketBarNormalizer.detectBarGaps(hugeGap, expectedIntervalMs = 1L, maxGapsReturned = -3)
        assertEquals(1, report.gapCount)
        assertEquals(1_000_000, report.maxGapBars)
        assertEquals(0, report.gaps.size)
        assertTrue(report.continuityRatio in 0.0..1.0)
    }
}
