package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WatchlistVolatilitySkewHelperTest {

    private fun item(symbol: String, price: Double, changePct: Double) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "BINANCE",
        feedMode = "live",
        assetClass = "crypto",
        price = price,
        changePct = changePct,
        decimals = 2,
    )

    @Test
    fun classifiesOutlierSpikeActiveAndCalmAcrossWatchlist() {
        val spike = WatchlistVolatilitySkewHelper.summarize(
            listOf(
                item("BTCUSDT", 100_000.0, 0.8),
                item("ETHUSDT", 3_000.0, -1.0),
                item("SOLUSDT", 150.0, 1.2),
                item("BINANCE:DOGEUSDT", 0.3, 6.5), // >= 2x median (1.0 -> 2.0) and >= 1.5
            ),
        )
        assertEquals(WatchlistVolSkewState.OUTLIER_SPIKE, spike.state)
        assertEquals(4, spike.sampleCount)
        assertEquals(1, spike.outlierCount)
        assertEquals("DOGEUSDT", spike.topMoverSymbol)
        assertTrue(spike.medianAbsMovePct > 1.0 && spike.medianAbsMovePct < 1.2)

        val active = WatchlistVolatilitySkewHelper.summarize(
            listOf(
                item("BTCUSDT", 100_000.0, 2.0),
                item("ETHUSDT", 3_000.0, -2.5),
                item("SOLUSDT", 150.0, 2.8),
            ),
        )
        assertEquals(WatchlistVolSkewState.ACTIVE, active.state)
        assertEquals(0, active.outlierCount)

        val calm = WatchlistVolatilitySkewHelper.summarize(
            listOf(
                item("BTCUSDT", 100_000.0, 0.2),
                item("ETHUSDT", 3_000.0, -0.3),
                item("SOLUSDT", 150.0, 0.5),
            ),
        )
        assertEquals(WatchlistVolSkewState.CALM, calm.state)
        assertEquals(0, calm.outlierCount)
    }

    @Test
    fun guardsShortZeroAndNonFiniteItems() {
        val empty = WatchlistVolatilitySkewHelper.summarize(
            listOf(
                item("BTCUSDT", 100_000.0, Double.NaN),
                item("ETHUSDT", 0.0, 5.0),
                item("SOLUSDT", 150.0, 0.8),
                item("XRPUSDT", 1.0, -0.4),
            ),
        )
        assertEquals(WatchlistVolSkewState.EMPTY, empty.state)
        assertEquals(2, empty.sampleCount)
        assertNull(empty.topMoverSymbol)
    }

    @Test
    fun emitsDistinctFiveLanguageLabelsForEveryState() {
        val evals = listOf(
            WatchlistVolatilitySkewHelper.summarize(
                listOf(item("BTCUSDT", 100.0, 0.5), item("ETHUSDT", 100.0, 0.6), item("DOGEUSDT", 1.0, 5.0)),
            ),
            WatchlistVolatilitySkewHelper.summarize(
                listOf(item("BTCUSDT", 100.0, 2.0), item("ETHUSDT", 100.0, -2.2), item("SOLUSDT", 100.0, 2.4)),
            ),
            WatchlistVolatilitySkewHelper.summarize(
                listOf(item("BTCUSDT", 100.0, 0.2), item("ETHUSDT", 100.0, -0.3), item("SOLUSDT", 100.0, 0.4)),
            ),
            WatchlistVolatilitySkewHelper.summarize(emptyList()),
        )
        for (eval in evals) {
            val labels = AppLang.entries.map { WatchlistVolatilitySkewHelper.pillText(eval, it) }
            assertTrue(labels.all { it.isNotBlank() })
            assertEquals(AppLang.entries.size, labels.toSet().size)
        }
    }
}
