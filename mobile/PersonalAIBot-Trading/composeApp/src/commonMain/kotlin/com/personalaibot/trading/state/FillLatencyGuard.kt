package com.personalaibot.trading.state

/**
 * Fill-Latency & Execution-Slippage Anomaly Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/fill-latency-guard.ts`.
 */
object FillLatencyGuard {
    const val DEFAULT_TAPER_MS = 500.0
    const val DEFAULT_BLOCK_MS = 2_000.0
    const val DEFAULT_TAPER_SLIPPAGE_BPS = 10.0
    const val DEFAULT_BLOCK_SLIPPAGE_BPS = 25.0
    const val DEFAULT_TAPER_SCALE = 0.5

    data class Input(
        val fillLatencyMs: Double,
        val realizedSlippageBps: Double = 0.0,
        val taperLatencyMs: Double = DEFAULT_TAPER_MS,
        val blockLatencyMs: Double = DEFAULT_BLOCK_MS,
        val taperSlippageBps: Double = DEFAULT_TAPER_SLIPPAGE_BPS,
        val blockSlippageBps: Double = DEFAULT_BLOCK_SLIPPAGE_BPS,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val fillLatencyMs: Double,
        val realizedSlippageBps: Double,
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
                fillLatencyMs = 0.0,
                realizedSlippageBps = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        if (
            !input.fillLatencyMs.isFinite() ||
            input.fillLatencyMs < 0.0 ||
            !input.realizedSlippageBps.isFinite() ||
            input.realizedSlippageBps < 0.0 ||
            !input.taperLatencyMs.isFinite() ||
            !input.blockLatencyMs.isFinite() ||
            input.taperLatencyMs <= 0.0 ||
            input.blockLatencyMs <= input.taperLatencyMs ||
            !input.taperSlippageBps.isFinite() ||
            !input.blockSlippageBps.isFinite() ||
            input.taperSlippageBps <= 0.0 ||
            input.blockSlippageBps <= input.taperSlippageBps
        ) {
            return Result(
                allowed = false,
                band = "INVALID_FILL_LATENCY_INPUT",
                reason = "INVALID_FILL_LATENCY_PARAMS",
                fillLatencyMs = Double.NaN,
                realizedSlippageBps = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (input.fillLatencyMs > input.blockLatencyMs || input.realizedSlippageBps > input.blockSlippageBps) {
            return Result(
                allowed = false,
                band = "FILL_LATENCY_BLOCKED",
                reason = "FILL_LATENCY_BLOCKED",
                fillLatencyMs = input.fillLatencyMs,
                realizedSlippageBps = input.realizedSlippageBps,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (input.fillLatencyMs > input.taperLatencyMs || input.realizedSlippageBps > input.taperSlippageBps) {
            return Result(
                allowed = true,
                band = "FILL_LATENCY_TAPER_HALF",
                reason = "FILL_LATENCY_TAPER",
                fillLatencyMs = input.fillLatencyMs,
                realizedSlippageBps = input.realizedSlippageBps,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "FILL_LATENCY_CLEAR",
            reason = null,
            fillLatencyMs = input.fillLatencyMs,
            realizedSlippageBps = input.realizedSlippageBps,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
