package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class VelaClassicCatalogTest {

    private fun sampleBars(count: Int): List<MarketBar> {
        val out = ArrayList<MarketBar>(count)
        var price = 100.0
        for (i in 0 until count) {
            val drift = 0.22 * sin(i * 0.17) + 0.08 * sin(i * 0.43) + 0.03
            val open = price
            val close = (price + drift).coerceAtLeast(10.0)
            val high = maxOf(open, close) + 0.45 + (i % 5) * 0.08
            val low = (minOf(open, close) - 0.40 - (i % 4) * 0.07).coerceAtLeast(1.0)
            val vol = 500.0 + (i % 9) * 180.0 + (if (close >= open) 120.0 else 60.0)
            out += MarketBar(
                time = 1_700_000_000_000L + i * 900_000L,
                open = open,
                high = high,
                low = low,
                close = close,
                volume = vol,
            )
            price = close
        }
        return out
    }

    @Test
    fun catalogExceedsWebVela107ParityWithUniqueIds() {
        val catalog = IndicatorEngine.catalog
        assertTrue(catalog.size >= 115, "Expected >=115 built-in indicators (got ${catalog.size})")
        assertEquals(catalog.size, catalog.map { it.id }.toSet().size, "Duplicate indicator IDs detected")
        assertTrue(VelaClassicCatalog.definitions.size >= 90, "Expected >=90 Vela classic extensions")
    }

    @Test
    fun everyBuiltInIndicatorComputesFiniteOutputWithoutCrash() {
        val bars = sampleBars(160)
        for (ind in IndicatorEngine.catalog) {
            val bundle = IndicatorEngine.computeBundle(bars, setOf(ind.id))
            if (ind.id in VelaClassicCatalog.allIds) {
                val hasOutput = bundle.lines.isNotEmpty() ||
                    bundle.bands.isNotEmpty() ||
                    bundle.markers.isNotEmpty() ||
                    bundle.subPanes.isNotEmpty()
                assertTrue(hasOutput, "Vela Classic indicator ${ind.id} produced zero renderable output")
            }
            for (line in bundle.lines) {
                assertTrue(line.values.all { it == null || it.isFinite() }, "Non-finite line value in ${ind.id}")
            }
            for (pane in bundle.subPanes) {
                for (s in pane.series) {
                    assertTrue(s.values.all { it == null || it.isFinite() }, "Non-finite subpane value in ${ind.id}")
                }
            }
        }
    }

    @Test
    fun shortSeriesAndEmptyGuardsNeverThrow() {
        val allIds = IndicatorEngine.catalog.map { it.id }.toSet()
        val emptyBundle = IndicatorEngine.computeBundle(emptyList(), allIds)
        assertTrue(emptyBundle.lines.isEmpty() && emptyBundle.subPanes.isEmpty())

        val shortBars = sampleBars(6)
        val shortBundle = IndicatorEngine.computeBundle(shortBars, allIds)
        for (line in shortBundle.lines) {
            assertTrue(line.values.all { it == null || it.isFinite() })
        }
        for (pane in shortBundle.subPanes) {
            for (s in pane.series) {
                assertTrue(s.values.all { it == null || it.isFinite() })
            }
        }
    }
}
