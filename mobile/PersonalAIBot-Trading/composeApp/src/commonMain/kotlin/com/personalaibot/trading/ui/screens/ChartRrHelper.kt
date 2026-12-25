package com.personalaibot.trading.ui.screens

import kotlin.math.round

enum class RrQuality {
    STRONG,
    BALANCED,
    POOR,
    INVALID,
}

data class BracketPreview(
    val slPrice: Double,
    val tpPrice: Double,
    val riskUsd: Double,
    val rewardUsd: Double,
    val rrRatio: Double?,
    val quality: RrQuality,
    val exceedsHeadroom: Boolean,
)

/**
 * Pure KMP helper for live Risk-Reward bracket preview & ATR-stepped SL/TP adjustment
 * inside ChartScreen's QuickTradeTicketDialog.
 */
object ChartRrHelper {
    const val MIN_BRACKET_PCT = 0.1
    const val MAX_BRACKET_PCT = 25.0

    fun roundTwoDecimals(value: Double): Double {
        if (!value.isFinite()) return 0.0
        return round(value * 100.0) / 100.0
    }

    fun computeBracketPreview(
        side: String,
        entryPrice: Double,
        notionalUsd: Double,
        slPct: Double,
        tpPct: Double,
        dailyHeadroom: Double,
    ): BracketPreview {
        val safeEntry = entryPrice.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        val safeNotional = notionalUsd.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        val safeSl = slPct.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        val safeTp = tpPct.takeIf { it.isFinite() && it > 0.0 } ?: 0.0
        val isSell = side.equals("sell", ignoreCase = true)

        val slPrice = if (safeEntry > 0.0 && safeSl > 0.0) {
            if (isSell) safeEntry * (1.0 + safeSl / 100.0) else safeEntry * (1.0 - safeSl / 100.0)
        } else {
            0.0
        }
        val tpPrice = if (safeEntry > 0.0 && safeTp > 0.0) {
            if (isSell) safeEntry * (1.0 - safeTp / 100.0) else safeEntry * (1.0 + safeTp / 100.0)
        } else {
            0.0
        }
        val riskUsd = safeNotional * (safeSl / 100.0)
        val rewardUsd = safeNotional * (safeTp / 100.0)
        val rrRatio = if (safeSl > 0.0 && safeTp > 0.0) safeTp / safeSl else null
        val quality = when {
            rrRatio == null || !rrRatio.isFinite() || rrRatio <= 0.0 -> RrQuality.INVALID
            rrRatio >= 2.0 - 1e-6 -> RrQuality.STRONG
            rrRatio >= 1.2 - 1e-6 -> RrQuality.BALANCED
            else -> RrQuality.POOR
        }
        val exceedsHeadroom = dailyHeadroom.isFinite() && dailyHeadroom >= 0.0 && riskUsd > dailyHeadroom
        return BracketPreview(
            slPrice = slPrice,
            tpPrice = tpPrice,
            riskUsd = riskUsd,
            rewardUsd = rewardUsd,
            rrRatio = rrRatio,
            quality = quality,
            exceedsHeadroom = exceedsHeadroom,
        )
    }

    fun stepBracketPct(
        currentPct: Double,
        atrPct: Double,
        multiplierDelta: Double,
    ): Double {
        val base = currentPct.takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val stepUnit = atrPct.takeIf { it.isFinite() && it > 0.0 } ?: 0.5
        return roundTwoDecimals((base + stepUnit * multiplierDelta).coerceIn(MIN_BRACKET_PCT, MAX_BRACKET_PCT))
    }

    fun applyRrPreset(slPct: Double, targetRr: Double): Double {
        val baseSl = slPct.takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val safeRr = targetRr.takeIf { it.isFinite() && it > 0.0 } ?: 2.0
        return roundTwoDecimals((baseSl * safeRr).coerceIn(MIN_BRACKET_PCT, MAX_BRACKET_PCT))
    }

    fun formatRrLabel(rrRatio: Double?): String {
        if (rrRatio == null || !rrRatio.isFinite() || rrRatio <= 0.0) return "—"
        val tenths = round(rrRatio * 10.0).toLong()
        return "1 : ${tenths / 10}.${tenths % 10}"
    }
}
