package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.min

data class DirectionalBetaPosition(
    val notionalUsd: Double,
    val side: String,
    val beta: Double = 1.0,
)

data class DirectionalBetaInput(
    val equity: Double,
    val existingPositions: List<DirectionalBetaPosition>,
    val candidateNotionalUsd: Double,
    val candidateSide: String,
    val candidateBeta: Double = 1.0,
    val taperNetBetaPct: Double = QuantDirectionalBetaGuard.DEFAULT_TAPER_PCT,
    val blockNetBetaPct: Double = QuantDirectionalBetaGuard.DEFAULT_BLOCK_PCT,
    val taperScale: Double = QuantDirectionalBetaGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class DirectionalBetaResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val currentNetBetaPct: Double,
    val postNetBetaPct: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Exposure-Skew & Net-Directional Beta Cap Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/directional-beta-guard.ts`.
 */
internal object QuantDirectionalBetaGuard {
    const val DEFAULT_TAPER_PCT = 120.0
    const val DEFAULT_BLOCK_PCT = 180.0
    const val DEFAULT_TAPER_SCALE = 0.5
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    fun evaluateDirectionalBetaGuard(input: DirectionalBetaInput): DirectionalBetaResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return DirectionalBetaResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                currentNetBetaPct = 0.0,
                postNetBetaPct = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        fun invalid() = DirectionalBetaResult(
            allowed = false,
            band = "INVALID_BETA_INPUT",
            reason = "INVALID_BETA_PARAMS",
            currentNetBetaPct = 0.0,
            postNetBetaPct = 0.0,
            scaleFactor = 0.0,
            riskMultiplier = 0.0,
            exemptedExit = false,
        )

        val candSide = input.candidateSide.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
        if (
            !input.equity.isFinite() ||
            input.equity <= 0.0 ||
            !input.candidateNotionalUsd.isFinite() ||
            input.candidateNotionalUsd < 0.0 ||
            !input.candidateBeta.isFinite() ||
            (candSide != "long" && candSide != "short") ||
            !input.taperNetBetaPct.isFinite() ||
            !input.blockNetBetaPct.isFinite() ||
            input.taperNetBetaPct < 0.0 ||
            input.blockNetBetaPct <= 0.0 ||
            input.taperNetBetaPct > input.blockNetBetaPct
        ) {
            return invalid()
        }

        var currentNetBetaUsd = 0.0
        for (pos in input.existingPositions) {
            val side = pos.side.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
            if (
                !pos.notionalUsd.isFinite() ||
                pos.notionalUsd < 0.0 ||
                !pos.beta.isFinite() ||
                (side != "long" && side != "short")
            ) {
                return invalid()
            }
            val sign = if (side == "long") 1.0 else -1.0
            currentNetBetaUsd += sign * pos.notionalUsd * pos.beta
        }

        val candSign = if (candSide == "long") 1.0 else -1.0
        val postNetBetaUsd = currentNetBetaUsd + candSign * input.candidateNotionalUsd * input.candidateBeta
        val currentNetBetaPct = (currentNetBetaUsd / input.equity) * 100.0
        val postNetBetaPct = (postNetBetaUsd / input.equity) * 100.0
        if (
            !currentNetBetaUsd.isFinite() ||
            !postNetBetaUsd.isFinite() ||
            !currentNetBetaPct.isFinite() ||
            !postNetBetaPct.isFinite()
        ) {
            return invalid()
        }

        if (abs(postNetBetaPct) < abs(currentNetBetaPct) - 1e-9) {
            return DirectionalBetaResult(
                allowed = true,
                band = "HEDGE_BETA_RELIEF",
                reason = null,
                currentNetBetaPct = currentNetBetaPct,
                postNetBetaPct = postNetBetaPct,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                exemptedExit = false,
            )
        }

        if (abs(postNetBetaPct) > input.blockNetBetaPct) {
            return DirectionalBetaResult(
                allowed = false,
                band = "BETA_SKEW_BLOCKED",
                reason = "BETA_SKEW_BLOCKED",
                currentNetBetaPct = currentNetBetaPct,
                postNetBetaPct = postNetBetaPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (abs(postNetBetaPct) > input.taperNetBetaPct) {
            return DirectionalBetaResult(
                allowed = true,
                band = "BETA_SKEW_TAPER_HALF",
                reason = "BETA_SKEW_TAPER",
                currentNetBetaPct = currentNetBetaPct,
                postNetBetaPct = postNetBetaPct,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return DirectionalBetaResult(
            allowed = true,
            band = "CLEAR_BETA_BALANCE",
            reason = null,
            currentNetBetaPct = currentNetBetaPct,
            postNetBetaPct = postNetBetaPct,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
