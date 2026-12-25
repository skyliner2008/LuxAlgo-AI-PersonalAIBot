package com.personalaibot.trading.ui.components

import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorPlacement
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class IndicatorFavoritesHelperTest {

    private fun ind(id: String, placement: IndicatorPlacement = IndicatorPlacement.OVERLAY) =
        IndicatorDefinition(
            id = id,
            name = id.uppercase(),
            shortName = id.uppercase(),
            category = IndicatorCategory.TREND,
            placement = placement,
            descriptionTh = "th",
            descriptionEn = "en",
            descriptionZh = "zh",
            descriptionVi = "vi",
            descriptionId = "id",
            accentHex = 0xFF00E5FF,
        )

    @Test
    fun codecRoundTripAndEmptySafety() {
        assertTrue(IndicatorFavoritesHelper.decodeFavoriteIds(null).isEmpty())
        assertTrue(IndicatorFavoritesHelper.decodeFavoriteIds(" ,  , ").isEmpty())
        val decoded = IndicatorFavoritesHelper.decodeFavoriteIds("ema20, , rsi14, ema20, smc_v15")
        assertEquals(setOf("ema20", "rsi14", "smc_v15"), decoded)
        assertEquals("ema20,rsi14,smc_v15", IndicatorFavoritesHelper.encodeFavoriteIds(decoded))
    }

    @Test
    fun toggleAddsRemovesAndIgnoresBlank() {
        val initial = setOf("ema20")
        assertEquals(initial, IndicatorFavoritesHelper.toggleFavorite(initial, "   "))
        val added = IndicatorFavoritesHelper.toggleFavorite(initial, "rsi14")
        assertTrue("rsi14" in added)
        val removed = IndicatorFavoritesHelper.toggleFavorite(added, "ema20")
        assertFalse("ema20" in removed)
        assertEquals(setOf("rsi14"), removed)
    }

    @Test
    fun sortPinnedFirstIsStableAndCountsMatches() {
        val items = listOf(ind("a"), ind("b"), ind("c"), ind("d"))
        val favs = setOf("c", "a", "deleted_custom")
        val sorted = IndicatorFavoritesHelper.sortPinnedFirst(items, favs)
        assertEquals(listOf("a", "c", "b", "d"), sorted.map { it.id })
        assertEquals(2, IndicatorFavoritesHelper.countFavorites(items, favs))
    }
}
