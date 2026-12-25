package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.math.round

enum class CheckStatus {
    PASS,
    WARN,
    UNKNOWN,
}

enum class OrderCheckKind {
    SESSION,
    SPREAD,
    VOLATILITY,
    RR,
}

data class OrderChecklistItem(
    val kind: OrderCheckKind,
    val status: CheckStatus,
    val detail: String,
)

data class OrderChecklistSummary(
    val items: List<OrderChecklistItem>,
    val passCount: Int,
    val warnCount: Int,
    val ready: Boolean,
)

/**
 * Pure KMP pre-trade checklist evaluating session open status, live bid/ask spread bps,
 * volatility regime, and R:R bracket quality for QuickTradeTicketDialog.
 */
object OrderChecklistHelper {

    fun computeSpreadBps(bid: Double?, ask: Double?): Double? {
        if (bid == null || ask == null) return null
        if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return null
        val mid = (bid + ask) / 2.0
        if (mid <= 0.0) return null
        return ((ask - bid) / mid) * 10_000.0
    }

    private fun spreadThresholdBps(assetClass: String): Double = when (assetClass.trim().lowercase()) {
        "forex" -> 3.0
        "crypto" -> 10.0
        else -> 15.0
    }

    private fun formatOneDecimal(value: Double): String {
        if (!value.isFinite()) return "0.0"
        val tenths = round(value * 10.0).toLong()
        return "${tenths / 10L}.${tenths % 10L}"
    }

    fun evaluate(
        session: MarketSessionKind,
        bid: Double?,
        ask: Double?,
        assetClass: String,
        volRegime: VolatilityRegime,
        rrQuality: RrQuality,
        rrRatio: Double?,
    ): OrderChecklistSummary {
        val sessionItem = when (session) {
            MarketSessionKind.CRYPTO_24_7,
            MarketSessionKind.FOREX_OPEN,
            MarketSessionKind.US_OPEN,
            MarketSessionKind.SET_OPEN,
            -> OrderChecklistItem(OrderCheckKind.SESSION, CheckStatus.PASS, "OPEN")
            MarketSessionKind.US_EXTENDED ->
                OrderChecklistItem(OrderCheckKind.SESSION, CheckStatus.WARN, "EXT")
            MarketSessionKind.FOREX_CLOSED,
            MarketSessionKind.US_CLOSED,
            MarketSessionKind.SET_CLOSED,
            -> OrderChecklistItem(OrderCheckKind.SESSION, CheckStatus.WARN, "CLOSED")
        }

        val spreadBps = computeSpreadBps(bid, ask)
        val spreadItem = if (spreadBps == null) {
            OrderChecklistItem(OrderCheckKind.SPREAD, CheckStatus.UNKNOWN, "—")
        } else {
            val maxOk = spreadThresholdBps(assetClass)
            val status = if (spreadBps <= maxOk) CheckStatus.PASS else CheckStatus.WARN
            OrderChecklistItem(OrderCheckKind.SPREAD, status, "${formatOneDecimal(spreadBps)}bp")
        }

        val volItem = when (volRegime) {
            VolatilityRegime.CALM, VolatilityRegime.NORMAL ->
                OrderChecklistItem(OrderCheckKind.VOLATILITY, CheckStatus.PASS, volRegime.name)
            VolatilityRegime.EXPANDING ->
                OrderChecklistItem(OrderCheckKind.VOLATILITY, CheckStatus.WARN, "EXP")
            VolatilityRegime.SPIKE ->
                OrderChecklistItem(OrderCheckKind.VOLATILITY, CheckStatus.WARN, "SPIKE")
            VolatilityRegime.UNKNOWN ->
                OrderChecklistItem(OrderCheckKind.VOLATILITY, CheckStatus.UNKNOWN, "—")
        }

        val rrText = ChartRrHelper.formatRrLabel(rrRatio)
        val rrItem = when (rrQuality) {
            RrQuality.STRONG, RrQuality.BALANCED ->
                OrderChecklistItem(OrderCheckKind.RR, CheckStatus.PASS, rrText)
            RrQuality.POOR, RrQuality.INVALID ->
                OrderChecklistItem(OrderCheckKind.RR, CheckStatus.WARN, rrText)
        }

        val items = listOf(sessionItem, spreadItem, volItem, rrItem)
        val passCount = items.count { it.status == CheckStatus.PASS }
        val warnCount = items.count { it.status == CheckStatus.WARN }
        return OrderChecklistSummary(
            items = items,
            passCount = passCount,
            warnCount = warnCount,
            ready = warnCount == 0,
        )
    }

