package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.round

private const val CONSIST_EPS = 1e-9
private const val DAY_MS = 86_400_000L

enum class ConsistencyGateStatus {
    PASS,
    WARN,
    BREACH,
    NO_PROFIT,
}

data class AutoBotConsistencySummary(
    val closedTrades: Int,
    val tradingDays: Int,
    val status: ConsistencyGateStatus,
    val bestDayKey: String?,
    val bestDayPnlUsd: Double,
    val overallNetPnlUsd: Double,
    val bestDaySharePct: Double?,
    val targetSharePct: Double,
    val extraProfitNeededUsd: Double,
    val payoutEligible: Boolean,
)

/**
 * Pure KMP prop-firm best-day consistency gate (<=30% pass / <=40% warn / >40% breach)
 * with exact parity to Web `journalMonthly.ts` and `riskConsistencyGate.ts`.
 * Zero JVM/Android date APIs; uses Howard Hinnant civil-from-days UTC math.
 */
object AutoBotConsistencyHelper {
    const val PASS_MAX_PCT = 30.0
    const val WARN_MAX_PCT = 40.0

    fun utcDayKey(epochMs: Long): String? {
        if (epochMs <= 0L) return null
        val z = (epochMs / DAY_MS) + 719468L
        val era = (if (z >= 0L) z else z - 146096L) / 146097L
        val doe = z - era * 146097L
        val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
        var y = yoe + era * 400L
        val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
        val mp = (5L * doy + 2L) / 153L
        val d = doy - (153L * mp + 2L) / 5L + 1L
        val m = mp + (if (mp < 10L) 3L else -9L)
        if (m <= 2L) y += 1L
        val ys = y.toString().padStart(4, '0')
        val ms = m.toString().padStart(2, '0')
        val ds = d.toString().padStart(2, '0')
        return "$ys-$ms-$ds"
    }

    fun evaluate(
        trades: List<ClosedTradeRecord>,
        targetSharePct: Double = PASS_MAX_PCT,
    ): AutoBotConsistencySummary {
        val cap = if (targetSharePct.isFinite() && targetSharePct > 0.0 && targetSharePct <= 100.0) {
            targetSharePct
        } else {
            PASS_MAX_PCT
        }

        val dayPnl = mutableMapOf<String, Double>()
        var closedCount = 0
        var overallNet = 0.0
        for (tr in trades) {
            if (!tr.netPnlUsd.isFinite()) continue
            val dayKey = utcDayKey(tr.closedAtMs) ?: continue
            dayPnl[dayKey] = (dayPnl[dayKey] ?: 0.0) + tr.netPnlUsd
            overallNet += tr.netPnlUsd
            closedCount++
        }

        var bestKey: String? = null
        var bestPnl = Double.NEGATIVE_INFINITY
        for ((day, pnl) in dayPnl) {
            if (pnl > bestPnl || (pnl == bestPnl && (bestKey == null || day < bestKey))) {
                bestKey = day
                bestPnl = pnl
            }
        }
        if (bestKey == null) bestPnl = 0.0

        val sharePct: Double?
        val status: ConsistencyGateStatus
        if (overallNet <= CONSIST_EPS || bestPnl <= CONSIST_EPS) {
            sharePct = null
            status = ConsistencyGateStatus.NO_PROFIT
        } else {
            sharePct = (bestPnl / overallNet) * 100.0
            status = when {
                sharePct <= cap + CONSIST_EPS -> ConsistencyGateStatus.PASS
                abs(cap - PASS_MAX_PCT) <= CONSIST_EPS && sharePct <= WARN_MAX_PCT + CONSIST_EPS -> ConsistencyGateStatus.WARN
                else -> ConsistencyGateStatus.BREACH
            }
        }

        val extraNeeded = if (bestPnl > CONSIST_EPS) {
            maxOf(0.0, (bestPnl / (cap / 100.0)) - overallNet)
        } else {
            0.0
        }

        return AutoBotConsistencySummary(
            closedTrades = closedCount,
            tradingDays = dayPnl.size,
            status = status,
            bestDayKey = bestKey,
            bestDayPnlUsd = bestPnl,
            overallNetPnlUsd = overallNet,
            bestDaySharePct = sharePct,
            targetSharePct = cap,
            extraProfitNeededUsd = extraNeeded,
            payoutEligible = status == ConsistencyGateStatus.PASS && closedCount > 0,
        )
    }

