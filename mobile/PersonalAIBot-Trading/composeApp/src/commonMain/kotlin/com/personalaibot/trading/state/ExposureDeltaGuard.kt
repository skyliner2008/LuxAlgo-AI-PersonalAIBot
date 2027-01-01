package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

data class PyramidingScaleInResult(
    val allowed: Boolean,
    val isScaleIn: Boolean,
    val reason: String?,
    val unrealizedR: Double,
    val stopProtectedAtBreakeven: Boolean,
    val nextScaleInLeg: Int,
    val maxAddNotionalUsd: Double,
    val recommendedAddNotionalUsd: Double,
)

data class ClusterNetDeltaResult(
    val allowed: Boolean,
    val reason: String?,
    val deltaCluster: String,
    val sideSign: Int,
    val currentNetDeltaUsd: Double,
    val projectedNetDeltaUsd: Double,
    val absProjectedNetDeltaPct: Double,
    val maxClusterNetDeltaPct: Double,
    val maxClusterNetDeltaUsd: Double,
    val headroomUsd: Double,
    val isRiskReducing: Boolean,
    val exemptedReduceOnly: Boolean,
)

/**
 * Directional Net-Delta & Correlated-Cluster Exposure Cap Guard.
 * Maps opposite-quoted FX pairs (`EURUSD` vs `USDJPY`) into one unified `FX_USD` delta sign
 * and groups correlated crypto/equity/metals legs so hidden directional concentration cannot slip past
 * single-cluster count checks. Risk-reducing hedges and `reduceOnly` closes are never trapped.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/exposure-guard.ts`.
 */
internal object QuantExposureDeltaGuard {
    const val DEFAULT_MAX_CRYPTO_NET_DELTA_PCT = 35.0
    const val DEFAULT_MAX_FX_USD_NET_DELTA_PCT = 30.0
    const val DEFAULT_MAX_METALS_NET_DELTA_PCT = 30.0
    const val DEFAULT_MAX_EQUITY_BETA_NET_DELTA_PCT = 40.0
    const val DEFAULT_MAX_CLUSTER_NET_DELTA_PCT = 35.0
    private val HIDDEN_CHARS_RE =
        Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    fun resolveDeltaClusterAndSign(rawSymbol: String, side: String): Pair<String, Int> {
        val cluster = QuantRiskGuards.resolveCorrelationCluster(rawSymbol)
        val s = side.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
        val isLong = s == "buy" || s == "long"
        return when (cluster) {
            "CRYPTO_MAJOR" -> "CRYPTO_BETA" to if (isLong) 1 else -1
            "FX_LONG_USD" -> "FX_USD" to if (isLong) 1 else -1
            "FX_ANTI_USD" -> "FX_USD" to if (isLong) -1 else 1
            "US_TECH_MEGA", "US_INDEX" -> "EQUITY_BETA" to if (isLong) 1 else -1
            else -> cluster to if (isLong) 1 else -1
        }
    }

    fun resolveMaxClusterNetDeltaPct(deltaCluster: String): Double = when (deltaCluster) {
        "CRYPTO_BETA" -> DEFAULT_MAX_CRYPTO_NET_DELTA_PCT
        "FX_USD" -> DEFAULT_MAX_FX_USD_NET_DELTA_PCT
        "METALS" -> DEFAULT_MAX_METALS_NET_DELTA_PCT
        "EQUITY_BETA" -> DEFAULT_MAX_EQUITY_BETA_NET_DELTA_PCT
        else -> DEFAULT_MAX_CLUSTER_NET_DELTA_PCT
    }

