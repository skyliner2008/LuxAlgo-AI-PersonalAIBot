package com.personalaibot.trading.state

import kotlin.math.max
import kotlin.math.min

data class ProfitLockInput(
    val dailyStartEquity: Double,
    val currentEquity: Double,
    val intradayPeakEquity: Double,
    val dailyTargetPct: Double = QuantProfitLockGuard.DEFAULT_DAILY_TARGET_PCT,
    val maxGivebackFraction: Double = QuantProfitLockGuard.DEFAULT_MAX_GIVEBACK_FRACTION,
    val taperScale: Double = QuantProfitLockGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class ProfitLockResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val peakProfitPct: Double,
    val currentProfitPct: Double,
    val givebackFraction: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Intraday Profit-Lock & Daily-Target Ratchet Guard.
 * Pure arithmetic (zero platform date/TZ APIs) — exact `<= 1e-6` parity
 * with Web `packages/llm-router/src/profit-lock-guard.ts`.
 */
internal object QuantProfitLockGuard {
    const val DEFAULT_DAILY_TARGET_PCT = 2.0
    const val DEFAULT_MAX_GIVEBACK_FRACTION = 0.40
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateProfitLockGuard(input: ProfitLockInput): ProfitLockResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return ProfitLockResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                peakProfitPct = 0.0,
                currentProfitPct = 0.0,
                givebackFraction = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.dailyStartEquity.isFinite() ||
            !input.currentEquity.isFinite() ||
            !input.intradayPeakEquity.isFinite() ||
            !input.dailyTargetPct.isFinite() ||
            !input.maxGivebackFraction.isFinite() ||
            input.dailyStartEquity <= 0.0 ||
            input.currentEquity < 0.0 ||
            input.intradayPeakEquity < 0.0 ||
            input.intradayPeakEquity < input.currentEquity ||
            input.dailyTargetPct <= 0.0 ||
            input.maxGivebackFraction <= 0.0 ||
            input.maxGivebackFraction >= 1.0
        ) {
            return ProfitLockResult(
                allowed = false,
                band = "INVALID_PROFIT_LOCK_INPUT",
                reason = "INVALID_PROFIT_LOCK_PARAMS",
                peakProfitPct = 0.0,
                currentProfitPct = 0.0,
                givebackFraction = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val peakProfitUsd = max(0.0, input.intradayPeakEquity - input.dailyStartEquity)
        val peakProfitPct = (peakProfitUsd / input.dailyStartEquity) * 100.0
        val currentProfitUsd = input.currentEquity - input.dailyStartEquity
        val currentProfitPct = (currentProfitUsd / input.dailyStartEquity) * 100.0
        val givebackUsd = if (peakProfitUsd > 0.0) max(0.0, input.intradayPeakEquity - input.currentEquity) else 0.0
        val givebackFraction = if (peakProfitUsd > 0.0) givebackUsd / peakProfitUsd else 0.0

        if (peakProfitPct >= input.dailyTargetPct) {
            if (givebackFraction > input.maxGivebackFraction) {
                return ProfitLockResult(
                    allowed = false,
                    band = "PROFIT_GIVEBACK_LOCKED",
                    reason = "PROFIT_GIVEBACK_LOCKED",
                    peakProfitPct = peakProfitPct,
                    currentProfitPct = currentProfitPct,
                    givebackFraction = givebackFraction,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
            return ProfitLockResult(
                allowed = true,
                band = "PROFIT_TARGET_TAPER_HALF",
                reason = "PROFIT_TARGET_REACHED_TAPER",
                peakProfitPct = peakProfitPct,
                currentProfitPct = currentProfitPct,
                givebackFraction = givebackFraction,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return ProfitLockResult(
            allowed = true,
            band = "CLEAR_BELOW_TARGET",
            reason = null,
            peakProfitPct = peakProfitPct,
            currentProfitPct = currentProfitPct,
            givebackFraction = givebackFraction,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
