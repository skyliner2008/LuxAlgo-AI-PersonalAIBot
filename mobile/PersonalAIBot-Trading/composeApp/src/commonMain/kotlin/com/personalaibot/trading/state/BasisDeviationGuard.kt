package com.personalaibot.trading.state

import kotlin.math.abs

/**
 * Basis-Deviation & Mark-vs-Last Dislocation Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/basis-deviation-guard.ts`.
 */
object BasisDeviationGuard {
    const val DEFAULT_TAPER_BPS = 25.0
    const val DEFAULT_BLOCK_BPS = 75.0
    const val DEFAULT_TAPER_SCALE = 0.5

    data class Input(
        val lastPrice: Double,
        val markPrice: Double,
        val taperBps: Double = DEFAULT_TAPER_BPS,
        val blockBps: Double = DEFAULT_BLOCK_BPS,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val basisBps: Double,
        val scaleFactor: Double,
        val riskMultiplier: Double,
        val exemptedExit: Boolean,
    )

    fun evaluate(input: Input): Result {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            minOf(1.0, input.taperScale)
        } else {
            DEFAULT_TAPER_SCALE
        }

        if (input.isReduceOnly || input.isStopExit) {
            return Result(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                basisBps = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.lastPrice.isFinite() ||
            !input.markPrice.isFinite() ||
            input.lastPrice <= 0.0 ||
            input.markPrice <= 0.0 ||
            !input.taperBps.isFinite() ||
            !input.blockBps.isFinite() ||
            input.taperBps <= 0.0 ||
            input.blockBps <= input.taperBps
        ) {
            return Result(
                allowed = false,
                band = "INVALID_BASIS_DEVIATION_INPUT",
                reason = "INVALID_BASIS_DEVIATION_PARAMS",
                basisBps = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val basisBps = (abs(input.lastPrice - input.markPrice) / input.markPrice) * 10_000.0

        if (!basisBps.isFinite()) {
            return Result(
                allowed = false,
                band = "INVALID_BASIS_DEVIATION_INPUT",
                reason = "INVALID_BASIS_DEVIATION_PARAMS",
                basisBps = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (basisBps > input.blockBps) {
            return Result(
                allowed = false,
                band = "BASIS_DISLOCATION_BLOCKED",
                reason = "BASIS_DISLOCATION_BLOCKED",
                basisBps = basisBps,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (basisBps > input.taperBps) {
            return Result(
                allowed = true,
                band = "BASIS_DEVIATION_TAPER_HALF",
                reason = "BASIS_DEVIATION_TAPER",
                basisBps = basisBps,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "BASIS_ALIGNED_CLEAR",
            reason = null,
            basisBps = basisBps,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
