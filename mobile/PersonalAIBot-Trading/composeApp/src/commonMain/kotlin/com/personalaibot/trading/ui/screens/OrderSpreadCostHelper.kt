package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.math.pow
import kotlin.math.round

enum class SpreadCostTier {
    LOW,
    MODERATE,
    HIGH,
}

data class OrderSpreadCostEstimate(
    val notionalUsd: Double,
    val spreadBps: Double?,
    val feeBps: Double,
    val totalCostBps: Double,
    val spreadCostUsd: Double,
    val roundTripFeeUsd: Double,
    val totalCostUsd: Double,
    val breakEvenMovePct: Double,
    val costToTpPct: Double?,
    val hasLiveSpread: Boolean,
    val tier: SpreadCostTier,
)

/**
 * Pure KMP helper estimating round-trip bid/ask spread + taker fee dollar cost,
 * break-even price move %, and optional TP-drag % for QuickTradeTicketDialog.
 * Reuses [OrderChecklistHelper.computeSpreadBps] and [BreakEvenHelper.TAKER_FEE_RATE].
 */
object OrderSpreadCostHelper {

    fun estimate(
        notionalUsd: Double,
        bid: Double?,
        ask: Double?,
        feeRate: Double = BreakEvenHelper.TAKER_FEE_RATE,
        tpPct: Double? = null,
    ): OrderSpreadCostEstimate? {
        if (!notionalUsd.isFinite() || notionalUsd <= 0.0) return null
        val safeFee = if (feeRate.isFinite() && feeRate in 0.0..0.05) {
            feeRate
        } else {
            BreakEvenHelper.TAKER_FEE_RATE
        }
        val spreadBps = OrderChecklistHelper.computeSpreadBps(bid, ask)
        val feeBps = safeFee * 2.0 * 10_000.0
        val totalCostBps = feeBps + (spreadBps ?: 0.0)
        val roundTripFeeUsd = notionalUsd * safeFee * 2.0
        val spreadCostUsd = if (spreadBps != null) notionalUsd * (spreadBps / 10_000.0) else 0.0
        val totalCostUsd = roundTripFeeUsd + spreadCostUsd
        val breakEvenMovePct = totalCostBps / 100.0
        val costToTpPct = if (tpPct != null && tpPct.isFinite() && tpPct > 0.0) {
            (breakEvenMovePct / tpPct) * 100.0
        } else {
            null
        }
        val tier = when {
            totalCostBps >= 25.0 || (costToTpPct != null && costToTpPct >= 25.0) -> SpreadCostTier.HIGH
            totalCostBps >= 14.0 || (costToTpPct != null && costToTpPct >= 12.0) -> SpreadCostTier.MODERATE
            else -> SpreadCostTier.LOW
        }
        return OrderSpreadCostEstimate(
            notionalUsd = notionalUsd,
            spreadBps = spreadBps,
            feeBps = feeBps,
            totalCostBps = totalCostBps,
            spreadCostUsd = spreadCostUsd,
            roundTripFeeUsd = roundTripFeeUsd,
            totalCostUsd = totalCostUsd,
            breakEvenMovePct = breakEvenMovePct,
            costToTpPct = costToTpPct,
            hasLiveSpread = spreadBps != null,
            tier = tier,
        )
    }

    fun formatFixed(value: Double, decimals: Int): String {
        val safe = if (value.isFinite() && value > 0.0) value else 0.0
        val d = decimals.coerceIn(0, 6)
        if (d == 0) return round(safe).toLong().toString()
        val factor = 10.0.pow(d)
        val factorLong = factor.toLong()
        val scaled = round(safe * factor).toLong()
        val whole = scaled / factorLong
        val frac = (scaled % factorLong).toString().padStart(d, '0')
        return "$whole.$frac"
    }

    fun headerLabel(est: OrderSpreadCostEstimate, lang: AppLang): String {
        val total = formatFixed(est.totalCostUsd, 2)
        val bps = formatFixed(est.totalCostBps, 1)
        return when (lang) {
            AppLang.TH -> "ต้นทุนไป-กลับ ~\$$total (${bps}bp)"
            AppLang.EN -> "RT Cost ~\$$total (${bps}bp)"
            AppLang.ZH -> "往返成本 ~\$$total (${bps}bp)"
            AppLang.VI -> "Phí 2 chiều ~\$$total (${bps}bp)"
            AppLang.ID -> "Biaya PP ~\$$total (${bps}bp)"
        }
    }

    fun tierBadge(est: OrderSpreadCostEstimate, lang: AppLang): String = when (est.tier) {
        SpreadCostTier.LOW -> when (lang) {
            AppLang.TH -> "ต่ำ"
            AppLang.EN -> "LOW"
            AppLang.ZH -> "低"
            AppLang.VI -> "THẤP"
            AppLang.ID -> "RENDAH"
        }
        SpreadCostTier.MODERATE -> when (lang) {
            AppLang.TH -> "กลาง"
            AppLang.EN -> "MID"
            AppLang.ZH -> "中"
            AppLang.VI -> "VỪA"
            AppLang.ID -> "SEDANG"
        }
        SpreadCostTier.HIGH -> when (lang) {
            AppLang.TH -> "สูง"
            AppLang.EN -> "HIGH"
            AppLang.ZH -> "高"
            AppLang.VI -> "CAO"
            AppLang.ID -> "TINGGI"
        }
    }

    fun detailLabel(est: OrderSpreadCostEstimate, lang: AppLang): String {
        val feeUsd = "$${formatFixed(est.roundTripFeeUsd, 2)}"
        val bePct = formatFixed(est.breakEvenMovePct, 2)
        val tpPart = est.costToTpPct?.let { pct ->
            val p = formatFixed(pct, 0)
            when (lang) {
                AppLang.TH -> " · กิน TP $p%"
                AppLang.EN -> " · $p% of TP"
                AppLang.ZH -> " · 占TP $p%"
                AppLang.VI -> " · $p% TP"
                AppLang.ID -> " · $p% TP"
            }
        } ?: ""

        return if (est.hasLiveSpread && est.spreadBps != null) {
            val spdUsd = "$${formatFixed(est.spreadCostUsd, 2)}"
            when (lang) {
                AppLang.TH -> "สเปรด $spdUsd · ฟี $feeUsd · คุ้มทุน +$bePct%$tpPart"
                AppLang.EN -> "Spd $spdUsd · Fee $feeUsd · BE +$bePct%$tpPart"
                AppLang.ZH -> "点差 $spdUsd · 费 $feeUsd · 保本 +$bePct%$tpPart"
                AppLang.VI -> "Spread $spdUsd · Phí $feeUsd · Hòa +$bePct%$tpPart"
                AppLang.ID -> "Spread $spdUsd · Biaya $feeUsd · BE +$bePct%$tpPart"
            }
        } else {
            when (lang) {
                AppLang.TH -> "เฉพาะค่าธรรมเนียม $feeUsd (ไม่มี bid/ask) · คุ้มทุน +$bePct%$tpPart"
                AppLang.EN -> "Fee-only $feeUsd (no bid/ask) · BE +$bePct%$tpPart"
                AppLang.ZH -> "仅手续费 $feeUsd (无买卖价) · 保本 +$bePct%$tpPart"
                AppLang.VI -> "Chỉ phí $feeUsd (thiếu bid/ask) · Hòa +$bePct%$tpPart"
                AppLang.ID -> "Biaya saja $feeUsd (tanpa bid/ask) · BE +$bePct%$tpPart"
            }
        }
    }
}
