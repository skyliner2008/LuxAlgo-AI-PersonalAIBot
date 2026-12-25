package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.memory.ArchivalFactRow
import com.personalaibot.trading.memory.MemoryStatsSnapshot
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.TpmGovernorSnapshot
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import kotlin.math.ceil
import kotlin.math.round

enum class QuantBudgetTier {
    OK,
    BUSY,
    NEAR_CAP,
}

data class QuantBudgetSummary(
    val usedTpm: Int,
    val limitTpm: Int,
    val remainingTpm: Int,
    val usedPct: Double,
    val headroomPct: Double,
    val memoryChars: Int,
    val estimatedContextTokens: Int,
    val memoryItemCount: Int,
    val tier: QuantBudgetTier,
)

/**
 * Pure KMP helper computing 65,000 TPM headroom %, active 5-layer memory char footprint,
 * and quota tier (OK / BUSY / NEAR_CAP) for Quant Chat header telemetry.
 */
object QuantBudgetHelper {
    const val BUSY_THRESHOLD_PCT = 50.0
    const val NEAR_CAP_THRESHOLD_PCT = VoiceAutoReadHelper.MAX_AUTO_READ_TPM_PCT

    fun evaluate(
        tpm: TpmGovernorSnapshot,
        memoryStats: MemoryStatsSnapshot,
        coreIdentity: Map<String, String>,
        archivalFacts: List<ArchivalFactRow>,
        chatMessages: List<ChatMessageItem>,
    ): QuantBudgetSummary {
        val safeUsed = tpm.usedTpm.coerceAtLeast(0)
        val safeLimit = tpm.limitTpm.coerceAtLeast(0)
        val usedPct = VoiceAutoReadHelper.tpmUsagePct(safeUsed, safeLimit)
        val headroomPct = (100.0 - usedPct).coerceIn(0.0, 100.0)
        val remainingTpm = if (safeLimit > 0) (safeLimit - safeUsed).coerceAtLeast(0) else 0

        val coreChars = coreIdentity.entries.sumOf { (k, v) -> k.length + v.length }
        val archivalChars = archivalFacts.sumOf { it.content.length }
        val chatChars = chatMessages.sumOf { it.content.length }
        val memoryChars = (coreChars + archivalChars + chatChars).coerceAtLeast(0)
        val estimatedContextTokens = if (memoryChars == 0) 0 else ceil(memoryChars / 4.0).toInt()
        val memoryItemCount = (
            memoryStats.coreCount.coerceAtLeast(0) +
                memoryStats.workingCount.coerceAtLeast(0) +
                memoryStats.archivalCount.coerceAtLeast(0) +
                memoryStats.graphEdgesCount.coerceAtLeast(0)
            )

        val tier = when {
            tpm.throttled || usedPct >= NEAR_CAP_THRESHOLD_PCT -> QuantBudgetTier.NEAR_CAP
            usedPct >= BUSY_THRESHOLD_PCT -> QuantBudgetTier.BUSY
            else -> QuantBudgetTier.OK
        }

        return QuantBudgetSummary(
            usedTpm = safeUsed,
            limitTpm = safeLimit,
            remainingTpm = remainingTpm,
            usedPct = usedPct,
            headroomPct = headroomPct,
            memoryChars = memoryChars,
            estimatedContextTokens = estimatedContextTokens,
            memoryItemCount = memoryItemCount,
            tier = tier,
        )
    }

    fun formatCompactCount(value: Int): String {
        val safe = value.coerceAtLeast(0)
        if (safe < 1_000) return safe.toString()
        if (safe >= 10_000) return "${round(safe / 1_000.0).toInt()}K"
        val tenths = round(safe / 100.0).toLong()
        val rem = tenths % 10L
        return if (rem == 0L) "${tenths / 10L}K" else "${tenths / 10L}.${rem}K"
    }

    fun formatHeadroomPct(pct: Double): String {
        if (!pct.isFinite()) return "0%"
        return "${round(pct.coerceIn(0.0, 100.0)).toInt()}%"
    }

    fun tierLabel(tier: QuantBudgetTier, lang: AppLang): String = when (tier) {
        QuantBudgetTier.OK -> when (lang) {
            AppLang.TH -> "พร้อม"
            AppLang.EN -> "OK"
            AppLang.ZH -> "正常"
            AppLang.VI -> "ỔN"
            AppLang.ID -> "OK"
        }
        QuantBudgetTier.BUSY -> when (lang) {
            AppLang.TH -> "ปานกลาง"
            AppLang.EN -> "BUSY"
            AppLang.ZH -> "繁忙"
            AppLang.VI -> "BẬN"
            AppLang.ID -> "SIBUK"
        }
        QuantBudgetTier.NEAR_CAP -> when (lang) {
            AppLang.TH -> "ใกล้เต็ม"
            AppLang.EN -> "NEAR CAP"
            AppLang.ZH -> "接近上限"
            AppLang.VI -> "GẦN ĐẦY"
            AppLang.ID -> "HAMPIR PENUH"
        }
    }

    fun contextLabel(memoryChars: Int, lang: AppLang): String {
        val compact = formatCompactCount(memoryChars)
        return when (lang) {
            AppLang.TH -> "ความจำ $compact"
            AppLang.EN -> "Ctx $compact"
            AppLang.ZH -> "记忆 $compact"
            AppLang.VI -> "Bộ nhớ $compact"
            AppLang.ID -> "Mem $compact"
        }
    }

    fun headroomLabel(headroomPct: Double, lang: AppLang): String {
        val pct = formatHeadroomPct(headroomPct)
        return when (lang) {
            AppLang.TH -> "เหลือ $pct"
            AppLang.EN -> "$pct left"
            AppLang.ZH -> "余 $pct"
            AppLang.VI -> "Còn $pct"
            AppLang.ID -> "Sisa $pct"
        }
    }
}
