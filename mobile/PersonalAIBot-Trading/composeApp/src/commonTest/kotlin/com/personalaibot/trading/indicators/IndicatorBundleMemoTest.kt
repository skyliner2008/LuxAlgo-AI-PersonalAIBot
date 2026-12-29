package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame
import kotlin.test.assertTrue

class IndicatorBundleMemoTest {

    private fun sampleBars(count: Int = 80, lastCloseOffset: Double = 0.0): List<MarketBar> =
        (0 until count).map { i ->
            val base = 2_600.0 + (i % 9) * 2.0 + if (i == count - 1) lastCloseOffset else 0.0
            MarketBar(
                time = 1_784_000_000_000L + i * 900_000L,
                open = base - 1.0,
                high = base + 3.0,
                low = base - 3.0,
                close = base + 0.5,
                volume = 120.0 + i,
            )
        }

    @Test
    fun computeBundleCachedHitsOnIdenticalInputsAndInvalidatesOnChange() {
        IndicatorEngine.clearBundleCache()
        val bars = sampleBars()
        val active = setOf("smc-mtf-ob-sweeps", "ema-20-50")

        val first = IndicatorEngine.computeBundleCached("OANDA:XAUUSD", "15m", bars, active)
        val second = IndicatorEngine.computeBundleCached("oanda:xauusd", "15M", bars, active)
        assertSame(first, second)
        val stats1 = IndicatorEngine.bundleCacheStats()
        assertEquals(1L, stats1.misses)
        assertEquals(1L, stats1.hits)

        // Mutating last bar close invalidates cache
        val updatedBars = sampleBars(lastCloseOffset = 5.0)
        IndicatorEngine.computeBundleCached("OANDA:XAUUSD", "15m", updatedBars, active)
        assertEquals(2L, IndicatorEngine.bundleCacheStats().misses)

        // Order-independent customPineScripts hashing produces a cache hit
        val scriptA = CustomPineScript(id = "c-a", name = "A", fileName = "a.pine", source = "plot(close)", overlay = true)
        val scriptB = CustomPineScript(id = "c-b", name = "B", fileName = "b.pine", source = "plot(open)", overlay = true)
        val activeWithCustom = setOf("c-a", "c-b")
        val c1 = IndicatorEngine.computeBundleCached("BTCUSDT", "1h", bars, activeWithCustom, listOf(scriptA, scriptB))
        val c2 = IndicatorEngine.computeBundleCached("BTCUSDT", "1h", bars, activeWithCustom, listOf(scriptB, scriptA))
        assertSame(c1, c2)

        // LRU cap keeps cache bounded
        for (i in 1..16) {
            IndicatorEngine.computeBundleCached("SYM$i", "15m", bars, setOf("ema-20-50"))
        }
        assertTrue(IndicatorEngine.bundleCacheStats().size <= 12)
    }
}
