package com.personalaibot.trading.state

import kotlin.math.min

data class VolumeParticipationInput(
    val orderNotionalUsd: Double,
    val rollingBarDollarVolumeUsd: Double,
    val taperParticipationPct: Double = QuantVolumeParticipationGuard.DEFAULT_TAPER_PCT,
    val blockParticipationPct: Double = QuantVolumeParticipationGuard.DEFAULT_BLOCK_PCT,
    val taperScale: Double = QuantVolumeParticipationGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class VolumeParticipationResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val participationPct: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Liquidity-Depth & Volume-Participation Cap Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/volume-participation-guard.ts`.
 */
internal object QuantVolumeParticipationGuard {
    const val DEFAULT_TAPER_PCT = 2.0
    const val DEFAULT_BLOCK_PCT = 5.0
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateVolumeParticipationGuard(
        input: VolumeParticipationInput,
    ): VolumeParticipationResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return VolumeParticipationResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                participationPct = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.orderNotionalUsd.isFinite() ||
            input.orderNotionalUsd < 0.0 ||
            !input.rollingBarDollarVolumeUsd.isFinite() ||
            input.rollingBarDollarVolumeUsd <= 0.0 ||
            !input.taperParticipationPct.isFinite() ||
            !input.blockParticipationPct.isFinite() ||
            input.taperParticipationPct < 0.0 ||
            input.blockParticipationPct <= 0.0 ||
            input.taperParticipationPct > input.blockParticipationPct
        ) {
            return VolumeParticipationResult(
                allowed = false,
                band = "INVALID_VOLUME_INPUT",
                reason = "INVALID_VOLUME_PARAMS",
                participationPct = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val participationPct = (input.orderNotionalUsd / input.rollingBarDollarVolumeUsd) * 100.0

        if (participationPct > input.blockParticipationPct) {
            return VolumeParticipationResult(
                allowed = false,
                band = "VOLUME_IMPACT_BLOCKED",
                reason = "VOLUME_IMPACT_BLOCKED",
                participationPct = participationPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (participationPct > input.taperParticipationPct) {
            return VolumeParticipationResult(
                allowed = true,
                band = "VOLUME_IMPACT_TAPER_HALF",
                reason = "VOLUME_IMPACT_TAPER",
                participationPct = participationPct,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return VolumeParticipationResult(
            allowed = true,
            band = "CLEAR_VOLUME_PARTICIPATION",
            reason = null,
            participationPct = participationPct,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
