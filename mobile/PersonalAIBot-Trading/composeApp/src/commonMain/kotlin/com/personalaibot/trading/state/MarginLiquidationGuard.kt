package com.personalaibot.trading.state

import kotlin.math.abs

data class MarginPositionInput(
    val symbol: String,
    val notionalUsd: Double,
)

data class MarginGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val assetClass: String,
    val maxLeverage: Double,
    val usedInitialMarginUsd: Double,
    val maintenanceMarginUsd: Double,
    val requiredInitialMarginUsd: Double,
    val projectedInitialMarginUsd: Double,
    val projectedMaintenanceMarginUsd: Double,
    val freeMarginUsd: Double,
    val projectedFreeMarginUsd: Double,
    val liquidationBufferUsd: Double,
    val liquidationBufferPct: Double,
    val projectedMarginLevelPct: Double?,
)

/**
 * Deterministic asset-class leverage-cap, maintenance-margin & liquidation-buffer pre-trade guard.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/margin-guard.ts`.
 */
internal object QuantMarginGuard {
    const val MAX_LEVERAGE_CRYPTO = 3.0
    const val MAX_LEVERAGE_METALS = 5.0
    const val MAX_LEVERAGE_FX = 10.0
    const val MAX_LEVERAGE_EQUITY = 2.0
    const val DEFAULT_MAINTENANCE_MARGIN_RATIO = 0.5

    /** Resolves asset-class maximum leverage (`crypto 3x`, `metals 5x`, `fx 10x`, `equity 2x`). */
    fun resolveMaxLeverage(rawSymbol: String): Double = when (QuantRiskGuards.resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> MAX_LEVERAGE_CRYPTO
        "metals" -> MAX_LEVERAGE_METALS
        "fx" -> MAX_LEVERAGE_FX
        else -> MAX_LEVERAGE_EQUITY
    }

    /** Evaluates pre-trade leverage cap, maintenance floor (`50%`), free margin, and liquidation buffer. */
    fun evaluateMarginLiquidationGuard(
        equity: Double,
        symbol: String,
        proposedNotionalUsd: Double,
        positions: List<MarginPositionInput>,
        requestedLeverage: Double? = null,
        maintenanceMarginRatio: Double = DEFAULT_MAINTENANCE_MARGIN_RATIO,
    ): MarginGuardResult {
        val assetClass = QuantRiskGuards.resolveLiquidityAssetClass(symbol)
        val maxLeverage = resolveMaxLeverage(symbol)
        val safeEquity = if (equity.isFinite() && equity > 0.0) equity else 0.0
        val cleanProposed = if (proposedNotionalUsd.isFinite() && proposedNotionalUsd > 0.0) proposedNotionalUsd else 0.0
        val safeMaintRatio = if (maintenanceMarginRatio.isFinite() && maintenanceMarginRatio > 0.0 && maintenanceMarginRatio <= 1.0) {
            maintenanceMarginRatio
        } else {
            DEFAULT_MAINTENANCE_MARGIN_RATIO
        }

        var usedInitialMarginUsd = 0.0
        for (pos in positions) {
            if (!pos.notionalUsd.isFinite() || abs(pos.notionalUsd) <= 1e-6) continue
            usedInitialMarginUsd += abs(pos.notionalUsd) / resolveMaxLeverage(pos.symbol)
        }
        val maintenanceMarginUsd = usedInitialMarginUsd * safeMaintRatio
        val requiredInitialMarginUsd = cleanProposed / maxLeverage
        val projectedInitialMarginUsd = usedInitialMarginUsd + requiredInitialMarginUsd
        val projectedMaintenanceMarginUsd = projectedInitialMarginUsd * safeMaintRatio
        val freeMarginUsd = safeEquity - usedInitialMarginUsd
        val projectedFreeMarginUsd = safeEquity - projectedInitialMarginUsd
        val liquidationBufferUsd = safeEquity - projectedMaintenanceMarginUsd
        val liquidationBufferPct = if (safeEquity > 0.0) (liquidationBufferUsd / safeEquity) * 100.0 else 0.0
        val projectedMarginLevelPct = if (projectedInitialMarginUsd > 1e-9) (safeEquity / projectedInitialMarginUsd) * 100.0 else null

        val reason: String? = when {
            safeEquity <= 0.0 -> "INVALID_EQUITY"
            requestedLeverage != null && requestedLeverage.isFinite() && requestedLeverage > maxLeverage + 1e-9 ->
                "LEVERAGE_CAP_EXCEEDED"
            usedInitialMarginUsd > 1e-9 && safeEquity <= maintenanceMarginUsd + 1e-9 ->
                "MARGIN_CALL_ACTIVE"
            cleanProposed > 0.0 && projectedInitialMarginUsd > safeEquity + 1e-9 ->
                "INSUFFICIENT_FREE_MARGIN"
            cleanProposed > 0.0 && safeEquity <= projectedMaintenanceMarginUsd + 1e-9 ->
                "LIQUIDATION_BUFFER_BREACH"
            else -> null
        }

        return MarginGuardResult(
            allowed = reason == null,
            reason = reason,
            assetClass = assetClass,
            maxLeverage = maxLeverage,
            usedInitialMarginUsd = usedInitialMarginUsd,
            maintenanceMarginUsd = maintenanceMarginUsd,
            requiredInitialMarginUsd = requiredInitialMarginUsd,
            projectedInitialMarginUsd = projectedInitialMarginUsd,
            projectedMaintenanceMarginUsd = projectedMaintenanceMarginUsd,
            freeMarginUsd = freeMarginUsd,
            projectedFreeMarginUsd = projectedFreeMarginUsd,
            liquidationBufferUsd = liquidationBufferUsd,
            liquidationBufferPct = liquidationBufferPct,
            projectedMarginLevelPct = projectedMarginLevelPct,
        )
    }
}
