package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.ceil

enum class RecoveryTier {
    SAFE,
    REBUILD,
    CRITICAL,
}

data class AutoBotRecoverySummary(
    val drawdownPct: Double,
    val requiredReturnPct: Double,
    val profitToReclaimUsd: Double,
    val avgWinTradesNeeded: Int?,
    val tier: RecoveryTier,
)

/**
 * Pure KMP max-drawdown recovery calculator computing exact recovery return %
 * (`DD / (1 - DD)`), profit $ needed to reclaim peak equity / high-water mark,
 * avg-win trades estimate, and SAFE / REBUILD / CRITICAL tiers.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object AutoBotRecoveryHelper {
    const val REBUILD_THRESHOLD_PCT: Double = 4.0
    const val CRITICAL_THRESHOLD_PCT: Double = 10.0
    private const val WIN_EPS = 1e-9

    fun recoveryReturnPct(drawdownPct: Double): Double {
        if (!drawdownPct.isFinite() || drawdownPct <= 0.0) return 0.0
        val clamped = drawdownPct.coerceAtMost(99.9)
        val frac = clamped / 100.0
        return (frac / (1.0 - frac)) * 100.0
    }

    fun evaluate(
        currentEquity: Double,
        maxDrawdownUsd: Double,
        maxDrawdownPct: Double,
        recentClosedTrades: List<ClosedTradeRecord> = emptyList(),
        highWaterMarkUsd: Double? = null,
    ): AutoBotRecoverySummary {
        val safeEq = if (currentEquity.isFinite() && currentEquity > 0.0) currentEquity else 0.0
        val safeMaxDdUsd = if (maxDrawdownUsd.isFinite() && maxDrawdownUsd > 0.0) maxDrawdownUsd else 0.0
        val safeMaxDdPct = if (maxDrawdownPct.isFinite() && maxDrawdownPct > 0.0) {
            maxDrawdownPct.coerceAtMost(99.9)
        } else {
            0.0
        }

        val hasLiveHwm = highWaterMarkUsd != null && highWaterMarkUsd.isFinite() && highWaterMarkUsd > 0.0
        val drawdownUsd = if (hasLiveHwm) {
            (highWaterMarkUsd!! - safeEq).coerceAtLeast(0.0)
        } else {
            safeMaxDdUsd
        }
        val drawdownPct = if (hasLiveHwm) {
            ((drawdownUsd / highWaterMarkUsd!!) * 100.0).coerceIn(0.0, 99.9)
        } else {
            safeMaxDdPct
        }
        val reqPct = recoveryReturnPct(drawdownPct)

        val wins = recentClosedTrades.filter { it.netPnlUsd.isFinite() && it.netPnlUsd > WIN_EPS }
        val avgWinUsd = if (wins.isNotEmpty()) wins.sumOf { it.netPnlUsd } / wins.size else null
        val avgWinTradesNeeded = if (drawdownUsd > WIN_EPS && avgWinUsd != null && avgWinUsd > WIN_EPS) {
            ceil(drawdownUsd / avgWinUsd).toInt()
        } else {
            null
        }

        val tier = when {
            drawdownPct >= CRITICAL_THRESHOLD_PCT -> RecoveryTier.CRITICAL
            drawdownPct >= REBUILD_THRESHOLD_PCT -> RecoveryTier.REBUILD
            else -> RecoveryTier.SAFE
        }

        return AutoBotRecoverySummary(
            drawdownPct = drawdownPct,
            requiredReturnPct = reqPct,
            profitToReclaimUsd = drawdownUsd,
            avgWinTradesNeeded = avgWinTradesNeeded,
            tier = tier,
        )
    }

    fun titleLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "คำนวณฟื้นตัว Drawdown"
        AppLang.EN -> "DD Recovery Calc"
        AppLang.ZH -> "回撤修复计算"
        AppLang.VI -> "Tính hồi phục DD"
        AppLang.ID -> "Kalkulator Pulih DD"
    }

    fun tierLabel(tier: RecoveryTier, lang: AppLang): String = when (tier) {
        RecoveryTier.SAFE -> when (lang) {
            AppLang.TH -> "ปลอดภัย"
            AppLang.EN -> "SAFE"
            AppLang.ZH -> "安全"
            AppLang.VI -> "AN TOÀN"
            AppLang.ID -> "AMAN"
        }
        RecoveryTier.REBUILD -> when (lang) {
            AppLang.TH -> "ฟื้นฟู"
            AppLang.EN -> "REBUILD"
            AppLang.ZH -> "修复期"
            AppLang.VI -> "HỒI PHỤC"
            AppLang.ID -> "PULIHKAN"
        }
        RecoveryTier.CRITICAL -> when (lang) {
            AppLang.TH -> "วิกฤต"
            AppLang.EN -> "CRITICAL"
            AppLang.ZH -> "危急"
            AppLang.VI -> "NGUY KỊCH"
            AppLang.ID -> "KRITIS"
        }
    }

    fun maxDdLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "DD สูงสุด"
        AppLang.EN -> "Max DD"
        AppLang.ZH -> "最大回撤"
        AppLang.VI -> "DD tối đa"
        AppLang.ID -> "DD Maks"
    }

    fun needGainLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ต้องทำกำไรคืน"
        AppLang.EN -> "Need Gain"
        AppLang.ZH -> "需盈利"
        AppLang.VI -> "Cần lãi"
        AppLang.ID -> "Perlu Naik"
    }

    fun reclaimLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "คืนทุน HWM"
        AppLang.EN -> "To Reclaim"
        AppLang.ZH -> "回高点"
        AppLang.VI -> "Về đỉnh"
        AppLang.ID -> "Ke Puncak"
    }
}
