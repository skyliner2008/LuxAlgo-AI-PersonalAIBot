package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.round

private const val SESSION_EPS = 1e-9
private const val MS_PER_DAY = 86_400_000L
private const val MS_PER_HOUR = 3_600_000L

enum class BotSessionId(val hoursLabel: String) {
    ASIA("00–08"),
    LONDON("08–13"),
    NY("13–24"),
}

data class BotSessionBucket(
    val session: BotSessionId,
    val trades: Int,
    val wins: Int,
    val losses: Int,
    val breakevens: Int,
    val winRatePct: Double?,
    val netPnlUsd: Double,
    val profitFactor: Double?,
    val profitFactorInfinite: Boolean,
)

data class AutoBotSessionSummary(
    val validTrades: Int,
    val buckets: List<BotSessionBucket>,
    val bestSession: BotSessionId?,
    val maxAbsPnlUsd: Double,
)

/**
 * Pure KMP session-performance breakdown matching Web `journalSessions.ts` UTC windows:
 *  - Asia:   00:00–07:59 UTC
 *  - London: 08:00–12:59 UTC
 *  - NY:     13:00–23:59 UTC
 */
object AutoBotSessionHelper {

    fun utcHourOf(epochMs: Long): Int? {
        if (epochMs <= 0L) return null
        val mod = ((epochMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY
        return (mod / MS_PER_HOUR).toInt()
    }

    fun classifySession(epochMs: Long): BotSessionId? {
        val hour = utcHourOf(epochMs) ?: return null
        return when {
            hour < 8 -> BotSessionId.ASIA
            hour < 13 -> BotSessionId.LONDON
            else -> BotSessionId.NY
        }
    }

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotSessionSummary {
        val groups = mutableMapOf<BotSessionId, MutableList<ClosedTradeRecord>>(
            BotSessionId.ASIA to mutableListOf(),
            BotSessionId.LONDON to mutableListOf(),
            BotSessionId.NY to mutableListOf(),
        )
        var validCount = 0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val session = classifySession(tr.closedAtMs) ?: continue
            groups.getValue(session) += tr
            validCount++
        }

        val buckets = BotSessionId.entries.map { id ->
            val list = groups.getValue(id)
            if (list.isEmpty()) {
                BotSessionBucket(
                    session = id,
                    trades = 0,
                    wins = 0,
                    losses = 0,
                    breakevens = 0,
                    winRatePct = null,
                    netPnlUsd = 0.0,
                    profitFactor = null,
                    profitFactorInfinite = false,
                )
            } else {
                var wins = 0
                var losses = 0
                var be = 0
                var grossWin = 0.0
                var grossLoss = 0.0
                var net = 0.0
                for (tr in list) {
                    net += tr.netPnlUsd
                    when {
                        tr.netPnlUsd > SESSION_EPS -> {
                            wins++
                            grossWin += tr.netPnlUsd
                        }
                        tr.netPnlUsd < -SESSION_EPS -> {
                            losses++
                            grossLoss += abs(tr.netPnlUsd)
                        }
                        else -> be++
                    }
                }
                val pfInf = grossWin > SESSION_EPS && grossLoss <= SESSION_EPS
                val pf = if (grossLoss > SESSION_EPS) grossWin / grossLoss else null
                BotSessionBucket(
                    session = id,
                    trades = list.size,
                    wins = wins,
                    losses = losses,
                    breakevens = be,
                    winRatePct = (wins.toDouble() / list.size.toDouble()) * 100.0,
                    netPnlUsd = net,
                    profitFactor = pf,
                    profitFactorInfinite = pfInf,
                )
            }
        }

        val bestBucket = buckets
            .filter { it.trades > 0 && it.netPnlUsd > SESSION_EPS }
            .maxByOrNull { it.netPnlUsd }
        val maxAbs = buckets.maxOfOrNull { abs(it.netPnlUsd) } ?: 0.0

        return AutoBotSessionSummary(
            validTrades = validCount,
            buckets = buckets,
            bestSession = bestBucket?.session,
            maxAbsPnlUsd = maxAbs,
        )
    }

    fun formatSignedUsd(value: Double): String {
        if (!value.isFinite()) return "—"
        val rounded = round(value).toLong()
        return when {
            rounded > 0L -> "+$$rounded"
            rounded < 0L -> "-$${abs(rounded)}"
            else -> "$0"
        }
    }

    fun formatPf(bucket: BotSessionBucket): String = when {
        bucket.profitFactorInfinite -> "∞"
        bucket.profitFactor != null -> (round(bucket.profitFactor * 100.0) / 100.0).toString()
        else -> "—"
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ผลงานตามเซสชัน (UTC)"
        AppLang.EN -> "Session Breakdown (UTC)"
        AppLang.ZH -> "交易时段表现 (UTC)"
        AppLang.VI -> "Hiệu suất theo phiên (UTC)"
        AppLang.ID -> "Performa Sesi (UTC)"
    }

    fun sessionLabel(session: BotSessionId, lang: AppLang): String = when (session) {
        BotSessionId.ASIA -> when (lang) {
            AppLang.TH -> "เอเชีย"
            AppLang.EN -> "Asia"
            AppLang.ZH -> "亚盘"
            AppLang.VI -> "Á"
            AppLang.ID -> "Asia"
        }
        BotSessionId.LONDON -> when (lang) {
            AppLang.TH -> "ลอนดอน"
            AppLang.EN -> "London"
            AppLang.ZH -> "欧盘"
            AppLang.VI -> "Âu"
            AppLang.ID -> "London"
        }
        BotSessionId.NY -> when (lang) {
            AppLang.TH -> "นิวยอร์ก"
            AppLang.EN -> "NY"
            AppLang.ZH -> "美盘"
            AppLang.VI -> "Mỹ"
            AppLang.ID -> "NY"
        }
    }

    fun bestTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ดีสุด"
        AppLang.EN -> "BEST"
        AppLang.ZH -> "最佳"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "TERBAIK"
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้ที่มีเวลาบันทึกเพื่อดู Win Rate และกำไรสุทธิแยกตามเซสชัน Asia / London / NY"
        AppLang.EN -> "Close timestamped paper trades to compare Asia / London / NY UTC session hit-rates."
        AppLang.ZH -> "平仓带时间戳的模拟单后，将对比亚盘/欧盘/美盘 UTC 时段表现。"
        AppLang.VI -> "Đóng lệnh có thời gian để so sánh hiệu suất phiên Á / Âu / Mỹ (UTC)."
        AppLang.ID -> "Tutup posisi bertanda waktu untuk membandingkan performa sesi Asia / London / NY (UTC)."
    }
}
