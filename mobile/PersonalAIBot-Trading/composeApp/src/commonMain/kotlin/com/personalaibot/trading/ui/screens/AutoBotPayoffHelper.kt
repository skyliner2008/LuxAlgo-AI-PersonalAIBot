package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

enum class PayoffEdgeTier {
    INSUFFICIENT,
    POSITIVE_EDGE,
    MARGINAL,
    NEGATIVE_EDGE,
}

data class AutoBotPayoffSummary(
    val totalTrades: Int,
    val winCount: Int,
    val lossCount: Int,
    val breakevenCount: Int,
    val winRatePct: Double?,
    val avgWinUsd: Double?,
    val avgLossUsd: Double?,
    val payoffRatio: Double?,
    val breakEvenWinRatePct: Double?,
    val edgeMarginPct: Double?,
    val expectancyUsd: Double?,
    val tier: PayoffEdgeTier,
)

/**
 * Pure KMP payoff-ratio & break-even win-rate guard for `QuantAutoBotView`.
 * Uses `1e-9` breakeven parity, computes `BE WR = 100 / (1 + payoffRatio)`,
 * and flags `POSITIVE_EDGE (>=+5% margin) / MARGINAL / NEGATIVE_EDGE (<-5%)`.
 * Reuses `OrderSpreadCostHelper.formatFixed`; zero new fields added to `Strings`.
 */
object AutoBotPayoffHelper {
    private const val WIN_EPS = 1e-9
    const val EDGE_MARGIN_BAND_PCT = 5.0

    fun analyze(trades: List<ClosedTradeRecord>): AutoBotPayoffSummary {
        var winCount = 0
        var lossCount = 0
        var breakevenCount = 0
        var winSum = 0.0
        var lossSum = 0.0
        var netSum = 0.0
        var validCount = 0

        for (tr in trades) {
            val pnl = tr.netPnlUsd
            if (!pnl.isFinite()) continue
            validCount += 1
            netSum += pnl
            when {
                pnl > WIN_EPS -> {
                    winCount += 1
                    winSum += pnl
                }
                pnl < -WIN_EPS -> {
                    lossCount += 1
                    lossSum += abs(pnl)
                }
                else -> breakevenCount += 1
            }
        }

        if (validCount == 0) {
            return AutoBotPayoffSummary(
                totalTrades = 0,
                winCount = 0,
                lossCount = 0,
                breakevenCount = 0,
                winRatePct = null,
                avgWinUsd = null,
                avgLossUsd = null,
                payoffRatio = null,
                breakEvenWinRatePct = null,
                edgeMarginPct = null,
                expectancyUsd = null,
                tier = PayoffEdgeTier.INSUFFICIENT,
            )
        }

        val winRatePct = (winCount.toDouble() / validCount.toDouble()) * 100.0
        val avgWin = if (winCount > 0) winSum / winCount.toDouble() else null
        val avgLoss = if (lossCount > 0) lossSum / lossCount.toDouble() else null
        val payoff = if (avgWin != null && avgLoss != null && avgLoss > WIN_EPS) {
            avgWin / avgLoss
        } else {
            null
        }
        val beWinRate = if (payoff != null) (1.0 / (1.0 + payoff)) * 100.0 else null
        val margin = if (beWinRate != null) winRatePct - beWinRate else null
        val expectancy = netSum / validCount.toDouble()

        val tier = when {
            validCount < 2 || payoff == null || margin == null -> PayoffEdgeTier.INSUFFICIENT
            margin >= EDGE_MARGIN_BAND_PCT -> PayoffEdgeTier.POSITIVE_EDGE
            margin < -EDGE_MARGIN_BAND_PCT -> PayoffEdgeTier.NEGATIVE_EDGE
            else -> PayoffEdgeTier.MARGINAL
        }

        return AutoBotPayoffSummary(
            totalTrades = validCount,
            winCount = winCount,
            lossCount = lossCount,
            breakevenCount = breakevenCount,
            winRatePct = winRatePct,
            avgWinUsd = avgWin,
            avgLossUsd = avgLoss,
            payoffRatio = payoff,
            breakEvenWinRatePct = beWinRate,
            edgeMarginPct = margin,
            expectancyUsd = expectancy,
            tier = tier,
        )
    }

    fun formatPayoff(ratio: Double?): String =
        if (ratio == null || !ratio.isFinite()) "—" else "${OrderSpreadCostHelper.formatFixed(ratio, 2)}R"

    fun formatSignedPct(pct: Double?): String {
        if (pct == null || !pct.isFinite()) return "—"
        val sign = if (pct > 0.0) "+" else if (pct < 0.0) "-" else ""
        return "$sign${OrderSpreadCostHelper.formatFixed(abs(pct), 1)}%"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "อัตราผลตอบแทน & จุดคุ้มทุน WR"
        AppLang.EN -> "Payoff & Break-Even WR"
        AppLang.ZH -> "盈亏比与保本胜率"
        AppLang.VI -> "Tỷ lệ Lãi/Lỗ & WR hòa"
        AppLang.ID -> "Payoff & WR Impas"
    }

    fun tierBadge(tier: PayoffEdgeTier, lang: AppLang): String = when (tier) {
        PayoffEdgeTier.POSITIVE_EDGE -> when (lang) {
            AppLang.TH -> "ได้เปรียบ"
            AppLang.EN -> "EDGE +"
            AppLang.ZH -> "正优势"
            AppLang.VI -> "LỢI THẾ"
            AppLang.ID -> "UNGGUL"
        }
        PayoffEdgeTier.MARGINAL -> when (lang) {
            AppLang.TH -> "ก้ำกึ่ง"
            AppLang.EN -> "MARGINAL"
            AppLang.ZH -> "边缘"
            AppLang.VI -> "SÁT HÒA"
            AppLang.ID -> "TIPIS"
        }
        PayoffEdgeTier.NEGATIVE_EDGE -> when (lang) {
            AppLang.TH -> "เสียเปรียบ"
            AppLang.EN -> "EDGE -"
            AppLang.ZH -> "负优势"
            AppLang.VI -> "BẤT LỢI"
            AppLang.ID -> "RUGI"
        }
        PayoffEdgeTier.INSUFFICIENT -> when (lang) {
            AppLang.TH -> "รอข้อมูล"
            AppLang.EN -> "NEED DATA"
            AppLang.ZH -> "样本不足"
            AppLang.VI -> "THIẾU MẪU"
            AppLang.ID -> "DATA KURANG"
        }
    }

    fun payoffLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "Payoff"
        AppLang.EN -> "Payoff"
        AppLang.ZH -> "盈亏比"
        AppLang.VI -> "Payoff"
        AppLang.ID -> "Payoff"
    }

    fun breakEvenLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "WR คุ้มทุน"
        AppLang.EN -> "BE WR"
        AppLang.ZH -> "保本胜率"
        AppLang.VI -> "WR hòa"
        AppLang.ID -> "WR Impas"
    }

    fun marginLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ส่วนต่าง WR"
        AppLang.EN -> "WR Edge"
        AppLang.ZH -> "胜率差"
        AppLang.VI -> "Chênh WR"
        AppLang.ID -> "Selisih WR"
    }
}
