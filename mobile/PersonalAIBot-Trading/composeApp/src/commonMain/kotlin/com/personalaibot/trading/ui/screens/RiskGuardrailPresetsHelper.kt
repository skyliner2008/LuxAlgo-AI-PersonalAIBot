package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.RiskGuardrailsConfig
import kotlin.math.abs

data class GuardrailPreset(
    val id: String,
    val maxDailyLossUsd: Double,
    val maxPositionNotionalUsd: Double,
    val riskPerTradePct: Double,
)

enum class GuardrailIssue {
    EMPTY_OR_NAN,
    OUT_OF_RANGE,
    HIGH_DAILY_LOSS_WARN,
    HIGH_RISK_PCT_WARN,
}

data class GuardrailValidationResult(
    val dailyError: GuardrailIssue? = null,
    val maxPosError: GuardrailIssue? = null,
    val riskPctError: GuardrailIssue? = null,
    val warning: GuardrailIssue? = null,
    val parsed: RiskGuardrailsConfig? = null,
) {
    val isValid: Boolean
        get() = parsed != null && dailyError == null && maxPosError == null && riskPctError == null
}

/**
 * Pure KMP presets, numeric dirty check, and inline validation for Auto-Bot RiskGuardrailsDialog
 * (mirrors Web Cycle 56 guardrailValidation.ts bounds and soft warnings).
 */
object RiskGuardrailPresetsHelper {
    const val MIN_DAILY_LOSS_USD = 100.0
    const val MAX_DAILY_LOSS_USD = 50_000.0
    const val MIN_POSITION_USD = 500.0
    const val MAX_POSITION_USD = 100_000.0
    const val MIN_RISK_PCT = 0.1
    const val MAX_RISK_PCT = 5.0

    val QUICK_NOTIONALS: List<Double> = listOf(5_000.0, 10_000.0, 25_000.0, 50_000.0)

    val PRESETS: List<GuardrailPreset> = listOf(
        GuardrailPreset("conservative", 2_000.0, 10_000.0, 0.5),
        GuardrailPreset("prop-standard", 5_000.0, 25_000.0, 0.75),
        GuardrailPreset("aggressive", 8_000.0, 40_000.0, 1.5),
    )

    fun presetLabel(preset: GuardrailPreset, lang: AppLang): String = when (preset.id) {
        "conservative" -> when (lang) {
            AppLang.TH -> "ระมัดระวัง"
            AppLang.EN -> "Conservative"
            AppLang.ZH -> "保守型"
            AppLang.VI -> "An toàn"
            AppLang.ID -> "Konservatif"
        }
        "prop-standard" -> when (lang) {
            AppLang.TH -> "มาตรฐาน Prop"
            AppLang.EN -> "Prop Standard"
            AppLang.ZH -> "Prop 标准"
            AppLang.VI -> "Chuẩn Prop"
            AppLang.ID -> "Standar Prop"
        }
        else -> when (lang) {
            AppLang.TH -> "เชิงรุก"
            AppLang.EN -> "Aggressive"
            AppLang.ZH -> "进取型"
            AppLang.VI -> "Mạo hiểm"
            AppLang.ID -> "Agresif"
        }
    }

    private fun parseNum(raw: String): Double? {
        val cleaned = raw.trim().replace(",", "")
        if (cleaned.isEmpty()) return null
        return cleaned.toDoubleOrNull()?.takeIf { it.isFinite() }
    }

    fun validateDraft(
        dailyText: String,
        maxPosText: String,
        riskPctText: String,
        killSwitchArmed: Boolean,
        equityUsd: Double = 100_000.0,
    ): GuardrailValidationResult {
        val daily = parseNum(dailyText)
        val maxPos = parseNum(maxPosText)
        val riskPct = parseNum(riskPctText)

        val dailyErr = when {
            daily == null -> GuardrailIssue.EMPTY_OR_NAN
            daily < MIN_DAILY_LOSS_USD || daily > MAX_DAILY_LOSS_USD -> GuardrailIssue.OUT_OF_RANGE
            else -> null
        }
        val maxPosErr = when {
            maxPos == null -> GuardrailIssue.EMPTY_OR_NAN
            maxPos < MIN_POSITION_USD || maxPos > MAX_POSITION_USD -> GuardrailIssue.OUT_OF_RANGE
            else -> null
        }
        val riskErr = when {
            riskPct == null -> GuardrailIssue.EMPTY_OR_NAN
            riskPct < MIN_RISK_PCT || riskPct > MAX_RISK_PCT -> GuardrailIssue.OUT_OF_RANGE
            else -> null
        }

        if (dailyErr != null || maxPosErr != null || riskErr != null || daily == null || maxPos == null || riskPct == null) {
            return GuardrailValidationResult(dailyError = dailyErr, maxPosError = maxPosErr, riskPctError = riskErr)
        }

        val safeEquity = equityUsd.takeIf { it.isFinite() && it >= 1_000.0 } ?: 100_000.0
        val warning = when {
            daily > safeEquity * 0.06 -> GuardrailIssue.HIGH_DAILY_LOSS_WARN
            riskPct > 2.0 -> GuardrailIssue.HIGH_RISK_PCT_WARN
            else -> null
        }
        return GuardrailValidationResult(
            warning = warning,
            parsed = RiskGuardrailsConfig(
                maxDailyLossUsd = daily,
                maxPositionNotionalUsd = maxPos,
                riskPerTradePct = riskPct,
                killSwitchArmed = killSwitchArmed,
            ),
        )
    }

    fun isDirty(
        current: RiskGuardrailsConfig,
        dailyText: String,
        maxPosText: String,
        riskPctText: String,
        killSwitchArmed: Boolean,
    ): Boolean {
        if (killSwitchArmed != current.killSwitchArmed) return true
        val daily = parseNum(dailyText) ?: return true
        val maxPos = parseNum(maxPosText) ?: return true
        val riskPct = parseNum(riskPctText) ?: return true
        return abs(daily - current.maxDailyLossUsd) > 1e-4 ||
            abs(maxPos - current.maxPositionNotionalUsd) > 1e-4 ||
            abs(riskPct - current.riskPerTradePct) > 1e-4
    }

    fun matchingPresetId(
        dailyText: String,
        maxPosText: String,
        riskPctText: String,
    ): String? {
        val daily = parseNum(dailyText) ?: return null
        val maxPos = parseNum(maxPosText) ?: return null
        val riskPct = parseNum(riskPctText) ?: return null
        return PRESETS.firstOrNull { p ->
            abs(p.maxDailyLossUsd - daily) < 1e-4 &&
                abs(p.maxPositionNotionalUsd - maxPos) < 1e-4 &&
                abs(p.riskPerTradePct - riskPct) < 1e-4
        }?.id
    }
}