    fun evaluateClusterNetDeltaGuard(
        equity: Double,
        symbol: String,
        side: String,
        proposedNotionalUsd: Double,
        positions: List<PortfolioExposurePosition>,
        maxClusterNetDeltaPctOverride: Double? = null,
        isReduceOnly: Boolean = false,
    ): ClusterNetDeltaResult {
        val safeEquity = if (equity.isFinite() && equity > 0.0) equity else 0.0
        val cleanProposed = if (proposedNotionalUsd.isFinite() && proposedNotionalUsd > 0.0) proposedNotionalUsd else 0.0
        val (deltaCluster, sideSign) = resolveDeltaClusterAndSign(symbol, side)
        val maxClusterNetDeltaPct = if (
            maxClusterNetDeltaPctOverride != null &&
            maxClusterNetDeltaPctOverride.isFinite() &&
            maxClusterNetDeltaPctOverride > 0.0
        ) {
            maxClusterNetDeltaPctOverride
        } else {
            resolveMaxClusterNetDeltaPct(deltaCluster)
        }
        val maxClusterNetDeltaUsd = safeEquity * (maxClusterNetDeltaPct / 100.0)

        var currentNetDeltaUsd = 0.0
        if (deltaCluster.isNotEmpty()) {
            for (pos in positions) {
                if (!pos.notionalUsd.isFinite() || abs(pos.notionalUsd) <= 1e-6) continue
                val (posCluster, posSign) = resolveDeltaClusterAndSign(pos.symbol, pos.side)
                if (posCluster == deltaCluster) {
                    currentNetDeltaUsd += posSign * abs(pos.notionalUsd)
                }
            }
        }

        val projectedNetDeltaUsd = currentNetDeltaUsd + sideSign * cleanProposed
        val absCurrent = abs(currentNetDeltaUsd)
        val absProjected = abs(projectedNetDeltaUsd)
        val isRiskReducing = cleanProposed > 0.0 && absProjected < absCurrent - 1e-6
        val absProjectedNetDeltaPct = if (safeEquity > 0.0) {
            (absProjected / safeEquity) * 100.0
        } else if (absProjected > 0.0) {
            Double.POSITIVE_INFINITY
        } else {
            0.0
        }
        val headroomUsd = (maxClusterNetDeltaUsd - absCurrent).coerceAtLeast(0.0)
        val wouldExceed = cleanProposed > 0.0 && !isRiskReducing && absProjected > maxClusterNetDeltaUsd + 1e-6

        if (isReduceOnly) {
            return ClusterNetDeltaResult(
                allowed = true,
                reason = null,
                deltaCluster = deltaCluster,
                sideSign = sideSign,
                currentNetDeltaUsd = currentNetDeltaUsd,
                projectedNetDeltaUsd = projectedNetDeltaUsd,
                absProjectedNetDeltaPct = absProjectedNetDeltaPct,
                maxClusterNetDeltaPct = maxClusterNetDeltaPct,
                maxClusterNetDeltaUsd = maxClusterNetDeltaUsd,
                headroomUsd = headroomUsd,
                isRiskReducing = isRiskReducing,
                exemptedReduceOnly = wouldExceed,
            )
        }
        return ClusterNetDeltaResult(
            allowed = !wouldExceed,
            reason = if (wouldExceed) "CLUSTER_NET_DELTA_CAP_EXCEEDED" else null,
            deltaCluster = deltaCluster,
            sideSign = sideSign,
            currentNetDeltaUsd = currentNetDeltaUsd,
            projectedNetDeltaUsd = projectedNetDeltaUsd,
            absProjectedNetDeltaPct = absProjectedNetDeltaPct,
            maxClusterNetDeltaPct = maxClusterNetDeltaPct,
            maxClusterNetDeltaUsd = maxClusterNetDeltaUsd,
            headroomUsd = headroomUsd,
            isRiskReducing = isRiskReducing,
            exemptedReduceOnly = false,
        )
    }

    const val DEFAULT_MIN_PYRAMID_GAIN_R = 1.0
    const val DEFAULT_MAX_PYRAMID_LEGS = 2
    const val DEFAULT_PYRAMID_DECAY_FACTOR = 0.5

    private fun normalizePosSide(side: String?): String? {
        if (side.isNullOrBlank()) return null
        val s = side.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
        return when (s) {
            "buy", "long" -> "long"
            "sell", "short" -> "short"
            else -> null
        }
    }

