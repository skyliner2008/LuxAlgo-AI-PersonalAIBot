package com.personalaibot.trading.state

import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class LiquidityTierProfile(
    val tier: String,
    val halfSpreadBps: Double,
    val impactCoeffBps: Double,
    val maxDepthShare: Double,
    val taperImpactBps: Double,
    val blockImpactBps: Double,
)

data class DepthImpactGuardInput(
    val tier: String,
    val orderNotionalUsd: Double,
    val topOfBookDepthUsd: Double,
    val orderType: String = "market",
    val halfSpreadBps: Double? = null,
    val maxDepthShare: Double? = null,
    val taperImpactBps: Double? = null,
    val blockImpactBps: Double? = null,
    val baseRiskMultiplier: Double = 1.0,
    val taperMultiplier: Double = QuantDepthImpactGuard.DEFAULT_TAPER_MULTIPLIER,
    val autoCapToMaxDepth: Boolean = false,
    val isReduceOnly: Boolean = false,
)

data class DepthImpactGuardResult(
    val tier: String,
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val orderNotionalUsd: Double,
    val finalNotionalUsd: Double,
    val maxAllowedByDepthUsd: Double,
    val depthRatio: Double,
    val estimatedImpactBps: Double,
    val finalImpactBps: Double,
    val taperApplied: Boolean,
    val clampedToDepthCap: Boolean,
    val exemptedReduceOnly: Boolean,
    val riskMultiplier: Double,
)

/**
 * Liquidity-Tier Orderbook Depth Impact Guard (`TIER_1` / `TIER_2` / `TIER_3`).
 * Estimates temporary market-impact bps against top-of-book depth using a
 * deterministic square-root impact model (`halfSpread + coeff * sqrt(order / depth)`),
 * tapering (`0.5x`), auto-capping (exact inverse curve), or blocking oversized
 * market orders. Passive limit orders and `reduceOnly` exits are exempt.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/depth-impact-guard.ts`.
 */
internal object QuantDepthImpactGuard {
    const val DEFAULT_TAPER_MULTIPLIER = 0.5

    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    private fun normalizeTier(raw: String): String =
        when (val t = HIDDEN_CHARS_RE.replace(raw, "").trim().uppercase()) {
            "TIER_1", "TIER_2", "TIER_3" -> t
            else -> "TIER_2"
        }

    fun resolveLiquidityTierProfile(tier: String): LiquidityTierProfile = when (normalizeTier(tier)) {
        "TIER_1" -> LiquidityTierProfile("TIER_1", 1.0, 8.0, 0.25, 6.0, 15.0)
        "TIER_3" -> LiquidityTierProfile("TIER_3", 5.0, 35.0, 0.15, 15.0, 40.0)
        else -> LiquidityTierProfile("TIER_2", 2.5, 18.0, 0.2, 10.0, 25.0)
    }

