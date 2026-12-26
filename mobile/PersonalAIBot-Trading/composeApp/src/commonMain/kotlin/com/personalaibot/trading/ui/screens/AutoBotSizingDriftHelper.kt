package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.sqrt

enum class SizingDriftTier {
    INSUFFICIENT,
    CONSISTENT,
    DRIFT,
    ERRATIC,
}

data class AutoBotSizingDriftSummary(
    val sampleCount: Int,
    val avgNotionalUsd: Double,
    val minNotionalUsd: Double,
    val maxNotionalUsd: Double,
    val latestNotionalUsd: Double,
    val maxMinRatio: Double,
    val cvPct: Double,
    val isLatestSpike: Boolean,
    val tier: SizingDriftTier,
)

/**
 * Pure KMP trade-size consistency & revenge-sizing drift guard for `QuantAutoBotView`.
 * Measures notional variance (`quantity * entryPrice` CV% and `max/min` ratio) across
 * recent closed trades (`CONSISTENT / DRIFT / ERRATIC`).
 * Reuses `OrderSpreadCostHelper.formatFixed`; zero new fields added to `Strings`.
 */
object AutoBotSizingDriftHelper {
    const val MIN_TRADES = 3
    const val CONSISTENT_MAX_CV_PCT = 25.0
    const val ERRATIC_MIN_CV_PCT = 60.0
    const val DRIFT_MIN_RATIO = 2.0
    const val ERRATIC_MIN_RATIO = 3.0
    const val SPIKE_MULT = 1.5

    fun analyze(trades: List<ClosedTradeRecord>): AutoBotSizingDriftSummary {
        val valid = trades.mapNotNull { tr ->
            val q = abs(tr.quantity)
            val px = tr.entryPrice
            if (!q.isFinite() || !px.isFinite() || q <= 0.0 || px <= 0.0) return@mapNotNull null
            val notional = q * px
            if (!notional.isFinite() || notional <= 0.0) return@mapNotNull null
            tr.closedAtMs to notional
        }

        if (valid.size < MIN_TRADES) {
            val avg = if (valid.isEmpty()) 0.0 else valid.map { it.second }.average()
            val minN = valid.minOfOrNull { it.second } ?: 0.0
            val maxN = valid.maxOfOrNull { it.second } ?: 0.0
            val latest = if (valid.isEmpty()) 0.0 else valid.last().second
            return AutoBotSizingDriftSummary(
                sampleCount = valid.size,
                avgNotionalUsd = avg,
                minNotionalUsd = minN,
                maxNotionalUsd = maxN,
                latestNotionalUsd = latest,
                maxMinRatio = if (minN > 1e-9) maxN / minN else 0.0,
                cvPct = 0.0,
                isLatestSpike = false,
                tier = SizingDriftTier.INSUFFICIENT,
            )
        }

        val notionals = valid.map { it.second }
        val avg = notionals.average()
        val minN = notionals.minOrNull() ?: avg
        val maxN = notionals.maxOrNull() ?: avg
        val hasTimestamps = valid.any { it.first > 0L }
        val latest = if (hasTimestamps) valid.maxByOrNull { it.first }!!.second else valid.last().second

        val variance = notionals.map { (it - avg) * (it - avg) }.average()
        val stdDev = sqrt(variance.coerceAtLeast(0.0))
        val cvPct = if (avg > 1e-9) (stdDev / avg) * 100.0 else 0.0
        val maxMinRatio = if (minN > 1e-9) maxN / minN else 0.0
        val isLatestSpike = avg > 1e-9 && latest >= avg * SPIKE_MULT

        val tier = when {
            cvPct >= ERRATIC_MIN_CV_PCT || maxMinRatio >= ERRATIC_MIN_RATIO -> SizingDriftTier.ERRATIC
            cvPct > CONSISTENT_MAX_CV_PCT || maxMinRatio >= DRIFT_MIN_RATIO -> SizingDriftTier.DRIFT
            else -> SizingDriftTier.CONSISTENT
        }

        return AutoBotSizingDriftSummary(
            sampleCount = valid.size,
            avgNotionalUsd = avg,
            minNotionalUsd = minN,
            maxNotionalUsd = maxN,
            latestNotionalUsd = latest,
            maxMinRatio = maxMinRatio,
            cvPct = cvPct,
            isLatestSpike = isLatestSpike,
            tier = tier,
        )
    }

    fun formatCompactUsd(value: Double): String {
        if (!value.isFinite() || value <= 0.0) return "$0"
        return if (value >= 1_000.0) {
            "$${OrderSpreadCostHelper.formatFixed(value / 1_000.0, 1)}K"
        } else {
            "$${OrderSpreadCostHelper.formatFixed(value, 0)}"
        }
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ความสม่ำเสมอขนาดไม้"
        AppLang.EN -> "Sizing Consistency Guard"
        AppLang.ZH -> "仓位一致性监控"
        AppLang.VI -> "Kiểm soát cỡ lệnh"
        AppLang.ID -> "Konsistensi Ukuran Lot"
    }

    fun tierBadge(tier: SizingDriftTier, lang: AppLang): String = when (tier) {
        SizingDriftTier.CONSISTENT -> when (lang) {
            AppLang.TH -> "สม่ำเสมอ"
            AppLang.EN -> "CONSISTENT"
            AppLang.ZH -> "稳定"
            AppLang.VI -> "ỔN ĐỊNH"
            AppLang.ID -> "KONSISTEN"
        }
        SizingDriftTier.DRIFT -> when (lang) {
            AppLang.TH -> "เริ่มแกว่ง"
            AppLang.EN -> "DRIFT"
            AppLang.ZH -> "偏移"
            AppLang.VI -> "LỆCH CỠ"
            AppLang.ID -> "BERGESER"
        }
        SizingDriftTier.ERRATIC -> when (lang) {
            AppLang.TH -> "แกว่งหนัก"
            AppLang.EN -> "ERRATIC"
            AppLang.ZH -> "失控"
            AppLang.VI -> "LOẠN CỠ"
            AppLang.ID -> "TIDAK STABIL"
        }
        SizingDriftTier.INSUFFICIENT -> when (lang) {
            AppLang.TH -> "รอข้อมูล"
            AppLang.EN -> "NEED DATA"
            AppLang.ZH -> "样本不足"
            AppLang.VI -> "THIẾU MẪU"
            AppLang.ID -> "DATA KURANG"
        }
    }

    fun cvLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "CV ขนาด"
        AppLang.EN -> "Size CV"
        AppLang.ZH -> "离散度"
        AppLang.VI -> "Biến thiên"
        AppLang.ID -> "CV Ukuran"
    }

    fun ratioLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สูงสุด/ต่ำสุด"
        AppLang.EN -> "Max / Min"
        AppLang.ZH -> "最大/最小"
        AppLang.VI -> "Max / Min"
        AppLang.ID -> "Maks / Min"
    }

    fun latestLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ไม้ล่าสุด"
        AppLang.EN -> "Latest Size"
        AppLang.ZH -> "最新仓位"
        AppLang.VI -> "Lệnh mới"
        AppLang.ID -> "Ukuran Akhir"
    }
}
