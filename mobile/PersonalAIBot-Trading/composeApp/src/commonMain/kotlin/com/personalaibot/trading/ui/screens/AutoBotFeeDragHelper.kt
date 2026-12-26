package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

enum class FeeDragTier {
    EMPTY,
    LOW,
    MODERATE,
    HEAVY,
}

data class AutoBotFeeDragSummary(
    val totalTrades: Int,
    val grossProfitUsd: Double,
    val grossNetUsd: Double,
    val netPnlUsd: Double,
    val totalFeesUsd: Double,
    val avgFeeUsd: Double,
    val feeDragPct: Double?,
    val feeFlippedSign: Boolean,
    val tier: FeeDragTier,
)

/**
 * Pure KMP fee & commission drag analyzer for `QuantAutoBotView`.
 * Reconstructs pre-fee gross profit (`netPnlUsd + feesUsd`), computes fee share of gross wins,
 * flags strategies flipped negative by fees, and tiers drag as `LOW <=10% / MODERATE <=25% / HEAVY >25%`.
 * Reuses `OrderSpreadCostHelper.formatFixed`; zero new fields added to `Strings`.
 */
object AutoBotFeeDragHelper {
    private const val EPS = 1e-9
    const val LOW_MAX_PCT = 10.0
    const val MODERATE_MAX_PCT = 25.0

    fun analyze(trades: List<ClosedTradeRecord>): AutoBotFeeDragSummary {
        var validCount = 0
        var grossProfitUsd = 0.0
        var netSum = 0.0
        var totalFees = 0.0

        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            validCount += 1
            val fee = if (tr.feesUsd.isFinite() && tr.feesUsd > 0.0) tr.feesUsd else 0.0
            val grossTrade = tr.netPnlUsd + fee
            totalFees += fee
            netSum += tr.netPnlUsd
            if (grossTrade > 0.0) {
                grossProfitUsd += grossTrade
            }
        }

        if (validCount == 0) {
            return AutoBotFeeDragSummary(
                totalTrades = 0,
                grossProfitUsd = 0.0,
                grossNetUsd = 0.0,
                netPnlUsd = 0.0,
                totalFeesUsd = 0.0,
                avgFeeUsd = 0.0,
                feeDragPct = null,
                feeFlippedSign = false,
                tier = FeeDragTier.EMPTY,
            )
        }

        val grossNetUsd = netSum + totalFees
        val avgFeeUsd = totalFees / validCount.toDouble()
        val feeDragPct = when {
            grossProfitUsd > EPS -> (totalFees / grossProfitUsd) * 100.0
            totalFees > EPS -> 100.0
            else -> null
        }
        val feeFlippedSign = netSum < -EPS && grossNetUsd > EPS

        val tier = when {
            feeFlippedSign -> FeeDragTier.HEAVY
            grossProfitUsd <= EPS && totalFees > EPS -> FeeDragTier.HEAVY
            feeDragPct == null -> FeeDragTier.LOW
            feeDragPct > MODERATE_MAX_PCT -> FeeDragTier.HEAVY
            feeDragPct > LOW_MAX_PCT -> FeeDragTier.MODERATE
            else -> FeeDragTier.LOW
        }

        return AutoBotFeeDragSummary(
            totalTrades = validCount,
            grossProfitUsd = grossProfitUsd,
            grossNetUsd = grossNetUsd,
            netPnlUsd = netSum,
            totalFeesUsd = totalFees,
            avgFeeUsd = avgFeeUsd,
            feeDragPct = feeDragPct,
            feeFlippedSign = feeFlippedSign,
            tier = tier,
        )
    }

    fun formatDragPct(pct: Double?): String =
        if (pct == null || !pct.isFinite()) "—" else "${OrderSpreadCostHelper.formatFixed(abs(pct), 1)}%"

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ผลกระทบค่าธรรมเนียม"
        AppLang.EN -> "Fee & Commission Drag"
        AppLang.ZH -> "手续费拖累"
        AppLang.VI -> "Tác động phí GD"
        AppLang.ID -> "Beban Komisi & Fee"
    }

    fun tierBadge(tier: FeeDragTier, lang: AppLang): String = when (tier) {
        FeeDragTier.LOW -> when (lang) {
            AppLang.TH -> "ต่ำ"
            AppLang.EN -> "LOW"
            AppLang.ZH -> "低损耗"
            AppLang.VI -> "THẤP"
            AppLang.ID -> "RENDAH"
        }
        FeeDragTier.MODERATE -> when (lang) {
            AppLang.TH -> "ปานกลาง"
            AppLang.EN -> "MODERATE"
            AppLang.ZH -> "中等"
            AppLang.VI -> "VỪA"
            AppLang.ID -> "SEDANG"
        }
        FeeDragTier.HEAVY -> when (lang) {
            AppLang.TH -> "สูงเกิน"
            AppLang.EN -> "HEAVY"
            AppLang.ZH -> "过高"
            AppLang.VI -> "CAO"
            AppLang.ID -> "BERAT"
        }
        FeeDragTier.EMPTY -> when (lang) {
            AppLang.TH -> "ไม่มีข้อมูล"
            AppLang.EN -> "NO DATA"
            AppLang.ZH -> "无数据"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun feesLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ค่าธรรมเนียม"
        AppLang.EN -> "Total Fees"
        AppLang.ZH -> "总手续费"
        AppLang.VI -> "Tổng phí"
        AppLang.ID -> "Total Fee"
    }

    fun dragLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "% ต่อกำไรรวม"
        AppLang.EN -> "Fee Drag"
        AppLang.ZH -> "占毛利比"
        AppLang.VI -> "Tỷ lệ phí"
        AppLang.ID -> "Rasio Fee"
    }

    fun grossNetLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ก่อน → สุทธิ"
        AppLang.EN -> "Gross → Net"
        AppLang.ZH -> "毛利→净利"
        AppLang.VI -> "Gộp→Ròng"
        AppLang.ID -> "Kotor→Bersih"
    }

    fun flippedTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "พลิกติดลบ"
        AppLang.EN -> "FLIPPED-"
        AppLang.ZH -> "转亏"
        AppLang.VI -> "ĐẢO ÂM"
        AppLang.ID -> "BERBALIK-"
    }
}
