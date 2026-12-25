package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorEngine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ActiveIndicatorChipHelperTest {

    @Test
    fun resolvesBuiltInAndCustomChipsOrderedOverlaysFirstAndDropsStaleIds() {
        val custom = listOf(
            CustomPineScript(
                id = "custom-pine-1",
                name = "My Super Alpha Script",
                fileName = "alpha.pine",
                source = "//@version=6\nindicator('Alpha', overlay=true)",
                overlay = true,
            ),
            CustomPineScript(
                id = "custom-sub-1",
                name = "Custom Osc",
                fileName = "osc.pine",
                source = "//@version=6\nindicator('Osc', overlay=false)",
                overlay = false,
            ),
        )
        val activeIds = setOf("rsi-14", "ema-20-50", "smc-mtf-ob-v156", "custom-pine-1", "custom-sub-1", "deleted-ghost-id")
        val chips = ActiveIndicatorChipHelper.resolveChips(activeIds, IndicatorEngine.catalog, custom)

        assertEquals(5, chips.size)
        assertTrue(chips.none { it.id == "deleted-ghost-id" })
        // Overlays appear before sub-panes
        assertEquals(listOf("custom-pine-1", "ema-20-50", "smc-mtf-ob-v156"), chips.filter { !it.isSubPane }.map { it.id })
        assertEquals(listOf("custom-sub-1", "rsi-14"), chips.filter { it.isSubPane }.map { it.id })
        assertEquals("My Super Alpha", chips.first { it.id == "custom-pine-1" }.label)
        assertEquals("RSI(14)", chips.first { it.id == "rsi-14" }.label)
    }

    @Test
    fun returnsEmptyListWhenNoValidActiveIndicators() {
        val chips = ActiveIndicatorChipHelper.resolveChips(setOf("missing-id"), IndicatorEngine.catalog, emptyList())
        assertTrue(chips.isEmpty())
    }
}
