package com.personalaibot.trading.state

data class VolatilityLiquidityGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val volatilityRegime: String,
    val atrRatio: Double,
    val volatilityMultiplier: Double,
    val proposedNotionalUsd: Double,
    val taperedNotionalUsd: Double,
    val finalNotionalUsd: Double,
    val barParticipationPct: Double?,
    val maxAllowedNotionalUsd: Double?,
    val clampedToLiquidityCap: Boolean,
    val exemptedReduceOnly: Boolean,
)

/**
 * Deterministic ATR-expansion risk tapering & rolling bar-notional participation cap.
 * Exact <= 1e-6 parity with Web `packages/llm-router/src/volatility-liquidity-guard.ts`.
 */
internal object QuantVolatilityLiquidityGuard {
    const val VOL_TAPER_MODERATE_RATIO = 2.0
    const val VOL_TAPER_EXTREME_RATIO = 3.0
    const val VOL_TAPER_MODERATE_MULTIPLIER = 0.70
    const val VOL_TAPER_EXTREME_MULTIPLIER = 0.45
    const val DEFAULT_MAX_BAR_PARTICIPATION_PCT = 5.0

    fun evaluateVolatilityLiquidityGuard(
        symbol: String,
        proposedNotionalUsd: Double,
        atrPct: Double,
        baselineAtrPct: Double? = null,
        rollingBarNotionalUsd: Double? = null,
        maxBarParticipationPct: Double = DEFAULT_MAX_BAR_PARTICIPATION_PCT,
        autoClampNotional: Boolean = false,
        isReduceOnly: Boolean = false,
    ): VolatilityLiquidityGuardResult {
        val safeProposed = if (proposedNotionalUsd.isFinite() && proposedNotionalUsd > 0.0) proposedNotionalUsd else 0.0
        val safeAtr = if (atrPct.isFinite() && atrPct > 0.0) atrPct else 0.0
        val fallbackBaseline = QuantRiskGuards.resolveBaselineAtrPct(symbol)
        val safeBaseline = if (baselineAtrPct != null && baselineAtrPct.isFinite() && baselineAtrPct > 0.0) {
            baselineAtrPct
        } else {
            fallbackBaseline
        }
        val safeMaxPartPct = if (maxBarParticipationPct.isFinite() && maxBarParticipationPct > 0.0) {
            maxBarParticipationPct
        } else {
            DEFAULT_MAX_BAR_PARTICIPATION_PCT
        }
        val safeBarNotional = if (rollingBarNotionalUsd != null && rollingBarNotionalUsd.isFinite() && rollingBarNotionalUsd > 0.0) {
            rollingBarNotionalUsd
        } else {
            null
        }

        val atrRatio = if (safeAtr > 0.0 && safeBaseline > 0.0) safeAtr / safeBaseline else 0.0
        val volatilityRegime: String
        val rawVolMult: Double
        when {
            atrRatio > VOL_TAPER_EXTREME_RATIO + 1e-12 -> {
                volatilityRegime = "EXTREME_VOLATILITY"
                rawVolMult = VOL_TAPER_EXTREME_MULTIPLIER
            }
            atrRatio > VOL_TAPER_MODERATE_RATIO + 1e-12 -> {
                volatilityRegime = "ELEVATED_VOLATILITY"
                rawVolMult = VOL_TAPER_MODERATE_MULTIPLIER
            }
            else -> {
                volatilityRegime = "NORMAL"
                rawVolMult = 1.0
            }
        }

        val rawTapered = safeProposed * rawVolMult
        val maxAllowedNotionalUsd = safeBarNotional?.let { it * (safeMaxPartPct / 100.0) }
        val rawPartPct = safeBarNotional?.let { (safeProposed / it) * 100.0 }
        val taperedPartPct = safeBarNotional?.let { (rawTapered / it) * 100.0 }
        val rawExceedsCap = rawPartPct != null && rawPartPct > safeMaxPartPct + 1e-9

        if (isReduceOnly) {
            return VolatilityLiquidityGuardResult(
                allowed = true,
                reason = null,
                volatilityRegime = volatilityRegime,
                atrRatio = atrRatio,
                volatilityMultiplier = 1.0,
                proposedNotionalUsd = safeProposed,
                taperedNotionalUsd = safeProposed,
                finalNotionalUsd = safeProposed,
                barParticipationPct = rawPartPct,
                maxAllowedNotionalUsd = maxAllowedNotionalUsd,
                clampedToLiquidityCap = false,
                exemptedReduceOnly = rawVolMult < 1.0 || rawExceedsCap,
            )
        }

        val exceedsLiquidityCap = taperedPartPct != null && taperedPartPct > safeMaxPartPct + 1e-9

        if (exceedsLiquidityCap && !autoClampNotional) {
            return VolatilityLiquidityGuardResult(
                allowed = false,
                reason = "BAR_PARTICIPATION_CAP_EXCEEDED",
                volatilityRegime = volatilityRegime,
                atrRatio = atrRatio,
                volatilityMultiplier = rawVolMult,
                proposedNotionalUsd = safeProposed,
                taperedNotionalUsd = rawTapered,
                finalNotionalUsd = rawTapered,
                barParticipationPct = taperedPartPct,
                maxAllowedNotionalUsd = maxAllowedNotionalUsd,
                clampedToLiquidityCap = false,
                exemptedReduceOnly = false,
            )
        }

        if (exceedsLiquidityCap && autoClampNotional && maxAllowedNotionalUsd != null) {
            return VolatilityLiquidityGuardResult(
                allowed = true,
                reason = null,
                volatilityRegime = volatilityRegime,
                atrRatio = atrRatio,
                volatilityMultiplier = rawVolMult,
                proposedNotionalUsd = safeProposed,
                taperedNotionalUsd = rawTapered,
                finalNotionalUsd = maxAllowedNotionalUsd,
                barParticipationPct = safeMaxPartPct,
                maxAllowedNotionalUsd = maxAllowedNotionalUsd,
                clampedToLiquidityCap = true,
                exemptedReduceOnly = false,
            )
        }

        return VolatilityLiquidityGuardResult(
            allowed = true,
            reason = null,
            volatilityRegime = volatilityRegime,
            atrRatio = atrRatio,
            volatilityMultiplier = rawVolMult,
            proposedNotionalUsd = safeProposed,
            taperedNotionalUsd = rawTapered,
            finalNotionalUsd = rawTapered,
            barParticipationPct = taperedPartPct,
            maxAllowedNotionalUsd = maxAllowedNotionalUsd,
            clampedToLiquidityCap = false,
            exemptedReduceOnly = false,
        )
    }
}
