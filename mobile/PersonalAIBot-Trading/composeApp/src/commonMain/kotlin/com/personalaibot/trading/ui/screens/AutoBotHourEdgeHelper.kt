package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

private const val HOUR_EDGE_EPS = 1e-9

enum class UtcHourBlock(val hoursLabel: String) {
    H00_05("00–05"),
    H06_11("06–11"),
    H12_17("12–17"),
    H18_23("18–23"),
}

data class HourEdgeBucket(
    val block: UtcHourBlock,
    val trades: Int,
    val wins: Int,
    val losses: Int,
    val winRatePct: Double?,
    val netPnlUsd: Double,
)

data class AutoBotHourEdgeSummary(
    val validTrades: Int,
    val buckets: List<HourEdgeBucket>,
    val bestBlock: UtcHourBlock?,
    val worstBlock: UtcHourBlock?,
    val maxAbsPnlUsd: Double,
)

/**
 * Pure KMP 4-block UTC hourly edge-window guard for `QuantAiScreen` Auto-Bot tab.
 * Reuses [AutoBotSessionHelper.utcHourOf] and [AutoBotSessionHelper.formatSignedUsd];
 * zero new fields added to `Strings`.
 */
object AutoBotHourEdgeHelper {

    fun classifyBlock(epochMs: Long): UtcHourBlock? {
        val hour = AutoBotSessionHelper.utcHourOf(epochMs) ?: return null
        return when {
            hour < 6 -> UtcHourBlock.H00_05
            hour < 12 -> UtcHourBlock.H06_11
            hour < 18 -> UtcHourBlock.H12_17
            else -> UtcHourBlock.H18_23
        }
    }

    fun summarize(trades: List<ClosedTradeRecord>): AutoBotHourEdgeSummary {
        val groups = mutableMapOf<UtcHourBlock, MutableList<ClosedTradeRecord>>(
            UtcHourBlock.H00_05 to mutableListOf(),
            UtcHourBlock.H06_11 to mutableListOf(),
            UtcHourBlock.H12_17 to mutableListOf(),
            UtcHourBlock.H18_23 to mutableListOf(),
        )
        var validCount = 0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val block = classifyBlock(tr.closedAtMs) ?: continue
            groups.getValue(block) += tr
            validCount++
        }

        val buckets = UtcHourBlock.entries.map { block ->
            val list = groups.getValue(block)
            if (list.isEmpty()) {
                HourEdgeBucket(
                    block = block,
                    trades = 0,
                    wins = 0,
                    losses = 0,
                    winRatePct = null,
                    netPnlUsd = 0.0,
                )
            } else {
                var wins = 0
                var losses = 0
                var net = 0.0
                for (tr in list) {
                    net += tr.netPnlUsd
                    when {
                        tr.netPnlUsd > HOUR_EDGE_EPS -> wins++
                        tr.netPnlUsd < -HOUR_EDGE_EPS -> losses++
                    }
                }
                HourEdgeBucket(
                    block = block,
                    trades = list.size,
                    wins = wins,
                    losses = losses,
                    winRatePct = (wins.toDouble() / list.size.toDouble()) * 100.0,
                    netPnlUsd = net,
                )
            }
        }

        val bestBucket = buckets
            .filter { it.trades > 0 && it.netPnlUsd > HOUR_EDGE_EPS }
            .maxByOrNull { it.netPnlUsd }
        val worstBucket = buckets
            .filter { it.trades > 0 && it.netPnlUsd < -HOUR_EDGE_EPS && it.block != bestBucket?.block }
            .minByOrNull { it.netPnlUsd }
        val maxAbs = buckets.maxOfOrNull { abs(it.netPnlUsd) } ?: 0.0

        return AutoBotHourEdgeSummary(
            validTrades = validCount,
            buckets = buckets,
            bestBlock = bestBucket?.block,
            worstBlock = worstBucket?.block,
            maxAbsPnlUsd = maxAbs,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ช่วงเวลา UTC ที่ได้เปรียบ"
        AppLang.EN -> "UTC Edge-Window Guard"
        AppLang.ZH -> "UTC 优势时段守卫"
        AppLang.VI -> "Cửa sổ giờ UTC tối ưu"
        AppLang.ID -> "Penjaga Jam Tepi UTC"
    }

    fun bestTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เด่น"
        AppLang.EN -> "BEST"
        AppLang.ZH -> "最佳"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "UNGGUL"
    }

    fun worstTag(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เลี่ยง"
        AppLang.EN -> "AVOID"
        AppLang.ZH -> "回避"
        AppLang.VI -> "TRÁNH"
        AppLang.ID -> "HINDARI"
    }

    fun emptyHint(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ปิดไม้ที่มีเวลาบันทึกเพื่อเทียบ 4 บล็อก UTC (00-05 / 06-11 / 12-17 / 18-23)"
        AppLang.EN -> "Close timestamped trades to rank four 6h UTC blocks (00-05 / 06-11 / 12-17 / 18-23)."
        AppLang.ZH -> "平仓带时间戳交易后，将对比 4 个 UTC 6小时时段 (00-05 / 06-11 / 12-17 / 18-23)。"
        AppLang.VI -> "Đóng lệnh có thời gian để xếp hạng 4 khung 6 giờ UTC (00-05 / 06-11 / 12-17 / 18-23)."
        AppLang.ID -> "Tutup transaksi bertanda waktu untuk memeringkat 4 blok 6 jam UTC (00-05 / 06-11 / 12-17 / 18-23)."
    }
}
