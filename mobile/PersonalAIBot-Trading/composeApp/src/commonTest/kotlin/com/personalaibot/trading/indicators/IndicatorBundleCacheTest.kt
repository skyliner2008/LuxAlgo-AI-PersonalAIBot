package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.network.currentTimeMillis
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotSame
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * Cycle 301: Memoized Indicator Bundle LRU Cache & 800/3,000-bar Heavy Overlay Benchmark.
 */
class IndicatorBundleCacheTest {

    private fun makeBars(count: Int, seedOffset: Double = 0.0): List<MarketBar> {
        val t0 = 1_704_067_200_000L
        var px = 50_000.0 + seedOffset
        return List(count) { i ->
            val wave = sin(i * 0.14) * 140.0 + sin(i * 0.03) * 420.0
            val open = px
            val close = (50_000.0 + seedOffset + wave + i * 3.5).coerceAtLeast(100.0)
            val high = maxOf(open, close) + 95.0
            val low = minOf(open, close) - 90.0
            px = close
            MarketBar(
                time = t0 + i * 900_000L,
                open = open,
                high = high,
                low = low,
                close = close,
                volume = 1_000.0 + (i % 17) * 85.0,
            )
        }
    }

    private val heavyIds = setOf(
        "smc-mtf-ob-v156",
        "ichimoku",
        "vpvr",
        "bollinger-bands",
        "supertrend",
        "ema-20-50",
        "rsi-14",
        "macd",
    )

    @Test
    fun cachedHeavyOverlayMatchesColdComputeAndEliminatesRecomputeOnGestures() {
        IndicatorEngine.clearBundleCache()
        val bars800 = makeBars(800)
        val bars3000 = makeBars(3_000)

        val cold = IndicatorEngine.computeBundle(bars3000, heavyIds)

        val tMiss0 = currentTimeMillis()
        val firstCached = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars3000, heavyIds)
        val missMs = currentTimeMillis() - tMiss0

        assertEquals(cold.lines.size, firstCached.lines.size)
        assertEquals(cold.bands.size, firstCached.bands.size)
        assertEquals(cold.boxes.size, firstCached.boxes.size)
        assertEquals(cold.hLines.size, firstCached.hLines.size)
        assertEquals(cold.vpvrBuckets.size, firstCached.vpvrBuckets.size)
        assertEquals(cold.subPanes.size, firstCached.subPanes.size)

