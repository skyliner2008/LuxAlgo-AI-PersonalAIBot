package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.round

enum class ExitReasonBucket {
    TP,
    SL,
    MANUAL,
    AUTOBOT,
}

data class ReasonStatsRow(
    val bucket: ExitReasonBucket,
    val count: Int,
    val wins: Int,
    val winRatePct: Double,
    val netPnlUsd: Double,
)

data class SymbolHitRateLeader(
    val symbol: String,
    val count: Int,
    val wins: Int,
    val winRatePct: Double,
    val netPnlUsd: Double,
)

data class AutoBotReasonStatsSummary(
    val totalTrades: Int,
    val rows: List<ReasonStatsRow>,
    val topSymbol: SymbolHitRateLeader?,
)

/**
 * Pure KMP hit-rate breakdown grouping `recentClosedTrades` by exit/setup tag
 * (`TP / SL / Manual / Auto-Bot`) and surfacing the top symbol win-rate leader.
 * Uses 1e-9 breakeven parity matching `QuantPaperEngine.kt` and `AutoBotExtremesHelper.kt`.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AutoBotReasonStatsHelper {
    private const val WIN_EPS = 1e-9

    fun classifyReason(raw: String): ExitReasonBucket {
        val clean = raw.trim().uppercase()
        return when {
            clean.contains("TP") || clean.contains("TAKE") -> ExitReasonBucket.TP
            clean.contains("SL") || clean.contains("STOP") -> ExitReasonBucket.SL
            clean.contains("AUTO") || clean.contains("BOT") || clean.contains("SIGNAL") || clean.contains("REVERSAL") -> ExitReasonBucket.AUTOBOT
            else -> ExitReasonBucket.MANUAL
        }
    }

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotReasonStatsSummary {
        val valid = trades.filter { it.netPnlUsd.isFinite() }
        if (valid.isEmpty()) {
            return AutoBotReasonStatsSummary(
                totalTrades = 0,
                rows = ExitReasonBucket.entries.map {
                    ReasonStatsRow(bucket = it, count = 0, wins = 0, winRatePct = 0.0, netPnlUsd = 0.0)
                },
                topSymbol = null,
            )
        }

        val reasonCounts = HashMap<ExitReasonBucket, Int>()
        val reasonWins = HashMap<ExitReasonBucket, Int>()
        val reasonNet = HashMap<ExitReasonBucket, Double>()

        val symCounts = HashMap<String, Int>()
        val symWins = HashMap<String, Int>()
        val symNet = HashMap<String, Double>()

        for (tr in valid) {
            val isWin = tr.netPnlUsd > WIN_EPS
            val bucket = classifyReason(tr.closeReason)
            reasonCounts[bucket] = (reasonCounts[bucket] ?: 0) + 1
            if (isWin) reasonWins[bucket] = (reasonWins[bucket] ?: 0) + 1
            reasonNet[bucket] = (reasonNet[bucket] ?: 0.0) + tr.netPnlUsd

            val sym = tr.symbol.trim().uppercase().substringAfterLast(':').ifEmpty { "UNKNOWN" }
            symCounts[sym] = (symCounts[sym] ?: 0) + 1
            if (isWin) symWins[sym] = (symWins[sym] ?: 0) + 1
            symNet[sym] = (symNet[sym] ?: 0.0) + tr.netPnlUsd
        }

        val rows = ExitReasonBucket.entries.map { bucket ->
            val cnt = reasonCounts[bucket] ?: 0
            val w = reasonWins[bucket] ?: 0
            ReasonStatsRow(
                bucket = bucket,
                count = cnt,
                wins = w,
                winRatePct = if (cnt > 0) (w.toDouble() / cnt) * 100.0 else 0.0,
                netPnlUsd = reasonNet[bucket] ?: 0.0,
            )
        }

        val candidates = symCounts.keys.map { sym ->
            val cnt = symCounts[sym] ?: 0
            val w = symWins[sym] ?: 0
            SymbolHitRateLeader(
                symbol = sym,
                count = cnt,
                wins = w,
                winRatePct = if (cnt > 0) (w.toDouble() / cnt) * 100.0 else 0.0,
                netPnlUsd = symNet[sym] ?: 0.0,
            )
        }
        val multiSample = candidates.filter { it.count >= 2 }
        val pool = multiSample.ifEmpty { candidates }
        val topSymbol = pool.sortedWith(
            compareByDescending<SymbolHitRateLeader> { it.winRatePct }
                .thenByDescending { it.netPnlUsd }
                .thenByDescending { it.count }
                .thenBy { it.symbol },
        ).firstOrNull()

        return AutoBotReasonStatsSummary(
            totalTrades = valid.size,
            rows = rows,
            topSymbol = topSymbol,
        )
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สถิติตามเหตุผลการปิดไม้"
        AppLang.EN -> "Exit Reason Hit-Rate"
        AppLang.ZH -> "平仓原因胜率"
        AppLang.VI -> "Tỷ lệ thắng theo lý do"
        AppLang.ID -> "Rasio Menang per Alasan"
    }

    fun bucketLabel(bucket: ExitReasonBucket, lang: AppLang): String = when (bucket) {
        ExitReasonBucket.TP -> "TP"
        ExitReasonBucket.SL -> "SL"
        ExitReasonBucket.MANUAL -> when (lang) {
            AppLang.TH -> "กดเอง"
            AppLang.EN -> "Manual"
            AppLang.ZH -> "手动"
            AppLang.VI -> "Thủ công"
            AppLang.ID -> "Manual"
        }
        ExitReasonBucket.AUTOBOT -> when (lang) {
            AppLang.TH -> "บอท"
            AppLang.EN -> "Auto-Bot"
            AppLang.ZH -> "自动"
            AppLang.VI -> "Bot"
            AppLang.ID -> "Bot"
        }
    }

    fun leaderPillText(leader: SymbolHitRateLeader?, lang: AppLang): String {
        if (leader == null) {
            return when (lang) {
                AppLang.TH -> "ยังไม่มีข้อมูล"
                AppLang.EN -> "No trades"
                AppLang.ZH -> "暂无记录"
                AppLang.VI -> "Chưa có lệnh"
                AppLang.ID -> "Belum ada"
            }
        }
        val wr = "${round(leader.winRatePct).toInt()}%"
        return when (lang) {
            AppLang.TH -> "เด่น ${leader.symbol} $wr"
            AppLang.EN -> "Top ${leader.symbol} $wr"
            AppLang.ZH -> "最佳 ${leader.symbol} $wr"
            AppLang.VI -> "Đỉnh ${leader.symbol} $wr"
            AppLang.ID -> "Terbaik ${leader.symbol} $wr"
        }
    }
}