    fun evaluatePyramidingScaleInGuard(
        orderSide: String,
        positionSide: String?,
        entryPrice: Double,
        currentPrice: Double,
        initialStopPrice: Double,
        currentStopPrice: Double,
        baseNotionalUsd: Double,
        proposedAddNotionalUsd: Double,
        existingScaleInLegs: Int = 0,
        minGainR: Double = DEFAULT_MIN_PYRAMID_GAIN_R,
        maxScaleInLegs: Int = DEFAULT_MAX_PYRAMID_LEGS,
        decayFactor: Double = DEFAULT_PYRAMID_DECAY_FACTOR,
    ): PyramidingScaleInResult {
        val orderDir = normalizePosSide(orderSide)
        val posDir = normalizePosSide(positionSide)
        val cleanAdd = if (proposedAddNotionalUsd.isFinite() && proposedAddNotionalUsd > 0.0) proposedAddNotionalUsd else 0.0
        val cleanBase = if (baseNotionalUsd.isFinite() && baseNotionalUsd > 0.0) baseNotionalUsd else 0.0

        if (posDir == null || cleanBase <= 0.0 || (orderDir != null && orderDir != posDir)) {
            return PyramidingScaleInResult(
                allowed = true,
                isScaleIn = false,
                reason = null,
                unrealizedR = 0.0,
                stopProtectedAtBreakeven = false,
                nextScaleInLeg = 0,
                maxAddNotionalUsd = cleanAdd,
                recommendedAddNotionalUsd = cleanAdd,
            )
        }

        val oneR = abs(entryPrice - initialStopPrice)
        if (
            orderDir == null ||
            !entryPrice.isFinite() || entryPrice <= 0.0 ||
            !currentPrice.isFinite() || currentPrice <= 0.0 ||
            !initialStopPrice.isFinite() || initialStopPrice <= 0.0 ||
            !currentStopPrice.isFinite() || currentStopPrice <= 0.0 ||
            !oneR.isFinite() || oneR <= 1e-9
        ) {
            return PyramidingScaleInResult(
                allowed = false,
                isScaleIn = true,
                reason = "INVALID_PYRAMID_INPUT",
                unrealizedR = 0.0,
                stopProtectedAtBreakeven = false,
                nextScaleInLeg = 0,
                maxAddNotionalUsd = 0.0,
                recommendedAddNotionalUsd = 0.0,
            )
        }

        val legs = max(0, existingScaleInLegs)
        val safeMinGainR = if (minGainR.isFinite() && minGainR > 0.0) minGainR else DEFAULT_MIN_PYRAMID_GAIN_R
        val safeMaxLegs = max(0, floor(maxScaleInLegs.toDouble()).toInt())
        val safeDecay = if (decayFactor.isFinite() && decayFactor > 0.0 && decayFactor <= 1.0) decayFactor else DEFAULT_PYRAMID_DECAY_FACTOR

        val signedMove = if (posDir == "long") currentPrice - entryPrice else entryPrice - currentPrice
        val unrealizedR = signedMove / oneR
        val stopProtectedAtBreakeven = if (posDir == "long") {
            currentStopPrice >= entryPrice - 1e-9
        } else {
            currentStopPrice <= entryPrice + 1e-9
        }
        val maxAddNotionalUsd = cleanBase * safeDecay.pow((legs + 1).toDouble())
        val recommendedAddNotionalUsd = min(cleanAdd, maxAddNotionalUsd)

        val reason: String? = when {
            unrealizedR < -1e-6 -> "ANTI_MARTINGALE_LOSING_POSITION"
            legs >= safeMaxLegs -> "MAX_PYRAMID_LEGS_REACHED"
            unrealizedR < safeMinGainR - 1e-6 -> "MIN_PYRAMID_GAIN_R_NOT_MET"
            !stopProtectedAtBreakeven -> "BREAKEVEN_STOP_REQUIRED"
            cleanAdd > maxAddNotionalUsd + 1e-6 -> "PYRAMID_SIZE_CAP_EXCEEDED"
            else -> null
        }

        return PyramidingScaleInResult(
            allowed = reason == null,
            isScaleIn = true,
            reason = reason,
            unrealizedR = unrealizedR,
            stopProtectedAtBreakeven = stopProtectedAtBreakeven,
            nextScaleInLeg = if (reason == null) legs + 1 else legs,
            maxAddNotionalUsd = maxAddNotionalUsd,
            recommendedAddNotionalUsd = if (reason == null || reason == "PYRAMID_SIZE_CAP_EXCEEDED") recommendedAddNotionalUsd else 0.0,
        )
    }
}
