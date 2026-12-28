package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class PortfolioVolPosition(
    val symbol: String,
    val side: String,
    val notionalUsd: Double,
    val annualVolPct: Double,
)

data class PortfolioVolBudgetInput(
    val equity: Double,
    val existingPositions: List<PortfolioVolPosition>,
    val candidate: PortfolioVolPosition,
    val maxPortfolioAnnualVolPct: Double = QuantPortfolioVolBudget.DEFAULT_MAX_PORTFOLIO_ANNUAL_VOL_PCT,
    val sameClusterCorrelation: Double = QuantPortfolioVolBudget.DEFAULT_SAME_CLUSTER_CORR,
    val crossClusterCorrelation: Double = QuantPortfolioVolBudget.DEFAULT_CROSS_CLUSTER_CORR,
    val minTaperScale: Double = QuantPortfolioVolBudget.DEFAULT_MIN_TAPER_SCALE,
    val taperEnabled: Boolean = true,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class PortfolioVolBudgetResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val candidateCluster: String,
    val currentPortfolioVolPct: Double,
    val projectedPortfolioVolPct: Double,
    val finalPortfolioVolPct: Double,
    val marginalVolPct: Double,
    val maxPortfolioAnnualVolPct: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val finalNotionalUsd: Double,
    val hedgeReducedRisk: Boolean,
    val exemptedExit: Boolean,
)

/**
 * Correlation-Adjusted Portfolio Volatility Budget Guard.
 * Reuses `QuantCorrelationAndOrderGuards.resolveCorrelationCluster` in a strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/portfolio-vol-budget.ts`.
 */
internal object QuantPortfolioVolBudget {
    const val DEFAULT_MAX_PORTFOLIO_ANNUAL_VOL_PCT = 15.0
    const val DEFAULT_SAME_CLUSTER_CORR = 0.85
    const val DEFAULT_CROSS_CLUSTER_CORR = 0.20
    const val DEFAULT_MIN_TAPER_SCALE = 0.25

    private fun clampUnit(value: Double, fallback: Double): Double =
        if (!value.isFinite()) fallback else max(0.0, min(1.0, value))

    private fun signedVolContrib(pos: PortfolioVolPosition, equity: Double): Double {
        val sign = if (pos.side.equals("short", ignoreCase = true)) -1.0 else 1.0
        return sign * (abs(pos.notionalUsd) / equity) * pos.annualVolPct
    }

    private fun pairCorr(
        clusterA: String,
        clusterB: String,
        sameClusterCorr: Double,
        crossClusterCorr: Double,
    ): Double = if (clusterA.isNotEmpty() && clusterA == clusterB) sameClusterCorr else crossClusterCorr

    fun evaluatePortfolioVolBudget(input: PortfolioVolBudgetInput): PortfolioVolBudgetResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val maxVolPct = if (input.maxPortfolioAnnualVolPct.isFinite() && input.maxPortfolioAnnualVolPct > 0.0) {
            input.maxPortfolioAnnualVolPct
        } else DEFAULT_MAX_PORTFOLIO_ANNUAL_VOL_PCT
        val sameCorr = clampUnit(input.sameClusterCorrelation, DEFAULT_SAME_CLUSTER_CORR)
        val crossCorr = clampUnit(input.crossClusterCorrelation, DEFAULT_CROSS_CLUSTER_CORR)
        val minTaperScale = if (input.minTaperScale.isFinite() && input.minTaperScale > 0.0 && input.minTaperScale <= 1.0) {
            input.minTaperScale
        } else DEFAULT_MIN_TAPER_SCALE
        val isExit = input.isReduceOnly || input.isStopExit
        val candidateCluster = QuantCorrelationAndOrderGuards.resolveCorrelationCluster(input.candidate.symbol)
        val candidateNotional = if (input.candidate.notionalUsd.isFinite() && input.candidate.notionalUsd >= 0.0) {
            input.candidate.notionalUsd
        } else 0.0

