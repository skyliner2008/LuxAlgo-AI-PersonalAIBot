package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord

enum class PortfolioRecoveryStatus {
    NO_TRADES,
    AT_PEAK,
    RECOVERING,
    UNDERWATER,
}

data class PortfolioEquitySummary(
    val rawPoints: List<Double>,
    val normalizedPoints: List<Float>,
    val drawdownSeries: List<Float>,
    val startEquity: Double,
    val endEquity: Double,
    val peakEquity: Double,
    val deltaUsd: Double,
    val maxDrawdownUsd: Double,
    val maxDrawdownPct: Double,
    val currentDrawdownUsd: Double,
    val currentDrawdownPct: Double,
    val recoveryNeededPct: Double,
    val tradeCount: Int,
    val status: PortfolioRecoveryStatus,
)

/**
 * Pure KMP helper extending [JournalEquityHelper.buildEquityCurve] with normalized
 * sparkline coordinates, underwater drawdown series, and recovery-status classification.
 */
object PortfolioEquityHelper {
    const val UNDERWATER_THRESHOLD_PCT = 3.0

    fun summarize(
        closedTradesNewestFirst: List<ClosedTradeRecord>,
        initialCapital: Double = 100_000.0,
        lifetimeNetPnl: Double = 0.0,
    ): PortfolioEquitySummary {
        val curve = JournalEquityHelper.buildEquityCurve(
            tradesNewestFirst = closedTradesNewestFirst,
            initialCapital = initialCapital,
            currentNetPnl = lifetimeNetPnl,
        )
        val pts = curve.points
        val span = curve.maxVal - curve.minVal
        val normalizedPoints = pts.map { v ->
            if (span <= 1e-9) 0.5f else ((v - curve.minVal) / span).toFloat().coerceIn(0f, 1f)
        }

        var runningPeak = pts.firstOrNull() ?: curve.startEquity
        var maxDdUsd = 0.0
        var maxDdPct = 0.0
        val ddUsdList = ArrayList<Double>(pts.size)
        for (v in pts) {
            if (v > runningPeak) runningPeak = v
            val dd = (runningPeak - v).coerceAtLeast(0.0)
            ddUsdList.add(dd)
            if (dd > maxDdUsd) maxDdUsd = dd
            if (runningPeak > 1e-9) {
                val pct = (dd / runningPeak) * 100.0
                if (pct > maxDdPct) maxDdPct = pct
            }
        }
        val drawdownSeries = ddUsdList.map { dd ->
            if (maxDdUsd <= 1e-9) 0f else (dd / maxDdUsd).toFloat().coerceIn(0f, 1f)
        }

        val currentDdUsd = ddUsdList.lastOrNull() ?: 0.0
        val currentDdPct = if (curve.peakEquity > 1e-9) {
            (currentDdUsd / curve.peakEquity) * 100.0
        } else {
            0.0
        }
        val recoveryNeededPct = if (curve.endEquity > 1e-9 && currentDdUsd > 1e-6) {
            ((curve.peakEquity / curve.endEquity) - 1.0) * 100.0
        } else {
            0.0
        }

        val status = when {
            curve.tradeCount == 0 -> PortfolioRecoveryStatus.NO_TRADES
            currentDdUsd <= 1e-6 -> PortfolioRecoveryStatus.AT_PEAK
            currentDdPct < UNDERWATER_THRESHOLD_PCT -> PortfolioRecoveryStatus.RECOVERING
            else -> PortfolioRecoveryStatus.UNDERWATER
        }

        return PortfolioEquitySummary(
            rawPoints = pts,
            normalizedPoints = normalizedPoints,
            drawdownSeries = drawdownSeries,
            startEquity = curve.startEquity,
            endEquity = curve.endEquity,
            peakEquity = curve.peakEquity,
            deltaUsd = curve.deltaUsd,
            maxDrawdownUsd = maxDdUsd,
            maxDrawdownPct = maxDdPct,
            currentDrawdownUsd = currentDdUsd,
            currentDrawdownPct = currentDdPct,
            recoveryNeededPct = recoveryNeededPct,
            tradeCount = curve.tradeCount,
            status = status,
        )
    }

    fun statusLabel(status: PortfolioRecoveryStatus, lang: AppLang): String = when (status) {
        PortfolioRecoveryStatus.NO_TRADES -> when (lang) {
            AppLang.TH -> "ยังไม่มีไม้ปิด"
            AppLang.EN -> "NO TRADES"
            AppLang.ZH -> "无平仓"
            AppLang.VI -> "CHƯA CÓ"
            AppLang.ID -> "BELUM ADA"
        }
        PortfolioRecoveryStatus.AT_PEAK -> when (lang) {
            AppLang.TH -> "ทำจุดสูงสุด"
            AppLang.EN -> "AT PEAK"
            AppLang.ZH -> "新高"
            AppLang.VI -> "ĐỈNH MỚI"
            AppLang.ID -> "PUNCAK"
        }
        PortfolioRecoveryStatus.RECOVERING -> when (lang) {
            AppLang.TH -> "กำลังฟื้น"
            AppLang.EN -> "RECOVERING"
            AppLang.ZH -> "恢复中"
            AppLang.VI -> "PHỤC HỒI"
            AppLang.ID -> "PULIH"
        }
        PortfolioRecoveryStatus.UNDERWATER -> when (lang) {
            AppLang.TH -> "ต่ำกว่าทุนพีค"
            AppLang.EN -> "UNDERWATER"
            AppLang.ZH -> "回撤中"
            AppLang.VI -> "DƯỚI ĐỈNH"
            AppLang.ID -> "DRAWDOWN"
        }
    }
}
