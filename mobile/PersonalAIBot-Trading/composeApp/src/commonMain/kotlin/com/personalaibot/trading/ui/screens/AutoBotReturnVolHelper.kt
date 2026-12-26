package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.sqrt

enum class ReturnVolState {
    EMPTY,
    INSUFFICIENT,
    SMOOTH,
    VOLATILE,
    TAIL_RISK,
}

data class AutoBotReturnVolSummary(
    val state: ReturnVolState,
    val validTrades: Int,
    val meanReturnPct: Double,
    val stdDevPct: Double,
    val sharpePerTrade: Double?,
    val worstReturnPct: Double,
    val tailLossCount: Int,
)

/**
 * Pure KMP realized per-trade return volatility, Sharpe-like return-to-risk
 * ratio (`mean / std`), and `>= 2σ` negative tail-loss detector for
 * `QuantAiScreen` Auto-Bot view. Reuses [OrderSpreadCostHelper.formatFixed];
 * zero new fields added to `Strings`.
 */
object AutoBotReturnVolHelper {
    const val MIN_TRADES = 4
    const val TAIL_Z_THRESHOLD = 2.0
    const val SMOOTH_SHARPE_MIN = 0.35
    const val HIGH_VOL_STD_PCT = 4.0
    private const val EPS = 1e-9

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotReturnVolSummary {
        val returns = trades.mapNotNull { tr ->
            tr.returnPct.takeIf { it.isFinite() }
        }
        val n = returns.size
        if (n == 0) {
            return AutoBotReturnVolSummary(
                state = ReturnVolState.EMPTY,
                validTrades = 0,
                meanReturnPct = 0.0,
                stdDevPct = 0.0,
                sharpePerTrade = null,
                worstReturnPct = 0.0,
                tailLossCount = 0,
            )
        }

        val mean = returns.sum() / n.toDouble()
        val worst = returns.minOrNull() ?: 0.0
        if (n < MIN_TRADES) {
            return AutoBotReturnVolSummary(
                state = ReturnVolState.INSUFFICIENT,
                validTrades = n,
                meanReturnPct = mean,
                stdDevPct = 0.0,
                sharpePerTrade = null,
                worstReturnPct = worst,
                tailLossCount = 0,
            )
        }

        var sqSum = 0.0
        for (r in returns) {
            val d = r - mean
            sqSum += d * d
        }
        val std = sqrt((sqSum / n.toDouble()).coerceAtLeast(0.0))
        val sharpe = if (std > EPS) mean / std else null
        val tailFloor = mean - TAIL_Z_THRESHOLD * std
        val tailCount = if (std > EPS) {
            returns.count { it < -EPS && it < tailFloor }
        } else {
            0
        }

        val state = when {
            tailCount > 0 -> ReturnVolState.TAIL_RISK
            sharpe != null && sharpe >= SMOOTH_SHARPE_MIN && std < HIGH_VOL_STD_PCT -> ReturnVolState.SMOOTH
            std <= EPS && mean > EPS -> ReturnVolState.SMOOTH
            else -> ReturnVolState.VOLATILE
        }

        return AutoBotReturnVolSummary(
            state = state,
            validTrades = n,
            meanReturnPct = mean,
            stdDevPct = std,
            sharpePerTrade = sharpe,
            worstReturnPct = worst,
            tailLossCount = tailCount,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ความผันผวนผลตอบแทน & หางเสี่ยง"
        AppLang.EN -> "Return Vol & Tail Risk"
        AppLang.ZH -> "收益波动与尾部风险"
        AppLang.VI -> "Biến động lợi nhuận & Rủi ro đuôi"
        AppLang.ID -> "Volatilitas Imbal Hasil & Risiko Ekor"
    }

    fun stateBadge(state: ReturnVolState, lang: AppLang): String = when (state) {
        ReturnVolState.TAIL_RISK -> when (lang) {
            AppLang.TH -> "หางเสี่ยง"
            AppLang.EN -> "TAIL"
            AppLang.ZH -> "尾部"
            AppLang.VI -> "ĐUÔI LỖ"
            AppLang.ID -> "EKOR"
        }
        ReturnVolState.SMOOTH -> when (lang) {
            AppLang.TH -> "นิ่งคม"
            AppLang.EN -> "SMOOTH"
            AppLang.ZH -> "稳健"
            AppLang.VI -> "MƯỢT"
            AppLang.ID -> "HALUS"
        }
        ReturnVolState.VOLATILE -> when (lang) {
            AppLang.TH -> "ผันผวน"
            AppLang.EN -> "CHOP"
            AppLang.ZH -> "波动"
            AppLang.VI -> "BIẾN ĐỘNG"
            AppLang.ID -> "GEJOLAK"
        }
        ReturnVolState.INSUFFICIENT -> when (lang) {
            AppLang.TH -> "รอข้อมูล"
            AppLang.EN -> "LOW N"
            AppLang.ZH -> "样本少"
            AppLang.VI -> "ÍT MẪU"
            AppLang.ID -> "KURANG"
        }
        ReturnVolState.EMPTY -> when (lang) {
            AppLang.TH -> "ว่าง"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "空"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้ >=4 รายการเพื่อวัดค่า σ และอัตรา Sharpe ต่อไม้"
        AppLang.EN -> "Close >=4 trades to measure σ volatility and per-trade Sharpe"
        AppLang.ZH -> "至少平仓4笔以计算波动率σ与单笔夏普"
        AppLang.VI -> "Đóng >=4 lệnh để đo độ biến động σ và Sharpe"
        AppLang.ID -> "Tutup >=4 transaksi untuk mengukur σ dan Sharpe per transaksi"
    }

    fun metricsText(summary: AutoBotReturnVolSummary, lang: AppLang): String {
        val sign = if (summary.meanReturnPct > 0.0) "+" else ""
        val meanStr = "$sign${OrderSpreadCostHelper.formatFixed(summary.meanReturnPct, 2)}%"
        val stdStr = "${OrderSpreadCostHelper.formatFixed(summary.stdDevPct, 2)}%"
        val ratioStr = summary.sharpePerTrade?.let {
            val rSign = if (it > 0.0) "+" else ""
            "$rSign${OrderSpreadCostHelper.formatFixed(it, 2)}"
        } ?: "—"
        val tail = summary.tailLossCount
        return when (lang) {
            AppLang.TH -> "เฉลี่ย $meanStr · σ $stdStr · Sharpe $ratioStr · หาง $tail"
            AppLang.EN -> "Mean $meanStr · σ $stdStr · Sharpe $ratioStr · Tail $tail"
            AppLang.ZH -> "均值 $meanStr · σ $stdStr · 夏普 $ratioStr · 尾损 $tail"
            AppLang.VI -> "TB $meanStr · σ $stdStr · Sharpe $ratioStr · Đuôi $tail"
            AppLang.ID -> "Rata $meanStr · σ $stdStr · Sharpe $ratioStr · Ekor $tail"
        }
    }
}
