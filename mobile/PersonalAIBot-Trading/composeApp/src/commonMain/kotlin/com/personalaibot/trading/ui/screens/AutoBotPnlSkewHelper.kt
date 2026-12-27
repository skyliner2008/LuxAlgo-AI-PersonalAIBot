package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

enum class PnlSkewState {
    EMPTY,
    LOTTERY_DRIVEN,
    NEGATIVE_SKEW,
    BALANCED,
}

data class AutoBotPnlSkewSummary(
    val state: PnlSkewState,
    val validTrades: Int,
    val positiveCount: Int,
    val meanUsd: Double,
    val medianUsd: Double,
    val skewGapUsd: Double,
    val grossProfitUsd: Double,
    val topWinUsd: Double,
    val topWinSharePct: Int,
    val topWinSymbol: String?,
    val netWithoutTopWinUsd: Double,
)

/**
 * Pure KMP closed-trade PnL skewness & top-1-win dependency analyzer for
 * `QuantAiScreen` Auto-Bot view. Distinct from `AutoBotExtremesHelper`
 * (min/max/streaks) and `AutoBotReturnVolHelper` (std/Sharpe/tail-loss).
 * Reuses [AutoBotSessionHelper.formatSignedUsd] and [AlertGroupHelper.normalizeBare];
 * zero new fields added to `Strings`.
 */
object AutoBotPnlSkewHelper {
    const val LOTTERY_SHARE_PCT = 50.0
    private const val EPS = 1e-9

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotPnlSkewSummary {
        val valid = trades.filter { it.netPnlUsd.isFinite() }
        if (valid.isEmpty()) {
            return AutoBotPnlSkewSummary(
                state = PnlSkewState.EMPTY,
                validTrades = 0,
                positiveCount = 0,
                meanUsd = 0.0,
                medianUsd = 0.0,
                skewGapUsd = 0.0,
                grossProfitUsd = 0.0,
                topWinUsd = 0.0,
                topWinSharePct = 0,
                topWinSymbol = null,
                netWithoutTopWinUsd = 0.0,
            )
        }

        val sortedVals = valid.map { it.netPnlUsd }.sorted()
        val n = sortedVals.size
        val totalNet = sortedVals.sum()
        val mean = totalNet / n.toDouble()
        val median = if (n % 2 == 1) {
            sortedVals[n / 2]
        } else {
            (sortedVals[n / 2 - 1] + sortedVals[n / 2]) / 2.0
        }
        val skewGap = mean - median

        var grossProfit = 0.0
        var positiveCount = 0
        var topWinUsd = 0.0
        var topWinSymbol: String? = null
        for (tr in valid) {
            if (tr.netPnlUsd > EPS) {
                positiveCount++
                grossProfit += tr.netPnlUsd
                if (tr.netPnlUsd > topWinUsd) {
                    topWinUsd = tr.netPnlUsd
                    topWinSymbol = AlertGroupHelper.normalizeBare(tr.symbol).ifBlank { null }
                }
            }
        }

        val topShareDouble = if (grossProfit > EPS) (topWinUsd / grossProfit) * 100.0 else 0.0
        val topSharePct = topShareDouble.roundToInt()
        val netWithoutTopWin = totalNet - topWinUsd
        val negSkewThreshold = max(0.5, abs(median) * 0.05)

        val state = when {
            positiveCount >= 2 && topShareDouble >= LOTTERY_SHARE_PCT - EPS -> PnlSkewState.LOTTERY_DRIVEN
            skewGap < -negSkewThreshold -> PnlSkewState.NEGATIVE_SKEW
            else -> PnlSkewState.BALANCED
        }

        return AutoBotPnlSkewSummary(
            state = state,
            validTrades = n,
            positiveCount = positiveCount,
            meanUsd = mean,
            medianUsd = median,
            skewGapUsd = skewGap,
            grossProfitUsd = grossProfit,
            topWinUsd = topWinUsd,
            topWinSharePct = topSharePct,
            topWinSymbol = topWinSymbol,
            netWithoutTopWinUsd = netWithoutTopWin,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ความเบ้กำไร & พึ่งพาไม้ใหญ่"
        AppLang.EN -> "PnL Skew & Top-Win Share"
        AppLang.ZH -> "盈亏偏态与头奖依赖"
        AppLang.VI -> "Độ lệch PnL & Phụ thuộc lệnh thắng lớn"
        AppLang.ID -> "Kemiringan PnL & Ketergantungan Menang Teratas"
    }

    fun stateBadge(state: PnlSkewState, lang: AppLang): String = when (state) {
        PnlSkewState.LOTTERY_DRIVEN -> when (lang) {
            AppLang.TH -> "พึ่งไม้เดียว"
            AppLang.EN -> "TOP-HEAVY"
            AppLang.ZH -> "头奖驱动"
            AppLang.VI -> "LỆCH ĐỈNH"
            AppLang.ID -> "TIMPANG"
        }
        PnlSkewState.NEGATIVE_SKEW -> when (lang) {
            AppLang.TH -> "เบ้ซ้าย"
            AppLang.EN -> "NEG SKEW"
            AppLang.ZH -> "负偏态"
            AppLang.VI -> "LỆCH ÂM"
            AppLang.ID -> "MIRING KIRI"
        }
        PnlSkewState.BALANCED -> when (lang) {
            AppLang.TH -> "สมดุล"
            AppLang.EN -> "BALANCED"
            AppLang.ZH -> "均衡"
            AppLang.VI -> "CÂN BẰNG"
            AppLang.ID -> "SEIMBANG"
        }
        PnlSkewState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้อย่างน้อย 1 รายการเพื่อเทียบค่าเฉลี่ย-มัธยฐาน และสัดส่วนกำไรสูงสุด"
        AppLang.EN -> "Close trades to compare mean vs median PnL and top-1-win share"
        AppLang.ZH -> "平仓后可对比均值/中位数盈亏与最大盈利占比"
        AppLang.VI -> "Đóng lệnh để so sánh PnL trung bình/trung vị và tỷ trọng lệnh thắng lớn nhất"
        AppLang.ID -> "Tutup transaksi untuk membandingkan PnL rata-rata/median dan porsi profit teratas"
    }

    fun metricsText(summary: AutoBotPnlSkewSummary, lang: AppLang): String {
        val meanStr = AutoBotSessionHelper.formatSignedUsd(summary.meanUsd)
        val medStr = AutoBotSessionHelper.formatSignedUsd(summary.medianUsd)
        val topTag = if (summary.topWinUsd > EPS) {
            val sym = summary.topWinSymbol?.take(6) ?: "—"
            "${summary.topWinSharePct}% ${sym}"
        } else {
            "—"
        }
        return when (lang) {
            AppLang.TH -> "เฉลี่ย ${meanStr} · กลาง ${medStr} · ใหญ่สุด ${topTag}"
            AppLang.EN -> "Mean ${meanStr} · Med ${medStr} · Top1 ${topTag}"
            AppLang.ZH -> "均值 ${meanStr} · 中位 ${medStr} · 最大 ${topTag}"
            AppLang.VI -> "TB ${meanStr} · TV ${medStr} · Top1 ${topTag}"
            AppLang.ID -> "Rata ${meanStr} · Med ${medStr} · Atas1 ${topTag}"
        }
    }
}
