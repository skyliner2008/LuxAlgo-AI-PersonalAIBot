package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorPlacement

data class ChartOverlaySummary(
    val overlayCount: Int,
    val subPaneCount: Int,
    val customPineCount: Int,
    val overlayLabels: List<String>,
    val subPaneLabels: List<String>,
) {
    val totalCount: Int get() = overlayCount + subPaneCount
    val hasActive: Boolean get() = totalCount > 0
}

/**
 * Pure KMP summarizer for active chart overlays, sub-panes, and custom Pine scripts.
 * Drops stale/deleted indicator IDs so badge counts always match rendered studies.
 */
object ChartOverlaySummaryHelper {

    fun summarize(
        activeIds: Set<String>,
        catalog: List<IndicatorDefinition>,
        customScripts: List<CustomPineScript>,
    ): ChartOverlaySummary {
        if (activeIds.isEmpty()) {
            return ChartOverlaySummary(
                overlayCount = 0,
                subPaneCount = 0,
                customPineCount = 0,
                overlayLabels = emptyList(),
                subPaneLabels = emptyList(),
            )
        }
        val catalogById = catalog.associateBy { it.id }
        val customById = customScripts.associateBy { it.id }
        val overlayLabels = mutableListOf<String>()
        val subPaneLabels = mutableListOf<String>()
        var customPineCount = 0

        for (id in activeIds.sorted()) {
            val builtIn = catalogById[id]
            if (builtIn != null) {
                if (builtIn.placement == IndicatorPlacement.SUBPANE) {
                    subPaneLabels += builtIn.shortName
                } else {
                    overlayLabels += builtIn.shortName
                }
                continue
            }
            val custom = customById[id]
            if (custom != null) {
                customPineCount++
                val label = custom.name.trim().take(14).ifEmpty { "Pine" }
                if (custom.overlay) {
                    overlayLabels += label
                } else {
                    subPaneLabels += label
                }
            }
        }
        return ChartOverlaySummary(
            overlayCount = overlayLabels.size,
            subPaneCount = subPaneLabels.size,
            customPineCount = customPineCount,
            overlayLabels = overlayLabels,
            subPaneLabels = subPaneLabels,
        )
    }

    /**
     * Compact 5-language summary pill label (e.g. "OVL 2 · SUB 1 · PINE 1").
     */
    fun formatCompactPill(summary: ChartOverlaySummary, lang: AppLang): String {
        val ovl = when (lang) {
            AppLang.TH -> "ทับ"
            AppLang.EN -> "OVL"
            AppLang.ZH -> "叠加"
            AppLang.VI -> "PHỦ"
            AppLang.ID -> "OVL"
        }
        val sub = when (lang) {
            AppLang.TH -> "ย่อย"
            AppLang.EN -> "SUB"
            AppLang.ZH -> "副图"
            AppLang.VI -> "PHỤ"
            AppLang.ID -> "SUB"
        }
        return "$ovl ${summary.overlayCount} · $sub ${summary.subPaneCount} · PINE ${summary.customPineCount}"
    }

    fun formatTooltipLabel(summary: ChartOverlaySummary, lang: AppLang): String {
        val ovlName = when (lang) {
            AppLang.TH -> "ทับกราฟ"
            AppLang.EN -> "Overlays"
            AppLang.ZH -> "主图叠加"
            AppLang.VI -> "Phủ nến"
            AppLang.ID -> "Overlay"
        }
        val subName = when (lang) {
            AppLang.TH -> "กราฟย่อย"
            AppLang.EN -> "Sub-panes"
            AppLang.ZH -> "副图"
            AppLang.VI -> "Biểu đồ phụ"
            AppLang.ID -> "Sub-pane"
        }
        val ovlText = if (summary.overlayLabels.isEmpty()) "—" else summary.overlayLabels.joinToString(", ")
        val subText = if (summary.subPaneLabels.isEmpty()) "—" else summary.subPaneLabels.joinToString(", ")
        return "$ovlName: $ovlText | $subName: $subText"
    }
}
