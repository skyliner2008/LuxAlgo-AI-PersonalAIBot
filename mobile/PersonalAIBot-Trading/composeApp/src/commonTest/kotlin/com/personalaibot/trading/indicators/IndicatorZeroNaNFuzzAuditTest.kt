package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertTrue

class IndicatorZeroNaNFuzzAuditTest {

    private fun bar(i: Int, open: Double, high: Double, low: Double, close: Double, volume: Double): MarketBar =
        MarketBar(
            time = 1_700_000_000_000L + i * 900_000L,
            open = open,
            high = high,
            low = low,
            close = close,
            volume = volume,
        )

    private fun buildScenarios(): List<Pair<String, List<MarketBar>>> = buildList {
        add("empty" to emptyList())
        for (n in 1..5) {
            add("sparse_$n" to List(n) { i -> bar(i, 100.0 + i, 101.0 + i, 99.0 + i, 100.5 + i, 500.0 + i * 10) })
        }
        add("flat_zero_vol" to List(80) { i -> bar(i, 100.0, 100.0, 100.0, 100.0, 0.0) })
        add("flat_const_vol" to List(80) { i -> bar(i, 100.0, 100.0, 100.0, 100.0, 1_000.0) })
        add("tiny_sub_pip" to List(80) { i ->
            val base = 0.00008 + if (i % 4 == 0) 0.0 else sin(i * 0.4) * 1e-8
            val wick = if (i % 3 == 0) 0.0 else 5e-9
            bar(i, base, base + wick, (base - wick).coerceAtLeast(1e-9), base, if (i % 5 == 0) 0.0 else 10.0)
        })
        add("extreme_gap_shock" to List(80) { i ->
            val close = when {
                i < 20 -> 100.0 + i * 0.5
                i == 20 -> 100_000.0
                i < 35 -> 95_000.0 + (i % 3) * 1_000.0
                i == 35 -> 0.01
                i < 55 -> 0.01 + (i % 2) * 0.005
                i == 55 -> 50_000.0
                else -> 50_000.0 - (i - 55) * 200.0
            }
            val open = if (i % 7 == 0) close * 0.5 else close
            val high = maxOf(open, close) * (if (i % 10 == 0) 2.0 else 1.0)
            val low = (minOf(open, close) * (if (i % 11 == 0) 0.5 else 1.0)).coerceAtLeast(0.0001)
            val vol = when {
                i % 6 == 0 -> 0.0
                i % 13 == 0 -> 1e12
                else -> 1_500.0
            }
            bar(i, open, high, low, close, vol)
        })
        add("zero_and_flat_mix" to List(40) { i ->
            when {
                i < 10 -> bar(i, 0.0, 0.0, 0.0, 0.0, 0.0)
                i < 20 -> bar(i, 0.0001, 0.0001, 0.0001, 0.0001, 0.0)
                i == 20 -> bar(i, 0.0001, 10_000.0, 0.0001, 10_000.0, 5_000.0)
                else -> bar(i, 10_000.0, 10_000.0, 10_000.0, 10_000.0, 100.0)
            }
        })
        add("inverted_ohlc_neg_vol" to List(60) { i ->
            val p = 100.0 + sin(i * 0.3) * 5.0
            bar(i, p, p - 2.0, p + 2.0, p, -50.0)
        })
        add("nan_inf_tick_injection" to List(60) { i ->
            when {
                i == 15 -> bar(i, Double.NaN, Double.NaN, Double.NaN, Double.NaN, Double.NaN)
                i == 30 -> bar(i, 100.0, Double.POSITIVE_INFINITY, 99.0, 100.0, 1_000.0)
                i == 45 -> bar(i, 100.0, 101.0, Double.NEGATIVE_INFINITY, 100.0, Double.POSITIVE_INFINITY)
                else -> bar(i, 100.0 + sin(i * 0.2), 102.0 + sin(i * 0.2), 98.0 + sin(i * 0.2), 100.5 + sin(i * 0.2), 500.0)
            }
        })
        add("extreme_magnitude_1e155" to List(60) { i ->
            val p = if (i % 2 == 0) 1e155 else 2e155
            bar(i, p, p * 1.1, p * 0.9, p, 1e10)
        })
    }

    private fun validateBundle(scenario: String, id: String, bundle: ChartIndicatorBundle, violations: MutableList<String>) {
        fun record(msg: String) {
            if (violations.size < 40) violations += "[$scenario | $id] $msg"
        }
        for (line in bundle.lines) {
            if (line.values.any { it != null && !it.isFinite() }) {
                record("non-finite line '${line.id}'")
            }
        }
        for (band in bundle.bands) {
            if (band.upper.any { it != null && !it.isFinite() }) {
                record("non-finite band.upper '${band.id}'")
            }
            if (band.lower.any { it != null && !it.isFinite() }) {
                record("non-finite band.lower '${band.id}'")
            }
        }
        for (box in bundle.boxes) {
            if (!box.topPrice.isFinite() || !box.bottomPrice.isFinite()) {
                record("non-finite box '${box.id}'")
            }
            if (box.topPrice < box.bottomPrice - 1e-12) {
                record("inverted box '${box.id}' top=${box.topPrice} < bottom=${box.bottomPrice}")
            }
        }
        for (hl in bundle.hLines) {
            if (!hl.price.isFinite()) {
                record("non-finite hLine '${hl.id}'")
            }
        }
        for (mk in bundle.markers) {
            if (!mk.price.isFinite()) {
                record("non-finite marker '${mk.text}'")
            }
        }
        for (b in bundle.vpvrBuckets) {
            if (!b.priceLow.isFinite() || !b.priceHigh.isFinite() || !b.bullVolume.isFinite() || !b.bearVolume.isFinite()) {
                record("non-finite vpvrBucket")
            }
            if (b.bullVolume < -1e-9 || b.bearVolume < -1e-9) {
                record("negative vpvr volume bull=${b.bullVolume} bear=${b.bearVolume}")
            }
        }
        for (pane in bundle.subPanes) {
            if (pane.refLevels.any { !it.isFinite() }) {
                record("non-finite subPane refLevel '${pane.indicatorId}'")
            }
            if (pane.fixedMin != null && !pane.fixedMin.isFinite()) {
                record("non-finite subPane fixedMin '${pane.indicatorId}'")
            }
            if (pane.fixedMax != null && !pane.fixedMax.isFinite()) {
                record("non-finite subPane fixedMax '${pane.indicatorId}'")
            }
            for (s in pane.series) {
                if (s.values.any { it != null && !it.isFinite() }) {
                    record("non-finite subPane series '${pane.indicatorId}.${s.id}'")
                }
            }
        }
    }

    @Test
    fun allCatalogIndicatorsProduceZeroNaNAndZeroInfinityAcrossAdversarialFuzzSuites() {
        val catalog = IndicatorEngine.catalog
        assertTrue(catalog.size >= 107, "Expected >=107 catalog indicators, got ${catalog.size}")
        val violations = mutableListOf<String>()

        for ((scenario, bars) in buildScenarios()) {
            for (ind in catalog) {
                try {
                    val bundle = IndicatorEngine.computeBundle(bars, setOf(ind.id))
                    validateBundle(scenario, ind.id, bundle, violations)
                } catch (t: Throwable) {
                    if (violations.size < 40) {
                        violations += "[$scenario | ${ind.id}] threw ${t::class.simpleName}: ${t.message}"
                    }
                }
            }
        }

        assertTrue(
            violations.isEmpty(),
            "Found ${violations.size}+ indicator fuzz violations:\n${violations.joinToString("\n")}",
        )
    }
}
