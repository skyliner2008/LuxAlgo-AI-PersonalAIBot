package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.math.round

private const val DUST_QTY_EPS = 1e-8
private const val RISK_EPS = 1e-9

data class PortfolioPositionRiskSummary(
    val positionCount: Int,
    val totalNotionalUsd: Double,
    val totalUnrealizedPnlUsd: Double,
    val totalRiskToSlUsd: Double,
    val unprotectedCount: Int,
    val weightedRewardRiskRatio: Double?,
)

/**
 * Pure KMP portfolio exposure & risk-to-SL aggregator for open paper positions:
 *  - Filters dust (`|qty| <= 1e-8`) and non-finite prices/values.
 *  - Computes Risk-to-SL from entry to stopLoss (profit-locked stops contribute $0 risk).
 *  - Flags positions lacking a valid positive finite stopLoss.
 */
object PositionRiskSummaryHelper {

    fun summarize(positions: List<PositionItem>): PortfolioPositionRiskSummary {
        var count = 0
        var totalNotional = 0.0
        var totalUpl = 0.0
        var totalRisk = 0.0
        var totalReward = 0.0
        var unprotected = 0

        for (pos in positions) {
            val absQty = abs(pos.quantity)
            if (!pos.quantity.isFinite() || absQty <= DUST_QTY_EPS) continue
            count++

            val refPx = when {
                pos.currentPrice.isFinite() && pos.currentPrice > 0.0 -> pos.currentPrice
                pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0 -> pos.averageEntryPrice
                else -> 0.0
            }
            val notional = if (pos.marketValue.isFinite() && abs(pos.marketValue) > 0.0) {
                abs(pos.marketValue)
            } else {
                absQty * refPx
            }
            if (notional.isFinite()) totalNotional += notional
            if (pos.unrealizedPnl.isFinite()) totalUpl += pos.unrealizedPnl

            val sideNorm = pos.side.trim().lowercase()
            val isShort = sideNorm == "short" || sideNorm == "sell"
            val entry = pos.averageEntryPrice
            val sl = pos.stopLoss
            val tp = pos.takeProfit

            val hasValidEntry = entry.isFinite() && entry > 0.0
            val hasValidSl = sl != null && sl.isFinite() && sl > 0.0
            if (!hasValidSl || !hasValidEntry) {
                unprotected++
            } else {
                val riskPerUnit = if (isShort) maxOf(0.0, sl - entry) else maxOf(0.0, entry - sl)
                totalRisk += riskPerUnit * absQty
            }

            if (hasValidEntry && tp != null && tp.isFinite() && tp > 0.0) {
                val rewPerUnit = if (isShort) maxOf(0.0, entry - tp) else maxOf(0.0, tp - entry)
                totalReward += rewPerUnit * absQty
            }
        }

        val rr = if (totalRisk > RISK_EPS && totalReward > 0.0) totalReward / totalRisk else null
        return PortfolioPositionRiskSummary(
            positionCount = count,
            totalNotionalUsd = totalNotional,
            totalUnrealizedPnlUsd = totalUpl,
            totalRiskToSlUsd = totalRisk,
            unprotectedCount = unprotected,
            weightedRewardRiskRatio = rr,
        )
    }

    fun formatCompactUsd(value: Double, signed: Boolean = false): String {
        if (!value.isFinite()) return "—"
        val mag = abs(value)
        val sign = when {
            value < -RISK_EPS -> "-"
            signed && value > RISK_EPS -> "+"
            else -> ""
        }
        return if (mag >= 1_000.0) {
            val k = round((mag / 1_000.0) * 10.0) / 10.0
            "$sign$${k}K"
        } else {
            "$sign$${round(mag).toLong()}"
        }
    }

    fun headerLabel(summary: PortfolioPositionRiskSummary, lang: AppLang): String = when (lang) {
        AppLang.TH -> "ความเสี่ยงพอร์ตเปิด (${summary.positionCount})"
        AppLang.EN -> "Open Exposure (${summary.positionCount})"
        AppLang.ZH -> "持仓风险敞口 (${summary.positionCount})"
        AppLang.VI -> "Rủi ro đang mở (${summary.positionCount})"
        AppLang.ID -> "Eksposur Terbuka (${summary.positionCount})"
    }

    fun exposureChip(summary: PortfolioPositionRiskSummary, lang: AppLang): String {
        val lbl = when (lang) {
            AppLang.TH -> "มูลค่า"
            AppLang.EN -> "Exp"
            AppLang.ZH -> "敞口"
            AppLang.VI -> "GT"
            AppLang.ID -> "Exp"
        }
        return "$lbl ${formatCompactUsd(summary.totalNotionalUsd)}"
    }

    fun riskSlChip(summary: PortfolioPositionRiskSummary, lang: AppLang): String {
        val lbl = when (lang) {
            AppLang.TH -> "เสี่ยง SL"
            AppLang.EN -> "SL Risk"
            AppLang.ZH -> "止损风险"
            AppLang.VI -> "RR SL"
            AppLang.ID -> "Risiko SL"
        }
        val rrStr = summary.weightedRewardRiskRatio?.let {
            val rounded = round(it * 10.0) / 10.0
            " · R:R $rounded"
        } ?: ""
        return "$lbl ${formatCompactUsd(summary.totalRiskToSlUsd)}$rrStr"
    }

    fun unprotectedChip(count: Int, lang: AppLang): String = when (lang) {
        AppLang.TH -> "ไม่มี SL ($count)"
        AppLang.EN -> "No SL ($count)"
        AppLang.ZH -> "无止损 ($count)"
        AppLang.VI -> "Thiếu SL ($count)"
        AppLang.ID -> "Tanpa SL ($count)"
    }
}
