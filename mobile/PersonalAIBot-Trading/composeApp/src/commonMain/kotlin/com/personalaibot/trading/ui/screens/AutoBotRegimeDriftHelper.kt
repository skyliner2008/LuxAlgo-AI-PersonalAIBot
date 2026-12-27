package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.roundToInt

enum class RegimeDriftState {
    LOW_SAMPLE,
    IMPROVING,
    STABLE,
    DECAYING,
}

data class RegimeHalfStats(
    val trades: Int,
    val wins: Int,
    val winRatePct: Double,
    val profitFactor: Double?,
    val profitFactorInfinite: Boolean,
    val expectancyUsd: Double,
)

data class AutoBotRegimeDriftSummary(
    val state: RegimeDriftState,
    val validTrades: Int,
    val older: RegimeHalfStats?,
    val recent: RegimeHalfStats?,
    val winRateDeltaPp: Double,
    val expectancyDeltaUsd: Double,
)

/**
 * Pure KMP chronological half-split regime-drift detector for `QuantAiScreen`
 * Auto-Bot view. Compares older vs recent half win-rate, profit factor, and
 * expectancy (`$/trade`) using strict `1e-9` win parity. Reuses
 * [AutoBotSessionHelper.formatSignedUsd]; zero new fields added to `Strings`.
 */
object AutoBotRegimeDriftHelper {
    const val MIN_TRADES = 6
    const val DRIFT_WR_DELTA_PP = 10.0
    private const val EPS = 1e-9

    private fun computeHalf(slice: List<ClosedTradeRecord>): RegimeHalfStats {
        var wins = 0
        var grossWin = 0.0
        var grossLoss = 0.0
        var net = 0.0
        for (tr in slice) {
            net += tr.netPnlUsd
            when {
                tr.netPnlUsd > EPS -> {
                    wins++
                    grossWin += tr.netPnlUsd
                }
                tr.netPnlUsd < -EPS -> {
                    grossLoss += abs(tr.netPnlUsd)
                }
            }
        }
        val n = slice.size
        val wrPct = if (n > 0) (wins.toDouble() / n.toDouble()) * 100.0 else 0.0
        val pfInf = grossWin > EPS && grossLoss <= EPS
        val pf = if (grossLoss > EPS) grossWin / grossLoss else null
        return RegimeHalfStats(
            trades = n,
            wins = wins,
            winRatePct = wrPct,
            profitFactor = pf,
            profitFactorInfinite = pfInf,
            expectancyUsd = if (n > 0) net / n.toDouble() else 0.0,
        )
    }

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotRegimeDriftSummary {
        val valid = trades
            .withIndex()
            .filter { it.value.netPnlUsd.isFinite() }
        if (valid.size < MIN_TRADES) {
            return AutoBotRegimeDriftSummary(
                state = RegimeDriftState.LOW_SAMPLE,
                validTrades = valid.size,
                older = null,
                recent = null,
                winRateDeltaPp = 0.0,
                expectancyDeltaUsd = 0.0,
            )
        }

        val hasTimestamps = valid.all { it.value.closedAtMs > 0L }
        val ordered = if (hasTimestamps) {
            valid.sortedWith(compareBy<IndexedValue<ClosedTradeRecord>> { it.value.closedAtMs }.thenBy { it.index })
                .map { it.value }
        } else {
            valid.map { it.value }
        }

        val mid = ordered.size / 2
        val older = computeHalf(ordered.subList(0, mid))
        val recent = computeHalf(ordered.subList(mid, ordered.size))
        val wrDelta = recent.winRatePct - older.winRatePct
        val evDelta = recent.expectancyUsd - older.expectancyUsd

        val state = when {
            evDelta < -EPS && (wrDelta <= -DRIFT_WR_DELTA_PP || (older.expectancyUsd > EPS && recent.expectancyUsd <= EPS)) ->
                RegimeDriftState.DECAYING
            evDelta > EPS && (wrDelta >= DRIFT_WR_DELTA_PP || (older.expectancyUsd <= EPS && recent.expectancyUsd > EPS)) ->
                RegimeDriftState.IMPROVING
            else -> RegimeDriftState.STABLE
        }

        return AutoBotRegimeDriftSummary(
            state = state,
            validTrades = ordered.size,
            older = older,
            recent = recent,
            winRateDeltaPp = wrDelta,
            expectancyDeltaUsd = evDelta,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "แนวโน้มฟอร์ม (ครึ่งเก่า→ใหม่)"
        AppLang.EN -> "Half-Split Regime Drift"
        AppLang.ZH -> "前后半程表现漂移"
        AppLang.VI -> "Xu hướng phong độ (Cũ→Mới)"
        AppLang.ID -> "Pergeseran Performa (Lama→Baru)"
    }

    fun stateBadge(state: RegimeDriftState, lang: AppLang): String = when (state) {
        RegimeDriftState.IMPROVING -> when (lang) {
            AppLang.TH -> "ดีขึ้น"
            AppLang.EN -> "RISING"
            AppLang.ZH -> "走强"
            AppLang.VI -> "TĂNG"
            AppLang.ID -> "NAIK"
        }
        RegimeDriftState.DECAYING -> when (lang) {
            AppLang.TH -> "แผ่วลง"
            AppLang.EN -> "DECAY"
            AppLang.ZH -> "走弱"
            AppLang.VI -> "SUY"
            AppLang.ID -> "TURUN"
        }
        RegimeDriftState.STABLE -> when (lang) {
            AppLang.TH -> "ทรงตัว"
            AppLang.EN -> "STEADY"
            AppLang.ZH -> "平稳"
            AppLang.VI -> "ỔN"
            AppLang.ID -> "STABIL"
        }
        RegimeDriftState.LOW_SAMPLE -> when (lang) {
            AppLang.TH -> "รอ >=6 ไม้"
            AppLang.EN -> "NEED 6+"
            AppLang.ZH -> "需6笔+"
            AppLang.VI -> "CẦN 6+"
            AppLang.ID -> "MIN 6+"
        }
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้ >=6 รายการเพื่อเทียบฟอร์มครึ่งเก่า vs ครึ่งใหม่"
        AppLang.EN -> "Close >=6 trades to compare older vs recent half"
        AppLang.ZH -> "至少平仓6笔以对比前后半程表现"
        AppLang.VI -> "Đóng >=6 lệnh để so sánh nửa cũ vs nửa mới"
        AppLang.ID -> "Tutup >=6 transaksi untuk membandingkan paruh lama vs baru"
    }

    fun metricsText(summary: AutoBotRegimeDriftSummary, lang: AppLang): String {
        val o = summary.older ?: return ""
        val r = summary.recent ?: return ""
        val oWr = o.winRatePct.roundToInt()
        val rWr = r.winRatePct.roundToInt()
        val oEv = AutoBotSessionHelper.formatSignedUsd(o.expectancyUsd)
        val rEv = AutoBotSessionHelper.formatSignedUsd(r.expectancyUsd)
        return when (lang) {
            AppLang.TH -> "เก่า→ใหม่ WR $oWr%→$rWr% · EV $oEv→$rEv"
            AppLang.EN -> "Drift WR $oWr%→$rWr% · EV $oEv→$rEv"
            AppLang.ZH -> "漂移 胜率$oWr%→$rWr% · 期望$oEv→$rEv"
            AppLang.VI -> "Lệch WR $oWr%→$rWr% · KV $oEv→$rEv"
            AppLang.ID -> "Ubah WR $oWr%→$rWr% · EV $oEv→$rEv"
        }
    }
}
