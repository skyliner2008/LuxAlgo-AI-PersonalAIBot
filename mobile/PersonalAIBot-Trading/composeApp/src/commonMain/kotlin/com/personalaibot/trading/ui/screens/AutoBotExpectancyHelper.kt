package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.roundToInt

enum class FeeExpectancyState {
    EMPTY,
    HEALTHY,
    HEAVY_DRAG,
    FEE_KILLED,
    NEGATIVE_GROSS,
}

data class AutoBotExpectancySummary(
    val state: FeeExpectancyState,
    val validTrades: Int,
    val grossExpectancyUsd: Double?,
    val netExpectancyUsd: Double?,
    val avgFeePerTradeUsd: Double,
    val totalFeesUsd: Double,
    val feeErosionPct: Double?,
    val flippedByFees: Boolean,
    val breakEvenWinRatePct: Double?,
    val edgeMarginPct: Double?,
)

/**
 * Pure KMP fee-adjusted gross-to-net expectancy bridge for `AutoBotPayoffCard`.
 * Reuses [AutoBotPayoffHelper.analyze] for payoff / break-even / net expectancy
 * (zero duplicated math) and explicitly detects `FEE_KILLED` trades where
 * positive gross expectancy flips `<= 0` after commissions.
 * Zero new fields added to `Strings`.
 */
object AutoBotExpectancyHelper {
    private const val EPS = 1e-9
    const val HEAVY_EROSION_MIN_PCT = 35.0

    fun evaluate(trades: List<ClosedTradeRecord>): AutoBotExpectancySummary {
        val payoff = AutoBotPayoffHelper.analyze(trades)
        if (payoff.totalTrades == 0 || payoff.expectancyUsd == null) {
            return AutoBotExpectancySummary(
                state = FeeExpectancyState.EMPTY,
                validTrades = 0,
                grossExpectancyUsd = null,
                netExpectancyUsd = null,
                avgFeePerTradeUsd = 0.0,
                totalFeesUsd = 0.0,
                feeErosionPct = null,
                flippedByFees = false,
                breakEvenWinRatePct = null,
                edgeMarginPct = null,
            )
        }

        var feeSum = 0.0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            if (tr.feesUsd.isFinite() && tr.feesUsd > 0.0) {
                feeSum += tr.feesUsd
            }
        }

        val netExp = payoff.expectancyUsd
        val avgFee = feeSum / payoff.totalTrades.toDouble()
        val grossExp = netExp + avgFee
        val erosionPct = if (grossExp > EPS) (avgFee / grossExp) * 100.0 else null
        val flipped = grossExp > EPS && netExp <= EPS

        val state = when {
            flipped -> FeeExpectancyState.FEE_KILLED
            grossExp <= EPS -> FeeExpectancyState.NEGATIVE_GROSS
            erosionPct != null && erosionPct >= HEAVY_EROSION_MIN_PCT -> FeeExpectancyState.HEAVY_DRAG
            else -> FeeExpectancyState.HEALTHY
        }

        return AutoBotExpectancySummary(
            state = state,
            validTrades = payoff.totalTrades,
            grossExpectancyUsd = grossExp,
            netExpectancyUsd = netExp,
            avgFeePerTradeUsd = avgFee,
            totalFeesUsd = feeSum,
            feeErosionPct = erosionPct,
            flippedByFees = flipped,
            breakEvenWinRatePct = payoff.breakEvenWinRatePct,
            edgeMarginPct = payoff.edgeMarginPct,
        )
    }

    fun bridgeText(summary: AutoBotExpectancySummary, lang: AppLang): String {
        val gross = summary.grossExpectancyUsd?.let { AutoBotSessionHelper.formatSignedUsd(it) } ?: "—"
        val net = summary.netExpectancyUsd?.let { AutoBotSessionHelper.formatSignedUsd(it) } ?: "—"
        val fee = "-$${OrderSpreadCostHelper.formatFixed(summary.avgFeePerTradeUsd, 2)}"
        val drag = summary.feeErosionPct?.let { " (${it.roundToInt()}%)" } ?: ""
        return when (lang) {
            AppLang.TH -> "ก่อนฟี $gross · ฟี $fee$drag → สุทธิ $net"
            AppLang.EN -> "Gross $gross · Fee $fee$drag → Net $net"
            AppLang.ZH -> "毛额 $gross · 费用 $fee$drag → 净额 $net"
            AppLang.VI -> "Gộp $gross · Phí $fee$drag → Ròng $net"
            AppLang.ID -> "Kotor $gross · Biaya $fee$drag → Bersih $net"
        }
    }

    fun stateBadge(state: FeeExpectancyState, lang: AppLang): String = when (state) {
        FeeExpectancyState.HEALTHY -> when (lang) {
            AppLang.TH -> "รอดฟี"
            AppLang.EN -> "CLEAR"
            AppLang.ZH -> "健康"
            AppLang.VI -> "ỔN ĐỊNH"
            AppLang.ID -> "AMAN"
        }
        FeeExpectancyState.HEAVY_DRAG -> when (lang) {
            AppLang.TH -> "ฟีกินกำไร"
            AppLang.EN -> "DRAG"
            AppLang.ZH -> "高损耗"
            AppLang.VI -> "HAO HỤT"
            AppLang.ID -> "GERUS"
        }
        FeeExpectancyState.FEE_KILLED -> when (lang) {
            AppLang.TH -> "ฟีพลิกขาดทุน"
            AppLang.EN -> "FEE KILL"
            AppLang.ZH -> "费率反亏"
            AppLang.VI -> "LỖ VÌ PHÍ"
            AppLang.ID -> "MATI FEE"
        }
        FeeExpectancyState.NEGATIVE_GROSS -> when (lang) {
            AppLang.TH -> "ก่อนฟีติดลบ"
            AppLang.EN -> "NEG EDGE"
            AppLang.ZH -> "毛额为负"
            AppLang.VI -> "GỘP ÂM"
            AppLang.ID -> "RUGI BRUTO"
        }
        FeeExpectancyState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }
}