    fun formatSharePct(sharePct: Double?): String {
        if (sharePct == null || !sharePct.isFinite()) return "—"
        return "${round(sharePct * 10.0) / 10.0}%"
    }

    fun formatNeedMore(usd: Double): String {
        if (!usd.isFinite() || usd <= CONSIST_EPS) return "$0"
        return "+$${ceil(usd).toLong()}"
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "เกณฑ์ความสม่ำเสมอ (≤30%)"
        AppLang.EN -> "Consistency Gate (≤30%)"
        AppLang.ZH -> "一致性规则 (≤30%)"
        AppLang.VI -> "Quy tắc nhất quán (≤30%)"
        AppLang.ID -> "Aturan Konsistensi (≤30%)"
    }

    fun statusLabel(status: ConsistencyGateStatus, lang: AppLang): String = when (status) {
        ConsistencyGateStatus.PASS -> when (lang) {
            AppLang.TH -> "ผ่าน"
            AppLang.EN -> "PASS"
            AppLang.ZH -> "通过"
            AppLang.VI -> "ĐẠT"
            AppLang.ID -> "LULUS"
        }
        ConsistencyGateStatus.WARN -> when (lang) {
            AppLang.TH -> "เตือน"
            AppLang.EN -> "WARN"
            AppLang.ZH -> "预警"
            AppLang.VI -> "CẢNH BÁO"
            AppLang.ID -> "WASPADA"
        }
        ConsistencyGateStatus.BREACH -> when (lang) {
            AppLang.TH -> "เกินเกณฑ์"
            AppLang.EN -> "BREACH"
            AppLang.ZH -> "违规"
            AppLang.VI -> "VƯỢT"
            AppLang.ID -> "LEWAT"
        }
        ConsistencyGateStatus.NO_PROFIT -> when (lang) {
            AppLang.TH -> "ยังไม่กำไร"
            AppLang.EN -> "N/A"
            AppLang.ZH -> "未盈利"
            AppLang.VI -> "CHƯA LÃI"
            AppLang.ID -> "BELUM"
        }
    }

    fun footerHint(summary: AutoBotConsistencySummary, lang: AppLang): String = when {
        summary.closedTrades == 0 -> when (lang) {
            AppLang.TH -> "ปิดไม้ที่มีเวลาบันทึกเพื่อประเมินสัดส่วนวันดีที่สุดตามเกณฑ์ prop-firm"
            AppLang.EN -> "Close timestamped trades to track prop-firm best-day profit share."
            AppLang.ZH -> "平仓带时间戳交易以跟踪自营规则单日最高盈利占比。"
            AppLang.VI -> "Đóng lệnh có thời gian để theo dõi tỷ trọng ngày lãi cao nhất."
            AppLang.ID -> "Tutup posisi bertanda waktu untuk memantau porsi profit hari terbaik."
        }
        summary.payoutEligible -> when (lang) {
            AppLang.TH -> "ผ่านเกณฑ์ความสม่ำเสมอ พร้อมขอเบิก"
            AppLang.EN -> "Consistent across days · Payout ready"
            AppLang.ZH -> "多日表现稳定 · 可申请出金"
            AppLang.VI -> "Nhất quán qua các ngày · Sẵn sàng rút"
            AppLang.ID -> "Konsisten · Siap payout"
        }
        summary.extraProfitNeededUsd > CONSIST_EPS -> {
            val need = formatNeedMore(summary.extraProfitNeededUsd)
            when (lang) {
                AppLang.TH -> "ต้องทำกำไรเพิ่ม $need เพื่อลดสัดส่วนวันดีสุด"
                AppLang.EN -> "Need $need more profit to dilute peak day"
                AppLang.ZH -> "需再盈利 $need 以稀释峰值日占比"
                AppLang.VI -> "Cần thêm $need lãi để giảm tỷ trọng ngày đỉnh"
                AppLang.ID -> "Perlu profit tambahan $need untuk melonggarkan hari puncak"
            }
        }
        else -> when (lang) {
            AppLang.TH -> "ต้องมีกำไรสุทธิเป็นบวก"
            AppLang.EN -> "Need positive realized profit"
            AppLang.ZH -> "需实现正净盈利"
            AppLang.VI -> "Cần lợi nhuận ròng dương"
            AppLang.ID -> "Perlu profit terealisasi positif"
        }
    }
}
