package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs

enum class ConcentrationBasis {
    OPEN_BOOK,
    CLOSED_HISTORY,
    NONE,
}

enum class ConcentrationTier {
    EMPTY,
    BALANCED,
    CONCENTRATED,
    SINGLE_BET,
}

data class AutoBotConcentrationSummary(
    val basis: ConcentrationBasis,
    val tier: ConcentrationTier,
    val topSymbol: String?,
    val topSharePct: Double,
    val uniqueSymbols: Int,
    val openSymbolCount: Int,
    val openTopSymbol: String?,
    val openTopSharePct: Double,
    val openTotalNotionalUsd: Double,
    val closedTradeCount: Int,
    val closedUniqueSymbols: Int,
    val closedTopSymbol: String?,
    val closedTopSharePct: Double,
)

/**
 * Pure KMP symbol concentration & over-exposure guard for `QuantAutoBotView`.
 * Evaluates notional share across open positions first, falling back to closed
 * trade-count share when flat (with single-closed-trade noise gating).
 * Reuses `AlertHealthHelper.normalizeBareSymbol` and `OrderSpreadCostHelper.formatFixed`;
 * zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AutoBotConcentrationHelper {
    const val CONCENTRATED_PCT = 50.0
    const val SINGLE_BET_PCT = 80.0

    private fun resolveNotional(pos: PositionItem): Double {
        if (pos.marketValue.isFinite() && abs(pos.marketValue) > 0.0) {
            return abs(pos.marketValue)
        }
        val px = when {
            pos.currentPrice.isFinite() && pos.currentPrice > 0.0 -> pos.currentPrice
            pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0 -> pos.averageEntryPrice
            else -> 0.0
        }
        val qty = if (pos.quantity.isFinite()) abs(pos.quantity) else 0.0
        return qty * px
    }

    fun analyze(
        positions: List<PositionItem>,
        closedTrades: List<ClosedTradeRecord>,
    ): AutoBotConcentrationSummary {
        // 1. Open positions weighted by notional exposure
        val openBySym = LinkedHashMap<String, Double>()
        var openTotal = 0.0
        for (pos in positions) {
            val notional = resolveNotional(pos)
            if (notional <= 0.0) continue
            val sym = AlertHealthHelper.normalizeBareSymbol(pos.symbol)
            if (sym.isEmpty()) continue
            openBySym[sym] = (openBySym[sym] ?: 0.0) + notional
            openTotal += notional
        }
        val openLeader = openBySym.entries.maxWithOrNull(
            compareBy<Map.Entry<String, Double>> { it.value }.thenByDescending { it.key },
        )
        val openTopSym = openLeader?.key
        val openTopPct = if (openLeader != null && openTotal > 0.0) {
            (openLeader.value / openTotal) * 100.0
        } else {
            0.0
        }

        // 2. Closed trade history weighted by count per symbol
        val closedBySym = LinkedHashMap<String, Int>()
        var closedTotal = 0
        for (tr in closedTrades) {
            val sym = AlertHealthHelper.normalizeBareSymbol(tr.symbol)
            if (sym.isEmpty()) continue
            closedBySym[sym] = (closedBySym[sym] ?: 0) + 1
            closedTotal += 1
        }
        val closedLeader = closedBySym.entries.maxWithOrNull(
            compareBy<Map.Entry<String, Int>> { it.value }.thenByDescending { it.key },
        )
        val closedTopSym = closedLeader?.key
        val closedTopPct = if (closedLeader != null && closedTotal > 0) {
            (closedLeader.value.toDouble() / closedTotal.toDouble()) * 100.0
        } else {
            0.0
        }

        val basis: ConcentrationBasis
        val topSymbol: String?
        val topSharePct: Double
        val uniqueSymbols: Int
        val tier: ConcentrationTier

        when {
            openTotal > 0.0 -> {
                basis = ConcentrationBasis.OPEN_BOOK
                topSymbol = openTopSym
                topSharePct = openTopPct
                uniqueSymbols = openBySym.size
                tier = when {
                    openTopPct >= SINGLE_BET_PCT -> ConcentrationTier.SINGLE_BET
                    openTopPct >= CONCENTRATED_PCT -> ConcentrationTier.CONCENTRATED
                    else -> ConcentrationTier.BALANCED
                }
            }
            closedTotal > 0 -> {
                basis = ConcentrationBasis.CLOSED_HISTORY
                topSymbol = closedTopSym
                topSharePct = closedTopPct
                uniqueSymbols = closedBySym.size
                // Suppress single-trade noise on historical count fallback
                tier = when {
                    closedTotal < 2 -> ConcentrationTier.BALANCED
                    closedTopPct >= SINGLE_BET_PCT -> ConcentrationTier.SINGLE_BET
                    closedTopPct >= CONCENTRATED_PCT -> ConcentrationTier.CONCENTRATED
                    else -> ConcentrationTier.BALANCED
                }
            }
            else -> {
                basis = ConcentrationBasis.NONE
                topSymbol = null
                topSharePct = 0.0
                uniqueSymbols = 0
                tier = ConcentrationTier.EMPTY
            }
        }

        return AutoBotConcentrationSummary(
            basis = basis,
            tier = tier,
            topSymbol = topSymbol,
            topSharePct = topSharePct,
            uniqueSymbols = uniqueSymbols,
            openSymbolCount = openBySym.size,
            openTopSymbol = openTopSym,
            openTopSharePct = openTopPct,
            openTotalNotionalUsd = openTotal,
            closedTradeCount = closedTotal,
            closedUniqueSymbols = closedBySym.size,
            closedTopSymbol = closedTopSym,
            closedTopSharePct = closedTopPct,
        )
    }

    fun formatPct(pct: Double): String {
        if (!pct.isFinite() || pct <= 0.0) return "—"
        return "${OrderSpreadCostHelper.formatFixed(pct, 0)}%"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "การกระจุกตัวรายเหรียญ"
        AppLang.EN -> "Symbol Concentration"
        AppLang.ZH -> "品种集中度保护"
        AppLang.VI -> "Tập trung theo mã"
        AppLang.ID -> "Konsentrasi Simbol"
    }

    fun tierBadge(tier: ConcentrationTier, lang: AppLang): String = when (tier) {
        ConcentrationTier.SINGLE_BET -> when (lang) {
            AppLang.TH -> "เทหมดหน้าตัก"
            AppLang.EN -> "SINGLE BET"
            AppLang.ZH -> "重仓单一"
            AppLang.VI -> "DỒN 1 MÃ"
            AppLang.ID -> "SATU ASET"
        }
        ConcentrationTier.CONCENTRATED -> when (lang) {
            AppLang.TH -> "กระจุกตัว"
            AppLang.EN -> "CONCENTRATED"
            AppLang.ZH -> "偏集中"
            AppLang.VI -> "TẬP TRUNG"
            AppLang.ID -> "TERPUSAT"
        }
        ConcentrationTier.BALANCED -> when (lang) {
            AppLang.TH -> "กระจายดี"
            AppLang.EN -> "BALANCED"
            AppLang.ZH -> "分散均衡"
            AppLang.VI -> "CÂN BẰNG"
            AppLang.ID -> "SEIMBANG"
        }
        ConcentrationTier.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空仓"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun basisLabel(basis: ConcentrationBasis, lang: AppLang): String = when (basis) {
        ConcentrationBasis.OPEN_BOOK -> when (lang) {
            AppLang.TH -> "พอร์ตเปิด"
            AppLang.EN -> "Open"
            AppLang.ZH -> "持仓"
            AppLang.VI -> "Đang mở"
            AppLang.ID -> "Terbuka"
        }
        ConcentrationBasis.CLOSED_HISTORY -> when (lang) {
            AppLang.TH -> "ประวัติปิด"
            AppLang.EN -> "History"
            AppLang.ZH -> "历史"
            AppLang.VI -> "Lịch sử"
            AppLang.ID -> "Riwayat"
        }
        ConcentrationBasis.NONE -> "—"
    }

    fun topLeaderLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สัดส่วนสูงสุด"
        AppLang.EN -> "Top Share"
        AppLang.ZH -> "最高占比"
        AppLang.VI -> "Tỷ trọng cao"
        AppLang.ID -> "Porsi Atas"
    }

    fun symbolsLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "จำนวนเหรียญ"
        AppLang.EN -> "Symbols"
        AppLang.ZH -> "品种数"
        AppLang.VI -> "Số mã"
        AppLang.ID -> "Simbol"
    }
}
