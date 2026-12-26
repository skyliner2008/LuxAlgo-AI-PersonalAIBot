package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PriceAlertItem

enum class AlertDensityState {
    EMPTY,
    CLEAN,
    COMPACT,
    REDUNDANT,
}

data class AlertTargetDensitySummary(
    val state: AlertDensityState,
    val totalActive: Int,
    val comparedPairs: Int,
    val redundantPairs: Int,
    val compactPairs: Int,
    val minGapPct: Double?,
    val tightestSymbol: String?,
    val tightestCondition: String?,
)

/**
 * Pure KMP near-duplicate alert-target density auditor for `AlertsScreen`.
 * Groups active alerts by normalized bare symbol (reusing
 * [AlertGroupHelper.normalizeBare]) and direction, flagging adjacent pairs
 * clustered within `0.25%` (`REDUNDANT`) or `0.75%` (`COMPACT`).
 * Zero new fields added to `Strings`.
 */
object AlertTargetDensityHelper {
    const val REDUNDANT_GAP_PCT = 0.25
    const val COMPACT_GAP_PCT = 0.75
    private const val EPS = 1e-9

    fun summarize(alerts: List<PriceAlertItem>): AlertTargetDensitySummary {
        val active = alerts.filter {
            it.active && !it.triggered && it.targetPrice.isFinite() && it.targetPrice > 0.0
        }
        if (active.isEmpty()) {
            return AlertTargetDensitySummary(
                state = AlertDensityState.EMPTY,
                totalActive = 0,
                comparedPairs = 0,
                redundantPairs = 0,
                compactPairs = 0,
                minGapPct = null,
                tightestSymbol = null,
                tightestCondition = null,
            )
        }

        val grouped = LinkedHashMap<Pair<String, String>, MutableList<Double>>()
        for (a in active) {
            val bare = AlertGroupHelper.normalizeBare(a.symbol).ifBlank { continue }
            val cond = a.condition.trim().uppercase().ifBlank { "OTHER" }
            grouped.getOrPut(bare to cond) { mutableListOf() }.add(a.targetPrice)
        }

        var compared = 0
        var redundant = 0
        var compact = 0
        var minGap: Double? = null
        var tightSym: String? = null
        var tightCond: String? = null

        for ((key, prices) in grouped) {
            if (prices.size < 2) continue
            prices.sort()
            for (i in 0 until prices.lastIndex) {
                val lo = prices[i]
                val hi = prices[i + 1]
                if (lo <= 0.0) continue
                val gapPct = ((hi - lo) / lo) * 100.0
                compared++
                when {
                    gapPct <= REDUNDANT_GAP_PCT + EPS -> redundant++
                    gapPct <= COMPACT_GAP_PCT + EPS -> compact++
                }
                if (minGap == null || gapPct < minGap) {
                    minGap = gapPct
                    tightSym = key.first
                    tightCond = key.second
                }
            }
        }

        val state = when {
            redundant > 0 -> AlertDensityState.REDUNDANT
            compact > 0 -> AlertDensityState.COMPACT
            else -> AlertDensityState.CLEAN
        }

        return AlertTargetDensitySummary(
            state = state,
            totalActive = active.size,
            comparedPairs = compared,
            redundantPairs = redundant,
            compactPairs = compact,
            minGapPct = minGap,
            tightestSymbol = tightSym,
            tightestCondition = tightCond,
        )
    }

    fun compactText(summary: AlertTargetDensitySummary, lang: AppLang): String {
        val gap = summary.minGapPct
        if (gap == null) {
            val n = summary.totalActive
            return when (lang) {
                AppLang.TH -> "ระยะเป้า: กระจาย ${n} รายการ"
                AppLang.EN -> "Spacing: ${n} distinct"
                AppLang.ZH -> "间距: ${n}个独立目标"
                AppLang.VI -> "Cự ly: ${n} mức riêng"
                AppLang.ID -> "Jarak: ${n} unik"
            }
        }
        val sym = summary.tightestSymbol?.take(10) ?: "—"
        val gapStr = "${OrderSpreadCostHelper.formatFixed(gap, 2)}%"
        val pairTag = if (summary.redundantPairs > 0) " · ${summary.redundantPairs}!" else ""
        return when (lang) {
            AppLang.TH -> "ใกล้สุด $sym $gapStr$pairTag"
            AppLang.EN -> "Min $sym $gapStr$pairTag"
            AppLang.ZH -> "最近 $sym $gapStr$pairTag"
            AppLang.VI -> "Gần nhất $sym $gapStr$pairTag"
            AppLang.ID -> "Terdekat $sym $gapStr$pairTag"
        }
    }

    fun badgeLabel(state: AlertDensityState, lang: AppLang): String = when (state) {
        AlertDensityState.REDUNDANT -> when (lang) {
            AppLang.TH -> "ซ้ำใกล้"
            AppLang.EN -> "DUPES"
            AppLang.ZH -> "过密"
            AppLang.VI -> "TRÙNG GẦN"
            AppLang.ID -> "RAPAT"
        }
        AlertDensityState.COMPACT -> when (lang) {
            AppLang.TH -> "ชิดกัน"
            AppLang.EN -> "TIGHT"
            AppLang.ZH -> "较近"
            AppLang.VI -> "SÁT"
            AppLang.ID -> "DEKAT"
        }
        AlertDensityState.CLEAN -> when (lang) {
            AppLang.TH -> "เว้นระยะดี"
            AppLang.EN -> "SPACED"
            AppLang.ZH -> "合理"
            AppLang.VI -> "THOÁNG"
            AppLang.ID -> "RENGANG"
        }
        AlertDensityState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }
}
