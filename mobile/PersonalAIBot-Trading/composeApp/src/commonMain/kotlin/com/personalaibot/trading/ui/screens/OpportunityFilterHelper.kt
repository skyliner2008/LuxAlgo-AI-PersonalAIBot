package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.SignalOpportunityItem
import kotlin.math.abs

enum class OpportunityBiasFilter {
    ALL,
    LONG,
    SHORT,
}

enum class OpportunitySortMode {
    SCORE,
    CONFIDENCE,
    RR,
}

data class OpportunityBiasCounts(
    val all: Int,
    val longCount: Int,
    val shortCount: Int,
    val neutralCount: Int,
)

/**
 * Pure KMP bias filtering, high-confidence gating, and Score / Confidence / R:R sorting
 * for QuantAiScreen's WatchlistScannerCard opportunity feed.
 */
object OpportunityFilterHelper {
    const val HIGH_CONF_THRESHOLD = 70

    fun rewardRiskRatio(op: SignalOpportunityItem): Double {
        if (!op.slPct.isFinite() || !op.tpPct.isFinite() || op.slPct <= 0.0 || op.tpPct <= 0.0) {
            return 0.0
        }
        val rr = op.tpPct / op.slPct
        return if (rr.isFinite()) rr else 0.0
    }

    fun countByBias(items: List<SignalOpportunityItem>): OpportunityBiasCounts {
        var longCount = 0
        var shortCount = 0
        var neutralCount = 0
        for (op in items) {
            when (op.bias.lowercase()) {
                "long" -> longCount += 1
                "short" -> shortCount += 1
                else -> neutralCount += 1
            }
        }
        return OpportunityBiasCounts(
            all = items.size,
            longCount = longCount,
            shortCount = shortCount,
            neutralCount = neutralCount,
        )
    }

    fun filterAndSort(
        items: List<SignalOpportunityItem>,
        bias: OpportunityBiasFilter,
        sort: OpportunitySortMode,
        highConfidenceOnly: Boolean = false,
    ): List<SignalOpportunityItem> {
        val filtered = items.filter { op ->
            val biasOk = when (bias) {
                OpportunityBiasFilter.ALL -> true
                OpportunityBiasFilter.LONG -> op.bias.equals("long", ignoreCase = true)
                OpportunityBiasFilter.SHORT -> op.bias.equals("short", ignoreCase = true)
            }
            val confOk = !highConfidenceOnly || op.confidence >= HIGH_CONF_THRESHOLD
            biasOk && confOk
        }
        return when (sort) {
            OpportunitySortMode.SCORE -> filtered.sortedWith(
                compareByDescending<SignalOpportunityItem> { abs(it.score) }
                    .thenByDescending { it.confidence }
                    .thenBy { it.displaySymbol },
            )
            OpportunitySortMode.CONFIDENCE -> filtered.sortedWith(
                compareByDescending<SignalOpportunityItem> { it.confidence }
                    .thenByDescending { abs(it.score) }
                    .thenBy { it.displaySymbol },
            )
            OpportunitySortMode.RR -> filtered.sortedWith(
                compareByDescending<SignalOpportunityItem> { rewardRiskRatio(it) }
                    .thenByDescending { abs(it.score) }
                    .thenBy { it.displaySymbol },
            )
        }
    }
}
