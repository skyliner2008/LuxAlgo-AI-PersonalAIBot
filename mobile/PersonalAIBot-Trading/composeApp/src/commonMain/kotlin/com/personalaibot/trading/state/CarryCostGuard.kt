package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max

data class CarryCostGuardInput(
    val assetClass: String,
    val side: String,
    val expectedHoldHours: Double,
    val expectedTpBps: Double,
    val fundingRateBpsPer8h: Double = 0.0,
    val overnightSwapBpsPerNight: Double = 0.0,
    val isTripleSwapDay: Boolean = false,
    val baseRiskMultiplier: Double = 1.0,
    val taperEdgeShare: Double = QuantCarryCostGuard.DEFAULT_TAPER_EDGE_SHARE,
    val blockEdgeShare: Double = QuantCarryCostGuard.DEFAULT_BLOCK_EDGE_SHARE,
    val taperMultiplier: Double = QuantCarryCostGuard.DEFAULT_TAPER_MULTIPLIER,
    val isReduceOnly: Boolean = false,
)

data class CarryCostGuardResult(
    val assetClass: String,
    val carryEvents: Int,
    val signedCarryBps: Double,
    val adverseCarryBps: Double,
    val edgeErosionRatio: Double,
    val band: String,
    val taperApplied: Boolean,
    val exemptedReduceOnly: Boolean,
    val allowed: Boolean,
    val riskMultiplier: Double,
    val reason: String?,
)

/**
 * Funding-Rate & Overnight-Swap Carry Guard.
 * Tapers (`0.5x`) or blocks (`0x`) new entries when cumulative perp 8h funding
 * or FX/metals overnight swap (incl. Wednesday `3x` triple swap) erodes expected
 * take-profit edge beyond deterministic thresholds (`15%` taper / `35%` block).
 * Exempts `reduceOnly` exits so open risk can always be closed cleanly.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/carry-guard.ts`.
 */
internal object QuantCarryCostGuard {
    const val CRYPTO_INTERVAL_HOURS = 8.0
    const val FX_NIGHT_HOURS = 24.0
    const val DEFAULT_TAPER_EDGE_SHARE = 0.15
    const val DEFAULT_BLOCK_EDGE_SHARE = 0.35
    const val DEFAULT_TAPER_MULTIPLIER = 0.5

    private fun clamp01(value: Double): Double = when {
        !value.isFinite() || value <= 0.0 -> 0.0
        value >= 1.0 -> 1.0
        else -> value
    }

    fun evaluateCarryCostGuard(input: CarryCostGuardInput): CarryCostGuardResult {
        val clsRaw = input.assetClass.trim().lowercase()
        val assetClass = if (clsRaw == "crypto" || clsRaw == "fx" || clsRaw == "metals") clsRaw else "equity"
        val sideRaw = input.side.trim().lowercase()
        val isLong = sideRaw == "buy" || sideRaw == "long"
        val cleanHoldHours = if (input.expectedHoldHours.isFinite() && input.expectedHoldHours > 0.0) {
            input.expectedHoldHours
        } else {
            0.0
        }
        val cleanTpBps = if (input.expectedTpBps.isFinite() && input.expectedTpBps > 0.0) {
            input.expectedTpBps
        } else {
            0.0
        }
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperShare = if (input.taperEdgeShare.isFinite() && input.taperEdgeShare > 0.0) {
            clamp01(input.taperEdgeShare)
        } else {
            DEFAULT_TAPER_EDGE_SHARE
        }
        val safeBlockShare = if (input.blockEdgeShare.isFinite()) {
            max(safeTaperShare, clamp01(input.blockEdgeShare))
        } else {
            max(safeTaperShare, DEFAULT_BLOCK_EDGE_SHARE)
        }
        val safeTaperMult = if (input.taperMultiplier.isFinite() && input.taperMultiplier > 0.0 && input.taperMultiplier <= 1.0) {
            input.taperMultiplier
        } else {
            DEFAULT_TAPER_MULTIPLIER
        }
        val epsilon = 1e-9

        var carryEvents = 0
        var signedCarryBps = 0.0
        when (assetClass) {
            "crypto" -> {
                carryEvents = floor(cleanHoldHours / CRYPTO_INTERVAL_HOURS).toInt()
                val rate = if (input.fundingRateBpsPer8h.isFinite()) input.fundingRateBpsPer8h else 0.0
                signedCarryBps = (if (isLong) rate else -rate) * carryEvents.toDouble()
            }
            "fx", "metals" -> {
                val rawNights = floor(cleanHoldHours / FX_NIGHT_HOURS).toInt()
                carryEvents = if (rawNights > 0) {
                    if (input.isTripleSwapDay) rawNights + 2 else rawNights
                } else {
                    0
                }
                val rate = if (input.overnightSwapBpsPerNight.isFinite()) input.overnightSwapBpsPerNight else 0.0
                signedCarryBps = rate * carryEvents.toDouble()
            }
        }

        val adverseCarryBps = max(0.0, signedCarryBps)
        val edgeErosionRatio = when {
            cleanTpBps > 0.0 -> adverseCarryBps / cleanTpBps
            adverseCarryBps > 0.0 -> 1.0
            else -> 0.0
        }

        return when {
            input.isReduceOnly -> CarryCostGuardResult(
                assetClass, carryEvents, signedCarryBps, adverseCarryBps, edgeErosionRatio,
                "REDUCE_ONLY_EXEMPT", false, true, true, 1.0, null,
            )
            adverseCarryBps <= epsilon -> CarryCostGuardResult(
                assetClass, carryEvents, signedCarryBps, adverseCarryBps, edgeErosionRatio,
                if (signedCarryBps < -epsilon) "CARRY_CREDIT" else "NO_CARRY_DRAG",
                false, false, true, safeBase, null,
            )
            cleanTpBps <= epsilon || edgeErosionRatio + epsilon >= safeBlockShare -> CarryCostGuardResult(
                assetClass, carryEvents, signedCarryBps, adverseCarryBps, edgeErosionRatio,
                "CARRY_EDGE_BLOCK", false, false, false, 0.0, "CARRY_EROSION_BLOCK",
            )
            edgeErosionRatio + epsilon >= safeTaperShare -> CarryCostGuardResult(
                assetClass, carryEvents, signedCarryBps, adverseCarryBps, edgeErosionRatio,
                "CARRY_EDGE_TAPER", true, false, true, safeBase * safeTaperMult, "CARRY_EROSION_TAPER",
            )
            else -> CarryCostGuardResult(
                assetClass, carryEvents, signedCarryBps, adverseCarryBps, edgeErosionRatio,
                "CARRY_ACCEPTABLE", false, false, true, safeBase, null,
            )
        }
    }
}
