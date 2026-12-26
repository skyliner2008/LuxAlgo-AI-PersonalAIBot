package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

enum class RrRealizationTier {
    INSUFFICIENT,
    OUTPERFORM,
    ON_TARGET,
    EARLY_EXIT,
}

data class AutoBotRrRealizationSummary(
    val totalTrades: Int,
    val realizedR: Double?,
    val plannedR: Double,
    val captureRatio: Double?,
    val gapR: Double?,
    val tpHitCount: Int,
    val manualExitCount: Int,
    val tier: RrRealizationTier,
)

/**
 * Pure KMP Risk-Reward realization analyzer for `QuantAutoBotView`.
 * Reuses [AutoBotPayoffHelper.analyze] to compare realized average R-multiple
 * (`avgWinUsd / avgLossUsd`) against the planned `2.0R` bracket target
 * (`OUTPERFORM >=1.0x / ON_TARGET >=0.7x / EARLY_EXIT <0.7x`).
 * Reuses [OrderSpreadCostHelper.formatFixed]; zero new fields added to `Strings`.
 */
object AutoBotRrRealizationHelper {
    const val DEFAULT_PLANNED_R: Double = 2.0
    const val OUTPERFORM_MIN_MULT: Double = 1.0
    const val ON_TARGET_MIN_MULT: Double = 0.7

    fun analyze(
        trades: List<ClosedTradeRecord>,
        plannedR: Double = DEFAULT_PLANNED_R,
    ): AutoBotRrRealizationSummary {
        val targetR = if (plannedR.isFinite() && plannedR > 0.0) plannedR else DEFAULT_PLANNED_R
        val payoff = AutoBotPayoffHelper.analyze(trades)

        var tpHitCount = 0
        var manualExitCount = 0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val reason = tr.closeReason.trim().uppercase()
            when {
                reason.contains("TP") -> tpHitCount += 1
                reason.contains("MANUAL") -> manualExitCount += 1
            }
        }

        val realizedR = payoff.payoffRatio
        if (payoff.totalTrades < 2 || realizedR == null || !realizedR.isFinite()) {
            return AutoBotRrRealizationSummary(
                totalTrades = payoff.totalTrades,
                realizedR = realizedR,
                plannedR = targetR,
                captureRatio = null,
                gapR = null,
                tpHitCount = tpHitCount,
                manualExitCount = manualExitCount,
                tier = RrRealizationTier.INSUFFICIENT,
            )
        }

        val captureRatio = realizedR / targetR
        val gapR = realizedR - targetR
        val tier = when {
            captureRatio >= OUTPERFORM_MIN_MULT -> RrRealizationTier.OUTPERFORM
            captureRatio >= ON_TARGET_MIN_MULT -> RrRealizationTier.ON_TARGET
            else -> RrRealizationTier.EARLY_EXIT
        }

        return AutoBotRrRealizationSummary(
            totalTrades = payoff.totalTrades,
            realizedR = realizedR,
            plannedR = targetR,
            captureRatio = captureRatio,
            gapR = gapR,
            tpHitCount = tpHitCount,
            manualExitCount = manualExitCount,
            tier = tier,
        )
    }

    fun formatSignedGapR(gapR: Double?): String {
        if (gapR == null || !gapR.isFinite()) return "—"
        val sign = if (gapR > 1e-9) "+" else if (gapR < -1e-9) "-" else ""
        return "$sign${OrderSpreadCostHelper.formatFixed(abs(gapR), 2)}R"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ประสิทธิภาพ R:R จริงเทียบเป้า"
        AppLang.EN -> "R:R Realization vs 2.0R"
        AppLang.ZH -> "实得盈亏比 vs 2.0R"
        AppLang.VI -> "Hiệu suất R:R vs 2.0R"
        AppLang.ID -> "Realisasi R:R vs 2.0R"
    }

    fun tierBadge(tier: RrRealizationTier, lang: AppLang): String = when (tier) {
        RrRealizationTier.OUTPERFORM -> when (lang) {
            AppLang.TH -> "เกินเป้า"
            AppLang.EN -> "OUTPERFORM"
            AppLang.ZH -> "超额达标"
            AppLang.VI -> "VƯỢT MỤC TIÊU"
            AppLang.ID -> "LAMPAUI TARGET"
        }
        RrRealizationTier.ON_TARGET -> when (lang) {
            AppLang.TH -> "ตามเป้า"
            AppLang.EN -> "ON TARGET"
            AppLang.ZH -> "接近目标"
            AppLang.VI -> "ĐẠT CHUẨN"
            AppLang.ID -> "SESUAI TARGET"
        }
        RrRealizationTier.EARLY_EXIT -> when (lang) {
            AppLang.TH -> "ปิดเร็ว"
            AppLang.EN -> "EARLY EXIT"
            AppLang.ZH -> "过早止盈"
            AppLang.VI -> "CHỐT SỚM"
            AppLang.ID -> "TUTUP DINI"
        }
        RrRealizationTier.INSUFFICIENT -> when (lang) {
            AppLang.TH -> "รอข้อมูล"
            AppLang.EN -> "NEED DATA"
            AppLang.ZH -> "样本不足"
            AppLang.VI -> "THIẾU MẪU"
            AppLang.ID -> "DATA KURANG"
        }
    }

    fun realizedLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "R จริง"
        AppLang.EN -> "Realized R"
        AppLang.ZH -> "实得 R"
        AppLang.VI -> "R thực"
        AppLang.ID -> "R Aktual"
    }

    fun captureLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "จับเป้า"
        AppLang.EN -> "Captured"
        AppLang.ZH -> "目标达成"
        AppLang.VI -> "Tỷ lệ đạt"
        AppLang.ID -> "Capai Target"
    }

    fun exitsLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "TP / ปิดมือ"
        AppLang.EN -> "TP / Manual"
        AppLang.ZH -> "止盈/手动"
        AppLang.VI -> "TP / Tay"
        AppLang.ID -> "TP / Manual"
    }
}