        val tHit0 = currentTimeMillis()
        var lastHit = firstCached
        repeat(20) {
            lastHit = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars3000, heavyIds)
        }
        val hits20Ms = currentTimeMillis() - tHit0
        assertSame(firstCached, lastHit, "Repeated pan/zoom/crosshair calls must return memoized bundle reference")

        // Also confirm 800-bar backfill key stays isolated in cache
        val hit800 = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars800, heavyIds)
        assertNotSame(firstCached, hit800, "Changing barCount (800 vs 3000) must invalidate cache key")
        val second800 = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars800, heavyIds)
        assertSame(hit800, second800)

        val stats = IndicatorEngine.bundleCacheStats()
        assertEquals(21L, stats.hits)
        assertEquals(2L, stats.misses)
        assertEquals(2, stats.size)
        println("[INDICATOR CACHE BENCH] 3000-bar cold=${missMs}ms | 20x cached=${hits20Ms}ms | lines=${cold.lines.size} boxes=${cold.boxes.size} vpvr=${cold.vpvrBuckets.size}")
        assertTrue(hits20Ms <= 50L, "20x cached 3,000-bar lookups should stay instantaneous, got ${hits20Ms}ms")
    }

    @Test
    fun cacheInvalidatesOnIntrabarTickSymbolTimeframeActiveIdsAndCustomPineEdit() {
        IndicatorEngine.clearBundleCache()
        val bars = makeBars(120)
        val scriptV1 = CustomPineScript("pine-1", "Demo", "demo.pine", "plot(close)", true)
        val scriptV2 = scriptV1.copy(source = "plot(high)")
        val idsWithPine = setOf("ema-20-50", "pine-1")

        val base = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars, idsWithPine, listOf(scriptV1))

        val ticked = bars.toMutableList()
        val last = ticked.last()
        ticked[ticked.lastIndex] = last.copy(close = last.close + 25.0, high = last.high + 25.0)
        val afterTick = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", ticked, idsWithPine, listOf(scriptV1))
        assertNotSame(base, afterTick)

        val diffSym = IndicatorEngine.computeBundleCached("ETHUSDT", "15m", bars, idsWithPine, listOf(scriptV1))
        assertNotSame(base, diffSym)

        val diffTf = IndicatorEngine.computeBundleCached("BTCUSDT", "1h", bars, idsWithPine, listOf(scriptV1))
        assertNotSame(base, diffTf)

        val diffIds = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars, setOf("ema-20-50"), listOf(scriptV1))
        assertNotSame(base, diffIds)

        val diffPine = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", bars, idsWithPine, listOf(scriptV2))
        assertNotSame(base, diffPine)

        assertEquals(6, IndicatorEngine.bundleCacheStats().size)
    }

    @Test
    fun cacheEnforcesLruBoundNormalizesSignedZeroAndSkipsSparseBars() {
        IndicatorEngine.clearBundleCache()
        val sparse = makeBars(4)
        val sparseRes = IndicatorEngine.computeBundleCached("BTCUSDT", "15m", sparse, setOf("ema-20-50"))
        assertTrue(sparseRes.lines.isEmpty())
        assertEquals(0, IndicatorEngine.bundleCacheStats().size)

        val barsPosZero = makeBars(20).let { list -> list.dropLast(1) + list.last().copy(volume = 0.0) }
        val barsNegZero = makeBars(20).let { list -> list.dropLast(1) + list.last().copy(volume = -0.0) }
        val k1 = IndicatorEngine.buildCacheKey("BTCUSDT", "15m", barsPosZero, setOf("ema-20-50"))
        val k2 = IndicatorEngine.buildCacheKey("BTCUSDT", "15m", barsNegZero, setOf("ema-20-50"))
        assertEquals(k1, k2, "Signed -0.0 and +0.0 volume must normalize to identical cache key")

        repeat(16) { idx ->
            IndicatorEngine.computeBundleCached("SYM$idx", "15m", barsPosZero, setOf("ema-20-50"))
        }
        assertTrue(IndicatorEngine.bundleCacheStats().size <= 12, "LRU cache must stay bounded at <= 12 entries")
    }

    @Test
    fun cacheStaysStrictlyBoundedUnderLruEviction() {
        IndicatorEngine.clearBundleCache()
        val bars = makeBars(60)
        repeat(18) { i ->
            IndicatorEngine.computeBundleCached("SYM$i", "15m", bars, setOf("ema-20-50"))
        }
        val stats = IndicatorEngine.bundleCacheStats()
        assertEquals(12, stats.size, "LRU cache must never exceed MAX_BUNDLE_CACHE_ENTRIES (12)")
        assertEquals(18L, stats.misses)

        // Most recently inserted entry (SYM17) must remain a hot cache hit
        IndicatorEngine.computeBundleCached("SYM17", "15m", bars, setOf("ema-20-50"))
        assertEquals(1L, IndicatorEngine.bundleCacheStats().hits)
    }

    @Test
    fun cacheNormalizesNonFiniteOhlcvAndGuardsMidpointOverflow() {
        val base = makeBars(60)
        val kNan = IndicatorEngine.buildCacheKey(
            " btcusdt ",
            " 15M ",
            base.dropLast(1) + base.last().copy(close = Double.NaN, high = Double.POSITIVE_INFINITY, volume = -0.0),
            setOf("ema-20-50"),
        )
        val kZero = IndicatorEngine.buildCacheKey(
            "BTCUSDT",
            "15m",
            base.dropLast(1) + base.last().copy(close = 0.0, high = 0.0, volume = 0.0),
            setOf("ema-20-50"),
        )
        assertEquals(kZero, kNan, "NaN/Infinity/-0.0 OHLCV must normalize cleanly to 0.0 in cache key")

        val hugeBars = List(60) { i ->
            MarketBar(
                time = 1_704_067_200_000L + i * 900_000L,
                open = 1e308,
                high = 1e308,
                low = 1e308,
                close = 1e308,
                volume = 1_000.0,
            )
        }
        val bundle = IndicatorEngine.computeBundle(hugeBars, setOf("donchian", "ichimoku"))
        val dcMid = bundle.lines.first { it.id == "dc-mid" }.values.filterNotNull()
        val tenkan = bundle.lines.first { it.id == "ichi-tenkan" }.values.filterNotNull()
        val spanA = bundle.lines.first { it.id == "ichi-a" }.values.filterNotNull()
        assertTrue(dcMid.isNotEmpty() && dcMid.all { it.isFinite() }, "Donchian midpoint must not overflow on 1e308 bars")
        assertTrue(tenkan.isNotEmpty() && tenkan.all { it.isFinite() }, "Ichimoku tenkan must not overflow on 1e308 bars")
        assertTrue(spanA.isNotEmpty() && spanA.all { it.isFinite() }, "Ichimoku spanA must not overflow on 1e308 bars")
    }

    @Test
    fun sanitizeBarsHandlesAllNanAndInvertedEnvelopeWithoutCrash() {
        val allNan = List(10) { i ->
            MarketBar(
                time = 1_704_067_200_000L + i * 900_000L,
                open = Double.NaN,
                high = Double.NaN,
                low = Double.NaN,
                close = Double.NaN,
                volume = Double.NaN,
            )
        }
        val emptyBundle = IndicatorEngine.computeBundle(allNan, setOf("ema-20-50", "donchian"))
        assertTrue(emptyBundle.lines.isEmpty(), "All-NaN bar slice must return empty indicator bundle cleanly")

        val inverted = makeBars(30).mapIndexed { i, b ->
            if (i % 5 == 0) b.copy(high = b.low - 10.0, low = b.high + 10.0, volume = -5.0) else b
        }
        val cleanBundle = IndicatorEngine.computeBundle(inverted, setOf("ema-20-50", "donchian"))
        assertTrue(cleanBundle.lines.isNotEmpty())
        assertTrue(cleanBundle.lines.flatMap { it.values }.filterNotNull().all { it.isFinite() })
    }

    @Test
    fun emptyActiveIdsAndConstantPriceBarsReturnCleanFiniteResults() {
        val bars = List(30) { i ->
            MarketBar(
                time = 1_704_067_200_000L + i * 900_000L,
                open = 100.0,
                high = 100.0,
                low = 100.0,
                close = 100.0,
                volume = -0.0,
            )
        }
        val emptyActive = IndicatorEngine.computeBundle(bars, emptySet())
        assertTrue(emptyActive.lines.isEmpty())
        assertTrue(emptyActive.subPanes.isEmpty())

        val flat = IndicatorEngine.computeBundle(bars, setOf("donchian", "keltner", "ichimoku"))
        assertTrue(flat.lines.isNotEmpty())
        assertTrue(flat.lines.flatMap { it.values }.filterNotNull().all { it.isFinite() })
    }
}
