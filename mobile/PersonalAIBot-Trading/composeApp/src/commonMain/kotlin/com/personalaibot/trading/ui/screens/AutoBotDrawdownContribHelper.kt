package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.roundToInt

enum class DrawdownContribState {
    EMPTY,
    ZERO_LOSS,
    CONCENTRATED,
    SPREAD,
}

data class AutoBotDrawdownContribSummary(
    val state: DrawdownContribState,
    val validTrades: Int,
    val lossTrades: Int,
    val grossLossUsd: Double,
    val grossWinUsd: Double,
    val netDeficitUsd: Double,
    val avgWinUsd: Double?,
    val topLossSymbol: String?,
    val topLossSymbolUsd: Double,
    val topLossSymbolSharePct: Double,
    val topLossReason: ExitReasonBucket?,
    val topLossReasonUsd: Double,
    val topLossReasonSharePct: Double,
    val recoveryTradesNeeded: Int?,
)

/**
 * Pure KMP realized-drawdown attribution & recovery-trades card for
 * `QuantAiScreen` Auto-Bot view. Reuses [AutoBotReasonStatsHelper.classifyReason]
 * and [AutoBotSessionHelper.formatSignedUsd]; zero new fields added to `Strings`.
 */
object AutoBotDrawdownContribHelper {
    private const val EPS = 1e-9
    const val CONCENTRATION_MIN_PCT = 60.0

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotDrawdownContribSummary {
        var validTrades = 0
        var winTrades = 0
        var lossTrades = 0
        var grossWin = 0.0
        var grossLoss = 0.0
        val symLosses = LinkedHashMap<String, Double>()
        val reasonLosses = LinkedHashMap<ExitReasonBucket, Double>()

        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            validTrades++
            when {
                tr.netPnlUsd > EPS -> {
                    winTrades++
                    grossWin += tr.netPnlUsd
                }
                tr.netPnlUsd < -EPS -> {
                    lossTrades++
                    val mag = abs(tr.netPnlUsd)
                    grossLoss += mag
                    val sym = tr.symbol.trim().uppercase().ifBlank { "UNKNOWN" }
                    symLosses[sym] = (symLosses[sym] ?: 0.0) + mag
                    val bucket = AutoBotReasonStatsHelper.classifyReason(tr.closeReason)
                    reasonLosses[bucket] = (reasonLosses[bucket] ?: 0.0) + mag
                }
            }
        }

        if (validTrades == 0) {
            return AutoBotDrawdownContribSummary(
                state = DrawdownContribState.EMPTY,
                validTrades = 0,
                lossTrades = 0,
                grossLossUsd = 0.0,
                grossWinUsd = 0.0,
                netDeficitUsd = 0.0,
                avgWinUsd = null,
                topLossSymbol = null,
                topLossSymbolUsd = 0.0,
                topLossSymbolSharePct = 0.0,
                topLossReason = null,
                topLossReasonUsd = 0.0,
                topLossReasonSharePct = 0.0,
                recoveryTradesNeeded = null,
            )
        }

        val avgWin = if (winTrades > 0) grossWin / winTrades.toDouble() else null
        if (lossTrades == 0 || grossLoss <= EPS) {
            return AutoBotDrawdownContribSummary(
                state = DrawdownContribState.ZERO_LOSS,
                validTrades = validTrades,
                lossTrades = 0,
                grossLossUsd = 0.0,
                grossWinUsd = grossWin,
                netDeficitUsd = 0.0,
                avgWinUsd = avgWin,
                topLossSymbol = null,
                topLossSymbolUsd = 0.0,
                topLossSymbolSharePct = 0.0,
                topLossReason = null,
                topLossReasonUsd = 0.0,
                topLossReasonSharePct = 0.0,
                recoveryTradesNeeded = 0,
            )
        }

        val topSym = symLosses.entries.minWithOrNull(
            compareByDescending<Map.Entry<String, Double>> { it.value }.thenBy { it.key },
        )
        val topReason = reasonLosses.entries.minWithOrNull(
            compareByDescending<Map.Entry<ExitReasonBucket, Double>> { it.value }.thenBy { it.key.ordinal },
        )

        val topSymUsd = topSym?.value ?: 0.0
        val topSymShare = (topSymUsd / grossLoss) * 100.0
        val topReasonUsd = topReason?.value ?: 0.0
        val topReasonShare = (topReasonUsd / grossLoss) * 100.0

        val deficit = (grossLoss - grossWin).coerceAtLeast(0.0)
        val recovery = when {
            deficit <= EPS -> 0
            avgWin != null && avgWin > EPS -> ceil(deficit / avgWin).toInt()
            else -> null
        }

        val state = if (topSymShare >= CONCENTRATION_MIN_PCT) {
            DrawdownContribState.CONCENTRATED
        } else {
            DrawdownContribState.SPREAD
        }

