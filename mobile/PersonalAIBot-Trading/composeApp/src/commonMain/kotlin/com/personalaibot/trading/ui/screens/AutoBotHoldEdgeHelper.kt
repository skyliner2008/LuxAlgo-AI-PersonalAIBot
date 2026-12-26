package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord

private const val HOLD_EDGE_EPS = 1e-9
private const val MS_15M = 15L * 60_000L
private const val MS_2H = 2L * 3_600_000L
private const val MS_1D = 24L * 3_600_000L
private val POS_ID_EPOCH_REGEX = Regex("^pos-(\\d{12,15})-\\d+$")

enum class AutoBotHoldBucket {
    SCALP,
    INTRADAY,
    SWING,
    POSITION,
}

data class HoldEdgeRow(
    val bucket: AutoBotHoldBucket,
    val trades: Int,
    val wins: Int,
    val winRatePct: Double,
    val netPnlUsd: Double,
)

data class AutoBotHoldEdgeSummary(
    val validTrades: Int,
    val skippedTrades: Int,
    val rows: List<HoldEdgeRow>,
    val bestBucket: AutoBotHoldBucket?,
    val weakBucket: AutoBotHoldBucket?,
)

/**
 * Pure KMP time-in-trade holding-duration edge analyzer for `QuantAiScreen` Auto-Bot view.
 * Uses [ClosedTradeRecord.openedAtMs] when positive, or safely falls back to the real creation
 * epoch embedded in `pos-<epochMs>-<n>` IDs for legacy records. Never fabricates durations;
 * reuses [AutoBotSessionHelper.formatSignedUsd] with zero new fields added to `Strings`.
 */
object AutoBotHoldEdgeHelper {

    internal fun resolveOpenedAtMs(trade: ClosedTradeRecord): Long? {
        if (trade.openedAtMs > 0L) return trade.openedAtMs
        val match = POS_ID_EPOCH_REGEX.matchEntire(trade.id.trim()) ?: return null
        return match.groupValues[1].toLongOrNull()?.takeIf { it > 0L }
    }

    internal fun classifyDuration(holdMs: Long): AutoBotHoldBucket = when {
        holdMs < MS_15M -> AutoBotHoldBucket.SCALP
        holdMs < MS_2H -> AutoBotHoldBucket.INTRADAY
        holdMs < MS_1D -> AutoBotHoldBucket.SWING
        else -> AutoBotHoldBucket.POSITION
    }

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotHoldEdgeSummary {
        class Acc(var trades: Int = 0, var wins: Int = 0, var net: Double = 0.0)

        val buckets = LinkedHashMap<AutoBotHoldBucket, Acc>()
        var validTrades = 0
        var skippedTrades = 0

        for (tr in trades) {
            val openMs = resolveOpenedAtMs(tr)
            if (
                !tr.netPnlUsd.isFinite() ||
                openMs == null ||
                tr.closedAtMs <= openMs
            ) {
                skippedTrades++
                continue
            }
            val bucket = classifyDuration(tr.closedAtMs - openMs)
            val acc = buckets.getOrPut(bucket) { Acc() }
            acc.trades++
            acc.net += tr.netPnlUsd
            if (tr.netPnlUsd > HOLD_EDGE_EPS) acc.wins++
            validTrades++
        }

        if (validTrades == 0) {
            return AutoBotHoldEdgeSummary(
                validTrades = 0,
                skippedTrades = skippedTrades,
                rows = emptyList(),
                bestBucket = null,
                weakBucket = null,
            )
        }

        val rows = AutoBotHoldBucket.entries.mapNotNull { b ->
            val acc = buckets[b] ?: return@mapNotNull null
            HoldEdgeRow(
                bucket = b,
                trades = acc.trades,
                wins = acc.wins,
                winRatePct = (acc.wins.toDouble() / acc.trades.toDouble()) * 100.0,
                netPnlUsd = acc.net,
            )
        }

        val best = rows
            .filter { it.netPnlUsd > HOLD_EDGE_EPS }
            .maxByOrNull { it.netPnlUsd }
            ?.bucket
        val weak = rows
            .filter { it.netPnlUsd < -HOLD_EDGE_EPS && it.bucket != best }
            .minByOrNull { it.netPnlUsd }
            ?.bucket

        return AutoBotHoldEdgeSummary(
            validTrades = validTrades,
            skippedTrades = skippedTrades,
            rows = rows,
            bestBucket = best,
            weakBucket = weak,
        )
    }

    fun bucketLabel(bucket: AutoBotHoldBucket, lang: AppLang): String = when (bucket) {
        AutoBotHoldBucket.SCALP -> when (lang) {
            AppLang.TH -> "สั้น <15น."
            AppLang.EN -> "<15m Scalp"
            AppLang.ZH -> "超短 <15分"
            AppLang.VI -> "<15p Lướt"
            AppLang.ID -> "<15m Kilat"
        }
        AutoBotHoldBucket.INTRADAY -> when (lang) {
            AppLang.TH -> "15น.-2ชม."
            AppLang.EN -> "15m-2h Intra"
            AppLang.ZH -> "15分-2时"
            AppLang.VI -> "15p-2g Ngày"
            AppLang.ID -> "15m-2j Intra"
        }
        AutoBotHoldBucket.SWING -> when (lang) {
            AppLang.TH -> "2ชม.-1วัน"
            AppLang.EN -> "2h-1d Swing"
            AppLang.ZH -> "2时-1天"
            AppLang.VI -> "2g-1n Swing"
            AppLang.ID -> "2j-1h Swing"
        }
        AutoBotHoldBucket.POSITION -> when (lang) {
            AppLang.TH -> "≥1วัน ยาว"
            AppLang.EN -> "1d+ Hold"
            AppLang.ZH -> "≥1天 长线"
            AppLang.VI -> "≥1n Dài"
            AppLang.ID -> "≥1h Posisi"
        }
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ผลงานตามระยะเวลาถือ"
        AppLang.EN -> "Hold-Duration Edge"
        AppLang.ZH -> "持仓时长收益"
        AppLang.VI -> "Hiệu suất theo thời gian giữ"
        AppLang.ID -> "Kinerja Durasi Tahan"
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดดีลที่มีเวลาเปิด–ปิดเพื่อวิเคราะห์ช่วงถือที่ได้เปรียบ"
        AppLang.EN -> "Close trades with open/close timestamps to measure holding-time edge"
        AppLang.ZH -> "平仓后将统计不同持仓时长的胜率与盈亏"
        AppLang.VI -> "Đóng lệnh có mốc mở/đóng để đo lợi thế thời gian giữ"
        AppLang.ID -> "Tutup posisi dengan waktu buka/tutup untuk mengukur durasi ideal"
    }

    fun bestTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เด่น"
        AppLang.EN -> "BEST"
        AppLang.ZH -> "最佳"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "TERBAIK"
    }

    fun weakTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "อ่อน"
        AppLang.EN -> "WEAK"
        AppLang.ZH -> "偏弱"
        AppLang.VI -> "YẾU"
        AppLang.ID -> "LEMAH"
    }
}
