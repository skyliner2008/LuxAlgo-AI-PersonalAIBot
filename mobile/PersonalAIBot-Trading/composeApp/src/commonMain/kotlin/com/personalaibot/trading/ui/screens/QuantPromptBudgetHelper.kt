package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TpmGovernorSnapshot
import kotlin.math.ceil

enum class PromptBudgetFitTier {
    FIT,
    TIGHT,
    OVER,
}

data class PromptBudgetCheck(
    val charCount: Int,
    val estimatedTokens: Int,
    val contextOverheadTokens: Int,
    val projectedTurnTokens: Int,
    val remainingTpm: Int,
    val shareOfRemainingPct: Double,
    val tier: PromptBudgetFitTier,
)

/**
 * Pure KMP token-cost & TPM budget-fit checker for Quant Chat drafts and Prompt Templates.
 * Weights non-ASCII scripts (Thai / CJK / diacritics) at ~2 chars/token vs ASCII at ~4 chars/token.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object QuantPromptBudgetHelper {
    const val TIGHT_SHARE_PCT: Double = 25.0

    fun estimateTokens(text: String): Int {
        if (text.isEmpty()) return 0
        var asciiChars = 0
        var wideChars = 0
        for (ch in text) {
            if (ch.code <= 0x7F) {
                asciiChars += 1
            } else {
                wideChars += 1
            }
        }
        val raw = (asciiChars / 4.0) + (wideChars / 2.0)
        return ceil(raw).toInt().coerceAtLeast(1)
    }

    fun check(
        text: String,
        tpm: TpmGovernorSnapshot,
        contextOverheadTokens: Int = 0,
    ): PromptBudgetCheck {
        val safeUsed = tpm.usedTpm.coerceAtLeast(0)
        val safeLimit = tpm.limitTpm.coerceAtLeast(0)
        val remaining = if (safeLimit > 0) (safeLimit - safeUsed).coerceAtLeast(0) else 0
        val overhead = contextOverheadTokens.coerceAtLeast(0)
        val promptTokens = estimateTokens(text)
        val projected = promptTokens + overhead

        val sharePct = when {
            remaining <= 0 -> if (projected > 0) 100.0 else 0.0
            else -> ((projected.toDouble() / remaining.toDouble()) * 100.0).coerceAtLeast(0.0)
        }

        val tier = when {
            tpm.throttled || (safeLimit > 0 && remaining == 0) || (safeLimit > 0 && projected > remaining) ->
                PromptBudgetFitTier.OVER
            sharePct >= TIGHT_SHARE_PCT -> PromptBudgetFitTier.TIGHT
            else -> PromptBudgetFitTier.FIT
        }

        return PromptBudgetCheck(
            charCount = text.length,
            estimatedTokens = promptTokens,
            contextOverheadTokens = overhead,
            projectedTurnTokens = projected,
            remainingTpm = remaining,
            shareOfRemainingPct = sharePct,
            tier = tier,
        )
    }

    fun tierLabel(tier: PromptBudgetFitTier, lang: AppLang): String = when (tier) {
        PromptBudgetFitTier.FIT -> when (lang) {
            AppLang.TH -> "พอดี"
            AppLang.EN -> "FIT"
            AppLang.ZH -> "充足"
            AppLang.VI -> "VỪA"
            AppLang.ID -> "PAS"
        }
        PromptBudgetFitTier.TIGHT -> when (lang) {
            AppLang.TH -> "ตึงตัว"
            AppLang.EN -> "TIGHT"
            AppLang.ZH -> "紧张"
            AppLang.VI -> "CHẶT"
            AppLang.ID -> "KETAT"
        }
        PromptBudgetFitTier.OVER -> when (lang) {
            AppLang.TH -> "เกินงบ"
            AppLang.EN -> "OVER"
            AppLang.ZH -> "超额"
            AppLang.VI -> "VƯỢT"
            AppLang.ID -> "LEWAT"
        }
    }

    fun badgeText(check: PromptBudgetCheck, lang: AppLang): String {
        val tokTxt = QuantBudgetHelper.formatCompactCount(check.projectedTurnTokens)
        return "~${tokTxt}t · ${tierLabel(check.tier, lang)}"
    }
}