        return AutoBotDrawdownContribSummary(
            state = state,
            validTrades = validTrades,
            lossTrades = lossTrades,
            grossLossUsd = grossLoss,
            grossWinUsd = grossWin,
            netDeficitUsd = deficit,
            avgWinUsd = avgWin,
            topLossSymbol = topSym?.key,
            topLossSymbolUsd = topSymUsd,
            topLossSymbolSharePct = topSymShare,
            topLossReason = topReason?.key,
            topLossReasonUsd = topReasonUsd,
            topLossReasonSharePct = topReasonShare,
            recoveryTradesNeeded = recovery,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ตัวการขาดทุนและไม้กู้พอร์ต"
        AppLang.EN -> "Loss Driver & Recovery"
        AppLang.ZH -> "亏损主因与回本单数"
        AppLang.VI -> "Nguồn lỗ & Lệnh gỡ vốn"
        AppLang.ID -> "Pemicu Rugi & Pemulihan"
    }

    fun stateBadge(state: DrawdownContribState, lang: AppLang): String = when (state) {
        DrawdownContribState.CONCENTRATED -> when (lang) {
            AppLang.TH -> "กระจุกตัว"
            AppLang.EN -> "CONC"
            AppLang.ZH -> "集中"
            AppLang.VI -> "TẬP TRUNG"
            AppLang.ID -> "TERPUSAT"
        }
        DrawdownContribState.SPREAD -> when (lang) {
            AppLang.TH -> "กระจาย"
            AppLang.EN -> "SPREAD"
            AppLang.ZH -> "分散"
            AppLang.VI -> "PHÂN TÁN"
            AppLang.ID -> "TERSEBAR"
        }
        DrawdownContribState.ZERO_LOSS -> when (lang) {
            AppLang.TH -> "ไร้ไม้แพ้"
            AppLang.EN -> "0 LOSS"
            AppLang.ZH -> "零亏损"
            AppLang.VI -> "KHÔNG LỖ"
            AppLang.ID -> "NOL RUGI"
        }
        DrawdownContribState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้เพิ่มเติมเพื่อดูตัวการขาดทุนและจำนวนไม้กู้พอร์ต"
        AppLang.EN -> "Close trades to inspect loss drivers and recovery pace"
        AppLang.ZH -> "平仓后查看亏损主因与回本所需笔数"
        AppLang.VI -> "Đóng lệnh để xem nguồn lỗ và số lệnh gỡ vốn"
        AppLang.ID -> "Tutup transaksi untuk melihat pemicu rugi dan pemulihan"
    }

    fun zeroLossHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ยังไม่มีไม้ขาดทุนสะสมในช่วงนี้"
        AppLang.EN -> "No realized losses recorded in this window"
        AppLang.ZH -> "当前统计区间无已实现亏损"
        AppLang.VI -> "Chưa ghi nhận lệnh lỗ trong giai đoạn này"
        AppLang.ID -> "Belum ada kerugian terealisasi di periode ini"
    }

    fun topSymbolLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "คู่แพ้หนัก"
        AppLang.EN -> "Top Symbol"
        AppLang.ZH -> "最大亏损币对"
        AppLang.VI -> "Mã lỗ nhất"
        AppLang.ID -> "Simbol Terbesar"
    }

    fun topReasonLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เหตุผลหลัก"
        AppLang.EN -> "Top Exit"
        AppLang.ZH -> "主要平仓因"
        AppLang.VI -> "Lý do chính"
        AppLang.ID -> "Alasan Utama"
    }

    fun recoveryText(summary: AutoBotDrawdownContribSummary, lang: AppLang): String {
        if (summary.netDeficitUsd <= EPS) {
            return when (lang) {
                AppLang.TH -> "กำไรสุทธิบวก"
                AppLang.EN -> "Net profitable"
                AppLang.ZH -> "净盈利状态"
                AppLang.VI -> "Đang có lãi ròng"
                AppLang.ID -> "Laba bersih positif"
            }
        }
        val n = summary.recoveryTradesNeeded ?: return when (lang) {
            AppLang.TH -> "ต้องมีไม้ชนะเพื่อประเมิน"
            AppLang.EN -> "Need win avg"
            AppLang.ZH -> "需盈利单测算"
            AppLang.VI -> "Cần lệnh thắng"
            AppLang.ID -> "Perlu rata menang"
        }
        return when (lang) {
            AppLang.TH -> "กู้คืน ~$n ไม้"
            AppLang.EN -> "~$n wins to even"
            AppLang.ZH -> "约${n}单回本"
            AppLang.VI -> "~$n lệnh hòa vốn"
            AppLang.ID -> "~$n menang impas"
        }
    }

    fun formatShare(pct: Double): String = "${pct.roundToInt()}%"
}