    fun pillLabel(item: OrderChecklistItem, lang: AppLang): String {
        val icon = when (item.status) {
            CheckStatus.PASS -> "✓"
            CheckStatus.WARN -> "!"
            CheckStatus.UNKNOWN -> "·"
        }
        val name = when (item.kind) {
            OrderCheckKind.SESSION -> when (lang) {
                AppLang.TH -> "ตลาด"
                AppLang.EN -> "Sess"
                AppLang.ZH -> "时段"
                AppLang.VI -> "Phiên"
                AppLang.ID -> "Sesi"
            }
            OrderCheckKind.SPREAD -> when (lang) {
                AppLang.TH -> "สเปรด"
                AppLang.EN -> "Spd"
                AppLang.ZH -> "点差"
                AppLang.VI -> "Spd"
                AppLang.ID -> "Spd"
            }
            OrderCheckKind.VOLATILITY -> when (lang) {
                AppLang.TH -> "ผันผวน"
                AppLang.EN -> "Vol"
                AppLang.ZH -> "波动"
                AppLang.VI -> "Biến"
                AppLang.ID -> "Vol"
            }
            OrderCheckKind.RR -> "R:R"
        }
        val detail = when (item.kind) {
            OrderCheckKind.SESSION -> when (item.detail) {
                "OPEN" -> when (lang) {
                    AppLang.TH -> "เปิด"
                    AppLang.EN -> "Open"
                    AppLang.ZH -> "开"
                    AppLang.VI -> "Mở"
                    AppLang.ID -> "Buka"
                }
                "EXT" -> when (lang) {
                    AppLang.TH -> "นอกเวลา"
                    AppLang.EN -> "Ext"
                    AppLang.ZH -> "盘前/后"
                    AppLang.VI -> "Ngoài"
                    AppLang.ID -> "Ext"
                }
                else -> when (lang) {
                    AppLang.TH -> "ปิด"
                    AppLang.EN -> "Closed"
                    AppLang.ZH -> "休市"
                    AppLang.VI -> "Đóng"
                    AppLang.ID -> "Tutup"
                }
            }
            OrderCheckKind.VOLATILITY -> when (item.detail) {
                "CALM" -> ChartVolatilityHelper.regimeLabel(VolatilityRegime.CALM, lang)
                "NORMAL" -> ChartVolatilityHelper.regimeLabel(VolatilityRegime.NORMAL, lang)
                "EXP" -> ChartVolatilityHelper.regimeLabel(VolatilityRegime.EXPANDING, lang)
                "SPIKE" -> ChartVolatilityHelper.regimeLabel(VolatilityRegime.SPIKE, lang)
                else -> "—"
            }
            else -> item.detail
        }
        return "$icon $name: $detail"
    }

    fun headerLabel(summary: OrderChecklistSummary, lang: AppLang): String = when (lang) {
        AppLang.TH -> "เช็กลิสต์ก่อนเทรด (${summary.passCount}/4)"
        AppLang.EN -> "Pre-Trade Checklist (${summary.passCount}/4)"
        AppLang.ZH -> "下单前检查 (${summary.passCount}/4)"
        AppLang.VI -> "Kiểm tra trước lệnh (${summary.passCount}/4)"
        AppLang.ID -> "Cek Pra-Order (${summary.passCount}/4)"
    }
}
