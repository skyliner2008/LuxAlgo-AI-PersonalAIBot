package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord

enum class AutoBotGuardAction(val sizeMultiplier: Double) {
    ACTIVE(1.0),
    REDUCE_SIZE(0.5),
    COOLDOWN(0.0),
}

data class AutoBotCooldownGuardSummary(
    val action: AutoBotGuardAction,
    val sizeMultiplier: Double,
    val consecutiveLosses: Int,
    val drawdownPct: Double,
    val requiredReturnPct: Double,
    val recommendedPauseMin: Int,
    val triggeredByStreak: Boolean,
    val triggeredByDrawdown: Boolean,
)

/**
 * Pure KMP composite drawdown-recovery & consecutive-loss cooldown guard for
 * `QuantAiScreen` Auto-Bot view. Composes [AutoBotCooldownHelper.evaluate] and
 * [AutoBotRecoveryHelper.evaluate] into a unified position-sizing posture
 * (`ACTIVE 1.0x / REDUCE_SIZE 0.5x / COOLDOWN 0.0x`). Zero new `Strings` fields.
 */
object AutoBotCooldownGuardHelper {

    fun evaluate(
        currentEquity: Double,
        maxDrawdownUsd: Double,
        maxDrawdownPct: Double,
        tradesNewestFirst: List<ClosedTradeRecord>,
        highWaterMarkUsd: Double? = null,
    ): AutoBotCooldownGuardSummary {
        val cooldown = AutoBotCooldownHelper.evaluate(tradesNewestFirst)
        val recovery = AutoBotRecoveryHelper.evaluate(
            currentEquity = currentEquity,
            maxDrawdownUsd = maxDrawdownUsd,
            maxDrawdownPct = maxDrawdownPct,
            recentClosedTrades = tradesNewestFirst,
            highWaterMarkUsd = highWaterMarkUsd,
        )

        val streakCritical = cooldown.severity == CooldownSeverity.COOLDOWN
        val streakWarn = cooldown.severity == CooldownSeverity.WARN
        val ddCritical = recovery.tier == RecoveryTier.CRITICAL
        val ddWarn = recovery.tier == RecoveryTier.REBUILD

        val action = when {
            streakCritical || ddCritical -> AutoBotGuardAction.COOLDOWN
            streakWarn || ddWarn -> AutoBotGuardAction.REDUCE_SIZE
            else -> AutoBotGuardAction.ACTIVE
        }
        val pauseMin = when {
            action == AutoBotGuardAction.COOLDOWN -> maxOf(cooldown.recommendedPauseMin, 60)
            action == AutoBotGuardAction.REDUCE_SIZE -> maxOf(cooldown.recommendedPauseMin, 15)
            else -> 0
        }

        return AutoBotCooldownGuardSummary(
            action = action,
            sizeMultiplier = action.sizeMultiplier,
            consecutiveLosses = cooldown.consecutiveLosses,
            drawdownPct = recovery.drawdownPct,
            requiredReturnPct = recovery.requiredReturnPct,
            recommendedPauseMin = pauseMin,
            triggeredByStreak = streakCritical || streakWarn,
            triggeredByDrawdown = ddCritical || ddWarn,
        )
    }

    fun cardTitle(lang: AppLang): String = when (lang) {
        AppLang.TH -> "การ์ดควบคุมจังหวะ & ฟื้นตัว"
        AppLang.EN -> "Cooldown & Recovery Guard"
        AppLang.ZH -> "冷却与回撤修复守卫"
        AppLang.VI -> "Bảo vệ Cooldown & Hồi phục"
        AppLang.ID -> "Penjaga Cooldown & Pulih"
    }

    fun actionLabel(action: AutoBotGuardAction, lang: AppLang): String = when (action) {
        AutoBotGuardAction.ACTIVE -> when (lang) {
            AppLang.TH -> "เดินเครื่อง 1.0x"
            AppLang.EN -> "ACTIVE 1.0x"
            AppLang.ZH -> "正常 1.0x"
            AppLang.VI -> "HOẠT ĐỘNG 1.0x"
            AppLang.ID -> "AKTIF 1.0x"
        }
        AutoBotGuardAction.REDUCE_SIZE -> when (lang) {
            AppLang.TH -> "ลดขนาด 0.5x"
            AppLang.EN -> "REDUCE 0.5x"
            AppLang.ZH -> "减仓 0.5x"
            AppLang.VI -> "GIẢM SIZE 0.5x"
            AppLang.ID -> "KURANGI 0.5x"
        }
        AutoBotGuardAction.COOLDOWN -> when (lang) {
            AppLang.TH -> "พักบอท 0.0x"
            AppLang.EN -> "COOLDOWN 0.0x"
            AppLang.ZH -> "冷却暂停 0.0x"
            AppLang.VI -> "TẠM NGHỈ 0.0x"
            AppLang.ID -> "JEDA 0.0x"
        }
    }

    fun streakLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "แพ้ติด"
        AppLang.EN -> "Loss Streak"
        AppLang.ZH -> "连亏"
        AppLang.VI -> "Chuỗi lỗ"
        AppLang.ID -> "Rugi Beruntun"
    }

    fun ddLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "DD ปัจจุบัน"
        AppLang.EN -> "Drawdown"
        AppLang.ZH -> "回撤"
        AppLang.VI -> "Sụt giảm"
        AppLang.ID -> "Penurunan"
    }

    fun sizeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ตัวคูณขนาด"
        AppLang.EN -> "Size Mult"
        AppLang.ZH -> "仓位系数"
        AppLang.VI -> "Hệ số KL"
        AppLang.ID -> "Skala Lot"
    }
}
