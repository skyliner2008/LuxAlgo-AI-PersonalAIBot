package com.personalaibot.trading.state

import kotlin.math.min

data class SlippageBudgetInput(
    val entrySlippageBps: Double,
    val exitSlippageBps: Double,
    val expectedTpEdgeBps: Double,
    val roundTripFeeBps: Double = 0.0,
    val taperRatioThreshold: Double = QuantSlippageBudgetGuard.TAPER_RATIO,
    val blockRatioThreshold: Double = QuantSlippageBudgetGuard.BLOCK_RATIO,
    val taperScale: Double = QuantSlippageBudgetGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class SlippageBudgetResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val totalSlippageBps: Double,
    val feeBps: Double,
    val netEdgeBps: Double,
    val slippageToEdgeRatio: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/slippage-budget-guard.ts`.
 */
internal object QuantSlippageBudgetGuard {
    const val TAPER_RATIO = 0.25
    const val BLOCK_RATIO = 0.45
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateSlippageBudgetGuard(input: SlippageBudgetInput): SlippageBudgetResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return SlippageBudgetResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                totalSlippageBps = 0.0,
                feeBps = 0.0,
                netEdgeBps = 0.0,
                slippageToEdgeRatio = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val feeBps = input.roundTripFeeBps
        val taperRatio = input.taperRatioThreshold
        val blockRatio = input.blockRatioThreshold

        if (
            !input.entrySlippageBps.isFinite() ||
            !input.exitSlippageBps.isFinite() ||
            !input.expectedTpEdgeBps.isFinite() ||
            !feeBps.isFinite() ||
            !taperRatio.isFinite() ||
            !blockRatio.isFinite() ||
            input.entrySlippageBps < 0.0 ||
            input.exitSlippageBps < 0.0 ||
            feeBps < 0.0 ||
            input.expectedTpEdgeBps <= 0.0 ||
            taperRatio <= 0.0 ||
            blockRatio <= taperRatio
        ) {
            return SlippageBudgetResult(
                allowed = false,
                band = "INVALID_SLIPPAGE_INPUT",
                reason = "INVALID_SLIPPAGE_PARAMS",
                totalSlippageBps = 0.0,
                feeBps = 0.0,
                netEdgeBps = 0.0,
                slippageToEdgeRatio = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val totalSlippageBps = input.entrySlippageBps + input.exitSlippageBps
        val netEdgeBps = input.expectedTpEdgeBps - totalSlippageBps - feeBps
        val slippageToEdgeRatio = totalSlippageBps / input.expectedTpEdgeBps

        if (
            !totalSlippageBps.isFinite() ||
            !netEdgeBps.isFinite() ||
            !slippageToEdgeRatio.isFinite()
        ) {
            return SlippageBudgetResult(
                allowed = false,
                band = "INVALID_SLIPPAGE_INPUT",
                reason = "INVALID_SLIPPAGE_PARAMS",
                totalSlippageBps = 0.0,
                feeBps = 0.0,
                netEdgeBps = 0.0,
                slippageToEdgeRatio = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (netEdgeBps <= 0.0) {
            return SlippageBudgetResult(
                allowed = false,
                band = "SLIPPAGE_BUDGET_BLOCKED",
                reason = "NEGATIVE_NET_EDGE_BLOCK",
                totalSlippageBps = totalSlippageBps,
                feeBps = feeBps,
                netEdgeBps = netEdgeBps,
                slippageToEdgeRatio = slippageToEdgeRatio,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (slippageToEdgeRatio > blockRatio) {
            return SlippageBudgetResult(
                allowed = false,
                band = "SLIPPAGE_BUDGET_BLOCKED",
                reason = "SLIPPAGE_BUDGET_EXCEEDED",
                totalSlippageBps = totalSlippageBps,
                feeBps = feeBps,
                netEdgeBps = netEdgeBps,
                slippageToEdgeRatio = slippageToEdgeRatio,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (slippageToEdgeRatio > taperRatio) {
            return SlippageBudgetResult(
                allowed = true,
                band = "SLIPPAGE_TAPER_HALF",
                reason = "SLIPPAGE_BUDGET_TAPER",
                totalSlippageBps = totalSlippageBps,
                feeBps = feeBps,
                netEdgeBps = netEdgeBps,
                slippageToEdgeRatio = slippageToEdgeRatio,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return SlippageBudgetResult(
            allowed = true,
            band = "CLEAR_FULL",
            reason = null,
            totalSlippageBps = totalSlippageBps,
            feeBps = feeBps,
            netEdgeBps = netEdgeBps,
            slippageToEdgeRatio = slippageToEdgeRatio,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
