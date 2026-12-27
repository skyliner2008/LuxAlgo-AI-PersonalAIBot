package com.personalaibot.trading.state

import kotlin.math.abs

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

    fun resolveDeltaClusterAndSign(rawSymbol: String, side: String): Pair<String, Int> {
        val cluster = QuantRiskGuards.resolveCorrelationCluster(rawSymbol)
        val isLong = side.equals("buy", ignoreCase = true) || side.equals("long", ignoreCase = true)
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
}
