package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorEngine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ChartOverlaySummaryHelperTest {

    @Test
    fun countsOverlaysSubPanesAndCustomPineWhileDroppingStaleIds() {
        val custom = listOf(
            CustomPineScript(
                id = "custom-ovl",
                name = "Super Long Custom Overlay Name",
                fileName = "ovl.pine",
                source = "//@version=6\nindicator('Ovl', overlay=true)",
                overlay = true,
            ),
            CustomPineScript(
                id = "custom-sub",
                name = "   ",
                fileName = "sub.pine",
                source = "//@version=6\nindicator('Sub', overlay=false)",
                overlay = false,
            ),
        )
        val activeIds = setOf("ema-20-50", "rsi-14", "custom-ovl", "custom-sub", "ghost-deleted-id")
        val summary = ChartOverlaySummaryHelper.summarize(activeIds, IndicatorEngine.catalog, custom)

        assertEquals(2, summary.overlayCount)
        assertEquals(2, summary.subPaneCount)
        assertEquals(2, summary.customPineCount)
        assertEquals(4, summary.totalCount)
        assertTrue(summary.hasActive)
        assertTrue(summary.overlayLabels.contains("Super Long Cus"))
        assertTrue(summary.subPaneLabels.contains("Pine"))
    }

    @Test
    fun returnsZeroSummaryWhenEmptyOrOnlyStaleIds() {
        val empty = ChartOverlaySummaryHelper.summarize(emptySet(), IndicatorEngine.catalog, emptyList())
        assertFalse(empty.hasActive)
        assertEquals(0, empty.totalCount)

        val staleOnly = ChartOverlaySummaryHelper.summarize(setOf("missing-1", "missing-2"), IndicatorEngine.catalog, emptyList())
        assertFalse(staleOnly.hasActive)
        assertEquals(0, staleOnly.overlayCount)
        assertEquals(0, staleOnly.subPaneCount)
        assertEquals(0, staleOnly.customPineCount)
    }

    @Test
    fun formatsCompactPillAndTooltipAcrossAllFiveLanguages() {
        val summary = ChartOverlaySummary(
            overlayCount = 2,
            subPaneCount = 1,
            customPineCount = 1,
            overlayLabels = listOf("EMA20/50", "SMC"),
            subPaneLabels = listOf("RSI(14)"),
        )
        assertEquals("OVL 2 · SUB 1 · PINE 1", ChartOverlaySummaryHelper.formatCompactPill(summary, AppLang.EN))
        assertEquals("ทับ 2 · ย่อย 1 · PINE 1", ChartOverlaySummaryHelper.formatCompactPill(summary, AppLang.TH))
        assertEquals("叠加 2 · 副图 1 · PINE 1", ChartOverlaySummaryHelper.formatCompactPill(summary, AppLang.ZH))
        assertEquals("PHỦ 2 · PHỤ 1 · PINE 1", ChartOverlaySummaryHelper.formatCompactPill(summary, AppLang.VI))
        assertEquals("OVL 2 · SUB 1 · PINE 1", ChartOverlaySummaryHelper.formatCompactPill(summary, AppLang.ID))

        for (lang in AppLang.entries) {
            val tip = ChartOverlaySummaryHelper.formatTooltipLabel(summary, lang)
            assertTrue(tip.contains("EMA20/50"))
            assertTrue(tip.contains("RSI(14)"))
        }
    }
}