    fun evaluateDepthImpactGuard(input: DepthImpactGuardInput): DepthImpactGuardResult {
        val tier = normalizeTier(input.tier)
        val profile = resolveLiquidityTierProfile(tier)
        val cleanOrder = if (input.orderNotionalUsd.isFinite() && input.orderNotionalUsd > 0.0) {
            input.orderNotionalUsd
        } else {
            0.0
        }
        val cleanDepth = if (input.topOfBookDepthUsd.isFinite() && input.topOfBookDepthUsd > 0.0) {
            input.topOfBookDepthUsd
        } else {
            0.0
        }
        val isLimit = HIDDEN_CHARS_RE.replace(input.orderType, "").trim().lowercase() == "limit"
        val halfSpreadBps = input.halfSpreadBps?.takeIf { it.isFinite() && it >= 0.0 } ?: profile.halfSpreadBps
        val maxDepthShare = input.maxDepthShare?.takeIf { it.isFinite() && it > 0.0 && it <= 1.0 } ?: profile.maxDepthShare
        val taperImpactBps = input.taperImpactBps?.takeIf { it.isFinite() && it > 0.0 } ?: profile.taperImpactBps
        val blockImpactBps = input.blockImpactBps?.takeIf { it.isFinite() }?.let { max(taperImpactBps, it) }
            ?: max(taperImpactBps, profile.blockImpactBps)
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperMult = if (input.taperMultiplier.isFinite() && input.taperMultiplier > 0.0 && input.taperMultiplier <= 1.0) {
            input.taperMultiplier
        } else {
            DEFAULT_TAPER_MULTIPLIER
        }

        val maxAllowedByDepthUsd = cleanDepth * maxDepthShare
        val depthRatio = if (cleanDepth > 0.0 && cleanOrder > 0.0) cleanOrder / cleanDepth else 0.0
        val rawImpactBps = if (cleanDepth > 0.0 && cleanOrder > 0.0) {
            halfSpreadBps + profile.impactCoeffBps * sqrt(depthRatio)
        } else {
            0.0
        }

        if (cleanOrder <= 1e-9) {
            return DepthImpactGuardResult(
                tier, true, "ZERO_ORDER", null, 0.0, 0.0, maxAllowedByDepthUsd,
                0.0, 0.0, 0.0, false, false, false, safeBase,
            )
        }
        if (input.isReduceOnly) {
            val imp = if (isLimit) 0.0 else rawImpactBps
            return DepthImpactGuardResult(
                tier, true, "REDUCE_ONLY_EXEMPT", null, cleanOrder, cleanOrder, maxAllowedByDepthUsd,
                depthRatio, imp, imp, false, false, true, 1.0,
            )
        }
        if (isLimit) {
            return DepthImpactGuardResult(
                tier, true, "PASSIVE_LIMIT", null, cleanOrder, cleanOrder, maxAllowedByDepthUsd,
                depthRatio, 0.0, 0.0, false, false, false, safeBase,
            )
        }
        if (cleanDepth <= 1e-9) {
            return DepthImpactGuardResult(
                tier, false, "NO_LIQUIDITY_BLOCK", "EMPTY_ORDERBOOK_DEPTH", cleanOrder, 0.0, 0.0,
                0.0, 0.0, 0.0, false, false, false, 0.0,
            )
        }

        val exceedsImpactBlock = rawImpactBps + 1e-9 >= blockImpactBps
        val exceedsDepthShare = cleanOrder > maxAllowedByDepthUsd + 1e-6
        if (exceedsImpactBlock || exceedsDepthShare) {
            val impactHeadroom = max(0.0, blockImpactBps - halfSpreadBps)
            val ratio = if (profile.impactCoeffBps > 0.0) impactHeadroom / profile.impactCoeffBps else 0.0
            val capUsd = min(maxAllowedByDepthUsd, cleanDepth * (ratio * ratio))
            if (input.autoCapToMaxDepth && capUsd > 1e-6) {
                val cappedImpact = halfSpreadBps + profile.impactCoeffBps * sqrt(capUsd / cleanDepth)
                return DepthImpactGuardResult(
                    tier, true, "DEPTH_CAPPED", "DEPTH_IMPACT_CAPPED", cleanOrder, capUsd, maxAllowedByDepthUsd,
                    depthRatio, rawImpactBps, cappedImpact, false, true, false, safeBase * (capUsd / cleanOrder),
                )
            }
            return DepthImpactGuardResult(
                tier, false, "DEPTH_IMPACT_BLOCK",
                if (exceedsImpactBlock) "IMPACT_BPS_EXCEEDED" else "TOP_OF_BOOK_SHARE_EXCEEDED",
                cleanOrder, 0.0, maxAllowedByDepthUsd, depthRatio, rawImpactBps, 0.0,
                false, false, false, 0.0,
            )
        }

        if (rawImpactBps + 1e-9 >= taperImpactBps) {
            val taperedNotional = cleanOrder * safeTaperMult
            val taperedImpact = halfSpreadBps + profile.impactCoeffBps * sqrt(taperedNotional / cleanDepth)
            return DepthImpactGuardResult(
                tier, true, "DEPTH_IMPACT_TAPER", "IMPACT_BPS_TAPER", cleanOrder, taperedNotional, maxAllowedByDepthUsd,
                depthRatio, rawImpactBps, taperedImpact, true, false, false, safeBase * safeTaperMult,
            )
        }

        return DepthImpactGuardResult(
            tier, true, "DEPTH_ACCEPTABLE", null, cleanOrder, cleanOrder, maxAllowedByDepthUsd,
            depthRatio, rawImpactBps, rawImpactBps, false, false, false, safeBase,
        )
    }
}