        if (isExit) {
            return PortfolioVolBudgetResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = 0.0,
                projectedPortfolioVolPct = 0.0,
                finalPortfolioVolPct = 0.0,
                marginalVolPct = 0.0,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                finalNotionalUsd = candidateNotional,
                hedgeReducedRisk = false,
                exemptedExit = true,
            )
        }

        val invalidEquity = !input.equity.isFinite() || input.equity <= 0.0
        val invalidCandidate = !input.candidate.notionalUsd.isFinite() ||
            input.candidate.notionalUsd < 0.0 ||
            !input.candidate.annualVolPct.isFinite() ||
            input.candidate.annualVolPct < 0.0
        val cleanExisting = mutableListOf<Pair<String, PortfolioVolPosition>>()
        var invalidExisting = false
        for (pos in input.existingPositions) {
            if (!pos.notionalUsd.isFinite() || !pos.annualVolPct.isFinite() || pos.annualVolPct < 0.0) {
                invalidExisting = true
                break
            }
            if (abs(pos.notionalUsd) <= 1e-6) continue
            cleanExisting.add(QuantCorrelationAndOrderGuards.resolveCorrelationCluster(pos.symbol) to pos)
        }

        if (invalidEquity || invalidCandidate || invalidExisting) {
            return PortfolioVolBudgetResult(
                allowed = false,
                band = "INVALID_VOL_BUDGET_INPUT",
                reason = "INVALID_PORTFOLIO_VOL_INPUT",
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = 0.0,
                projectedPortfolioVolPct = 0.0,
                finalPortfolioVolPct = 0.0,
                marginalVolPct = 0.0,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                finalNotionalUsd = 0.0,
                hedgeReducedRisk = false,
                exemptedExit = false,
            )
        }

        val contribs = cleanExisting.map { signedVolContrib(it.second, input.equity) }
        var var0 = 0.0
        for (i in contribs.indices) {
            val xi = contribs[i]
            val ci = cleanExisting[i].first
            for (j in contribs.indices) {
                val rho = if (i == j) 1.0 else pairCorr(ci, cleanExisting[j].first, sameCorr, crossCorr)
                var0 += xi * contribs[j] * rho
            }
        }
        var0 = max(0.0, var0)
        val currentVolPct = sqrt(var0)

        if (candidateNotional <= 1e-6 || input.candidate.annualVolPct <= 1e-9) {
            return PortfolioVolBudgetResult(
                allowed = true,
                band = "CLEAR_FULL",
                reason = null,
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = currentVolPct,
                projectedPortfolioVolPct = currentVolPct,
                finalPortfolioVolPct = currentVolPct,
                marginalVolPct = 0.0,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                finalNotionalUsd = candidateNotional,
                hedgeReducedRisk = false,
                exemptedExit = false,
            )
        }

        val xc = signedVolContrib(input.candidate, input.equity)
        var cov = 0.0
        for (i in contribs.indices) {
            val rho = pairCorr(cleanExisting[i].first, candidateCluster, sameCorr, crossCorr)
            cov += contribs[i] * xc * rho
        }
        val varC = xc * xc
        val varP = max(0.0, var0 + 2.0 * cov + varC)
        val projectedVolPct = sqrt(varP)
        val marginalVolPct = projectedVolPct - currentVolPct
        val hedgeReducedRisk = marginalVolPct < -1e-9

        if (projectedVolPct <= maxVolPct + 1e-9) {
            return PortfolioVolBudgetResult(
                allowed = true,
                band = "CLEAR_FULL",
                reason = null,
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = currentVolPct,
                projectedPortfolioVolPct = projectedVolPct,
                finalPortfolioVolPct = projectedVolPct,
                marginalVolPct = marginalVolPct,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                finalNotionalUsd = candidateNotional,
                hedgeReducedRisk = hedgeReducedRisk,
                exemptedExit = false,
            )
        }

        if (hedgeReducedRisk) {
            return PortfolioVolBudgetResult(
                allowed = true,
                band = "HEDGE_VOL_REDUCTION",
                reason = null,
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = currentVolPct,
                projectedPortfolioVolPct = projectedVolPct,
                finalPortfolioVolPct = projectedVolPct,
                marginalVolPct = marginalVolPct,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                finalNotionalUsd = candidateNotional,
                hedgeReducedRisk = true,
                exemptedExit = false,
            )
        }

        val maxVar = maxVolPct * maxVolPct
        if (var0 >= maxVar - 1e-12 || !input.taperEnabled) {
            return PortfolioVolBudgetResult(
                allowed = false,
                band = "VOL_BUDGET_BLOCKED",
                reason = "PORTFOLIO_VOL_BUDGET_EXCEEDED",
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = currentVolPct,
                projectedPortfolioVolPct = projectedVolPct,
                finalPortfolioVolPct = currentVolPct,
                marginalVolPct = marginalVolPct,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                finalNotionalUsd = 0.0,
                hedgeReducedRisk = false,
                exemptedExit = false,
            )
        }

        val b = 2.0 * cov
        val c = var0 - maxVar
        val disc = max(0.0, b * b - 4.0 * varC * c)
        val sStar = max(0.0, min(1.0, (-b + sqrt(disc)) / (2.0 * varC)))
        if (sStar < minTaperScale - 1e-9) {
            return PortfolioVolBudgetResult(
                allowed = false,
                band = "VOL_BUDGET_BLOCKED",
                reason = "PORTFOLIO_VOL_BUDGET_EXCEEDED",
                candidateCluster = candidateCluster,
                currentPortfolioVolPct = currentVolPct,
                projectedPortfolioVolPct = projectedVolPct,
                finalPortfolioVolPct = currentVolPct,
                marginalVolPct = marginalVolPct,
                maxPortfolioAnnualVolPct = maxVolPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                finalNotionalUsd = 0.0,
                hedgeReducedRisk = false,
                exemptedExit = false,
            )
        }

        val scaleFactor = min(1.0, max(minTaperScale, sStar))
        val finalVolPct = sqrt(max(0.0, var0 + 2.0 * cov * scaleFactor + varC * scaleFactor * scaleFactor))
        return PortfolioVolBudgetResult(
            allowed = true,
            band = "VOL_BUDGET_TAPERED",
            reason = "PORTFOLIO_VOL_BUDGET_TAPERED",
            candidateCluster = candidateCluster,
            currentPortfolioVolPct = currentVolPct,
            projectedPortfolioVolPct = projectedVolPct,
            finalPortfolioVolPct = finalVolPct,
            marginalVolPct = marginalVolPct,
            maxPortfolioAnnualVolPct = maxVolPct,
            scaleFactor = scaleFactor,
            riskMultiplier = safeBase * scaleFactor,
            finalNotionalUsd = candidateNotional * scaleFactor,
            hedgeReducedRisk = false,
            exemptedExit = false,
        )
    }
}
