package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs

enum class CooldownSeverity {
    CLEAR,
    WARN,
    COOLDOWN,
}

data class CooldownBreakerSummary(
    val consecutiveLosses: Int,
    val streakLossUsd: Double,
    val severity: CooldownSeverity,
    val recommendedPauseMin: Int,
    val lastLossAtMs: Long,
)

/**
 * Pure KMP consecutive-loss circuit-breaker detector for Auto-Bot.
 * Mirrors Web 1e-9 breakeven parity: wins and breakevens reset the loss streak.
 */
object AutoBotCooldownHelper {
    const val BREAKEVEN_EPS = 1e-9
    const val WARN_STREAK = 2
    const val COOLDOWN_STREAK = 3

    fun evaluate(tradesNewestFirst: List<ClosedTradeRecord>): CooldownBreakerSummary {
        val ordered = tradesNewestFirst
            .withIndex()
            .filter { it.value.netPnlUsd.isFinite() }
            .sortedWith(
                compareBy<IndexedValue<ClosedTradeRecord>>(
                    { if (it.value.closedAtMs > 0L) 0 else 1 },
                    { -it.value.closedAtMs },
                    { it.index },
                ),
            )
            .map { it.value }

        var count = 0
        var lossUsd = 0.0
        var lastLossAtMs = 0L

        for (trade in ordered) {
            if (trade.netPnlUsd < -BREAKEVEN_EPS) {
                if (count == 0) lastLossAtMs = trade.closedAtMs.coerceAtLeast(0L)
                count += 1
                lossUsd += abs(trade.netPnlUsd)
            } else {
                break
            }
        }

        val severity = when {
            count >= COOLDOWN_STREAK -> CooldownSeverity.COOLDOWN
            count >= WARN_STREAK -> CooldownSeverity.WARN
            else -> CooldownSeverity.CLEAR
        }
        val recommendedPauseMin = when (severity) {
            CooldownSeverity.COOLDOWN -> 60
            CooldownSeverity.WARN -> 15
            CooldownSeverity.CLEAR -> 0
        }

        return CooldownBreakerSummary(
            consecutiveLosses = count,
            streakLossUsd = lossUsd,
            severity = severity,
            recommendedPauseMin = recommendedPauseMin,
            lastLossAtMs = lastLossAtMs,
        )
    }

    fun title(summary: CooldownBreakerSummary, lang: AppLang): String = when (summary.severity) {
        CooldownSeverity.COOLDOWN -> when (lang) {
            AppLang.TH -> "เบรกเกอร์ทำงาน: แพ้ติดกัน ${summary.consecutiveLosses} ไม้"
            AppLang.EN -> "Cooldown Breaker: ${summary.consecutiveLosses} consecutive losses"
            AppLang.ZH -> "熔断提示：连亏 ${summary.consecutiveLosses} 笔"
            AppLang.VI -> "Tạm nghỉ: thua liên tiếp ${summary.consecutiveLosses} lệnh"
            AppLang.ID -> "Cooldown: ${summary.consecutiveLosses} rugi beruntun"
        }
        CooldownSeverity.WARN -> when (lang) {
            AppLang.TH -> "เตือนความเสี่ยง: แพ้ติดกัน ${summary.consecutiveLosses} ไม้"
            AppLang.EN -> "Streak Warning: ${summary.consecutiveLosses} consecutive losses"
            AppLang.ZH -> "连亏预警：已连亏 ${summary.consecutiveLosses} 笔"
            AppLang.VI -> "Cảnh báo: thua liên tiếp ${summary.consecutiveLosses} lệnh"
            AppLang.ID -> "Peringatan: ${summary.consecutiveLosses} rugi beruntun"
        }
        CooldownSeverity.CLEAR -> when (lang) {
            AppLang.TH -> "ปกติ"
            AppLang.EN -> "Clear"
            AppLang.ZH -> "正常"
            AppLang.VI -> "Ổn định"
            AppLang.ID -> "Aman"
        }
    }

    fun subtitle(summary: CooldownBreakerSummary, lang: AppLang): String {
        val usd = formatPrice(summary.streakLossUsd, 2)
        val mins = summary.recommendedPauseMin
        return when (lang) {
            AppLang.TH -> "ขาดทุนสะสม -$${usd} · แนะนำพัก $mins นาที"
            AppLang.EN -> "Streak loss -$${usd} · Pause ${mins}m recommended"
            AppLang.ZH -> "连亏 -$${usd} · 建议暂停 ${mins} 分钟"
            AppLang.VI -> "Lỗ chuỗi -$${usd} · Khuyên nghỉ ${mins}p"
            AppLang.ID -> "Rugi beruntun -$${usd} · Disarankan jeda ${mins}m"
        }
    }

    fun pauseButtonLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "พักบอท"
        AppLang.EN -> "Pause Bot"
        AppLang.ZH -> "暂停机器人"
        AppLang.VI -> "Tạm dừng"
        AppLang.ID -> "Jeda Bot"
    }

    fun auditRiskLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ตรวจความเสี่ยง"
        AppLang.EN -> "Audit Risk"
        AppLang.ZH -> "检查风控"
        AppLang.VI -> "Kiểm tra RR"
        AppLang.ID -> "Audit Risiko"
    }
}
