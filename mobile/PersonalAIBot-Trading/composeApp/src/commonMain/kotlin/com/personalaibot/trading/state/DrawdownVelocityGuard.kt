package com.personalaibot.trading.state

/**
 * Intraday Drawdown-Velocity & Equity-Slope Shock Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/drawdown-velocity-guard.ts`.
 */
object DrawdownVelocityGuard {
    const val DEFAULT_TAPER_PCT_PER_HR = 1.5
    const val DEFAULT_BLOCK_PCT_PER_HR = 3.0
    const val DEFAULT_TAPER_SCALE = 0.5

    data class Input(
        val peakEquity: Double,
        val currentEquity: Double,
        val elapsedHours: Double,
        val taperPctPerHour: Double = DEFAULT_TAPER_PCT_PER_HR,
        val blockPctPerHour: Double = DEFAULT_BLOCK_PCT_PER_HR,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val drawdownPct: Double,
        val velocityPctPerHour: Double,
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
                drawdownPct = 0.0,
                velocityPctPerHour = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.peakEquity.isFinite() ||
            !input.currentEquity.isFinite() ||
            !input.elapsedHours.isFinite() ||
            !input.taperPctPerHour.isFinite() ||
            !input.blockPctPerHour.isFinite() ||
            input.peakEquity <= 0.0 ||
            input.currentEquity < 0.0 ||
            input.elapsedHours <= 0.0 ||
            input.taperPctPerHour < 0.0 ||
            input.blockPctPerHour <= 0.0 ||
            input.taperPctPerHour > input.blockPctPerHour
        ) {
            return Result(
                allowed = false,
                band = "INVALID_DD_VELOCITY_INPUT",
                reason = "INVALID_DD_VELOCITY_PARAMS",
                drawdownPct = 0.0,
                velocityPctPerHour = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val drawdownPct = maxOf(0.0, ((input.peakEquity - input.currentEquity) / input.peakEquity) * 100.0)
        val velocityPctPerHour = drawdownPct / input.elapsedHours

        if (velocityPctPerHour > input.blockPctPerHour) {
            return Result(
                allowed = false,
                band = "DD_VELOCITY_BLOCKED",
                reason = "DD_VELOCITY_BLOCKED",
                drawdownPct = drawdownPct,
                velocityPctPerHour = velocityPctPerHour,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (velocityPctPerHour > input.taperPctPerHour) {
            return Result(
                allowed = true,
                band = "DD_VELOCITY_TAPER_HALF",
                reason = "DD_VELOCITY_TAPER",
                drawdownPct = drawdownPct,
                velocityPctPerHour = velocityPctPerHour,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "CLEAR_DD_VELOCITY",
            reason = null,
            drawdownPct = drawdownPct,
            velocityPctPerHour = velocityPctPerHour,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
