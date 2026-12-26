package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class WatchlistCostRatioHelperTest {

    private fun item(
        symbol: String,
        bid: Double?,
        ask: Double?,
        changePct: Double,
    ) = WatchlistItem(
        symbol = symbol,
        displayTitle = symbol,
        subtitle = symbol,
        exchange = "BINANCE",
        feedMode = "crypto",
        assetClass = "crypto",
        price = 100.0,
        changePct = changePct,
        decimals = 2,
        bid = bid,
        ask = ask,
    )

    @Test
    fun classifiesEfficientModerateAndHighFrictionSymbols() {
        // spread = 0.02 / 100 = 2bp = 0.02%; move = 2.0% -> ratio = 1% (EFFICIENT)
        val eff = WatchlistCostRatioHelper.evaluate(item("BTCUSDT", 99.99, 100.01, 2.0))
        assertNotNull(eff)
        assertEquals(WatchlistCostRatioTier.EFFICIENT, eff.tier)
        assertEquals(1.0, eff.costRatioPct, 1e-3)

        // spread = 0.10 / 100 = 10bp = 0.10%; move = 1.0% -> ratio = 10% (MODERATE)
        val mod = WatchlistCostRatioHelper.evaluate(item("ETHUSDT", 99.95, 100.05, -1.0))
        assertNotNull(mod)
        assertEquals(WatchlistCostRatioTier.MODERATE, mod.tier)
        assertEquals(10.0, mod.costRatioPct, 1e-3)

        // spread = 0.20 / 100 = 20bp = 0.20%; move = 0.50% -> ratio = 40% (HIGH_FRICTION)
        val fric = WatchlistCostRatioHelper.evaluate(item("ALTUSDT", 99.90, 100.10, 0.50))
        assertNotNull(fric)
        assertEquals(WatchlistCostRatioTier.HIGH_FRICTION, fric.tier)
        assertEquals(40.0, fric.costRatioPct, 1e-3)

        assertEquals(
            1,
            WatchlistCostRatioHelper.countHighFriction(
                listOf(
                    item("BTCUSDT", 99.99, 100.01, 2.0),
                    item("ALTUSDT", 99.90, 100.10, 0.50),
                ),
            ),
        )
    }

    @Test
    fun skipsFlatLowMoveAndMissingQuotes() {
        assertNull(WatchlistCostRatioHelper.evaluate(item("FLAT", 99.95, 100.05, 0.02)))
        assertNull(WatchlistCostRatioHelper.evaluate(item("NOBID", null, 100.05, 1.5)))
        assertNull(WatchlistCostRatioHelper.evaluate(item("ZERO", 100.0, 100.0, 1.5)))
    }

    @Test
    fun emitsDistinctFiveLanguageLabels() {
        val eval = WatchlistCostRatioEval(20.0, 0.20, 0.50, 40.0, WatchlistCostRatioTier.HIGH_FRICTION)
        val badges = AppLang.entries.map { WatchlistCostRatioHelper.badgeText(eval, it) }.toSet()
        val counts = AppLang.entries.map { WatchlistCostRatioHelper.highFrictionCountLabel(2, it) }.toSet()
        assertEquals(5, badges.size)
        assertEquals(5, counts.size)
    }
}
