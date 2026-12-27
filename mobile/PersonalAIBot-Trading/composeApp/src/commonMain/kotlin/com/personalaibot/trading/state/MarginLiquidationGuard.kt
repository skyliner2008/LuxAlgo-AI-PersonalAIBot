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

data class DeleveragePositionInput(
    val id: String,
    val symbol: String,
    val side: String,
    val notionalUsd: Double,
    val unrealizedPnlUsd: Double,
)

data class DeleverageAction(
    val positionId: String,
    val symbol: String,
    val side: String,
    val notionalUsd: Double,
    val unrealizedPnlUsd: Double,
    val initialMarginUsd: Double,
    val maintenanceMarginUsd: Double,
    val reason: String,
)

data class DeleverageWaterfallResult(
    val status: String,
    val equity: Double,
    val usedInitialMarginUsd: Double,
    val maintenanceMarginUsd: Double,
    val marginRatioPct: Double?,
    val maintenanceThresholdPct: Double,
    val warningThresholdPct: Double,
    val actions: List<DeleverageAction>,
    val remainingPositionsCount: Int,
    val postDeleverageInitialMarginUsd: Double,
    val postDeleverageMaintenanceMarginUsd: Double,
    val postDeleverageMarginRatioPct: Double?,
    val releasedInitialMarginUsd: Double,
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

    /**
     * Exact parity with Web `evaluateForcedDeleverageWaterfall`: monitors equity vs maintenance
     * threshold (`50%`) and warning (`65%`), closing largest unrealized loss first then highest
     * initial margin release until equity clears remaining maintenance.
     */
    fun evaluateForcedDeleverageWaterfall(
        equity: Double,
        positions: List<DeleveragePositionInput>,
        maintenanceMarginRatio: Double = DEFAULT_MAINTENANCE_MARGIN_RATIO,
        warningMarginRatio: Double? = null,
    ): DeleverageWaterfallResult {
        val safeEquity = if (equity.isFinite() && equity > 0.0) equity else 0.0
        val safeMaintRatio = if (maintenanceMarginRatio.isFinite() && maintenanceMarginRatio > 0.0 && maintenanceMarginRatio <= 1.0) {
            maintenanceMarginRatio
        } else {
            DEFAULT_MAINTENANCE_MARGIN_RATIO
        }
        val safeWarnRatio = if (warningMarginRatio != null && warningMarginRatio.isFinite() && warningMarginRatio >= safeMaintRatio) {
            warningMarginRatio
        } else {
            safeMaintRatio * 1.3
        }

        val active = positions
            .filter { it.notionalUsd.isFinite() && abs(it.notionalUsd) > 1e-6 }
            .map { p ->
                val absNotional = abs(p.notionalUsd)
                val pnl = if (p.unrealizedPnlUsd.isFinite()) p.unrealizedPnlUsd else 0.0
                val init = absNotional / resolveMaxLeverage(p.symbol)
                DeleverageAction(
                    positionId = p.id,
                    symbol = p.symbol,
                    side = p.side.trim().lowercase(),
                    notionalUsd = absNotional,
                    unrealizedPnlUsd = pnl,
                    initialMarginUsd = init,
                    maintenanceMarginUsd = init * safeMaintRatio,
                    reason = if (pnl < -1e-6) "LARGEST_UNREALIZED_LOSS" else "HIGHEST_MARGIN_RELEASE",
                )
            }

        val usedInit = active.sumOf { it.initialMarginUsd }
        val totalMaint = usedInit * safeMaintRatio
        val maintPct = safeMaintRatio * 100.0
        val warnPct = safeWarnRatio * 100.0

        if (usedInit <= 1e-9) {
            return DeleverageWaterfallResult("HEALTHY", safeEquity, 0.0, 0.0, null, maintPct, warnPct, emptyList(), 0, 0.0, 0.0, null, 0.0)
        }
        val marginRatioPct = (safeEquity / usedInit) * 100.0
        if (safeEquity > totalMaint + 1e-9) {
            val warn = safeEquity <= usedInit * safeWarnRatio + 1e-9
            return DeleverageWaterfallResult(
                status = if (warn) "MARGIN_CALL_WARNING" else "HEALTHY",
                equity = safeEquity,
                usedInitialMarginUsd = usedInit,
                maintenanceMarginUsd = totalMaint,
                marginRatioPct = marginRatioPct,
                maintenanceThresholdPct = maintPct,
                warningThresholdPct = warnPct,
                actions = emptyList(),
                remainingPositionsCount = active.size,
                postDeleverageInitialMarginUsd = usedInit,
                postDeleverageMaintenanceMarginUsd = totalMaint,
                postDeleverageMarginRatioPct = marginRatioPct,
                releasedInitialMarginUsd = 0.0,
            )
        }

        val sorted = active.sortedWith(Comparator { a, b ->
            when {
                abs(a.unrealizedPnlUsd - b.unrealizedPnlUsd) > 1e-9 -> a.unrealizedPnlUsd.compareTo(b.unrealizedPnlUsd)
                abs(b.initialMarginUsd - a.initialMarginUsd) > 1e-9 -> b.initialMarginUsd.compareTo(a.initialMarginUsd)
                else -> a.positionId.compareTo(b.positionId)
            }
        })

        val actions = mutableListOf<DeleverageAction>()
        var remainingInit = usedInit
        var releasedInit = 0.0
        for (pos in sorted) {
            actions.add(pos)
            remainingInit = (remainingInit - pos.initialMarginUsd).coerceAtLeast(0.0)
            releasedInit += pos.initialMarginUsd
            val remainingMaint = remainingInit * safeMaintRatio
            if (remainingInit <= 1e-9 || safeEquity > remainingMaint + 1e-9) break
        }
        val remainingCount = (active.size - actions.size).coerceAtLeast(0)
        val postMaint = remainingInit * safeMaintRatio
        val postRatio = if (remainingInit > 1e-9) (safeEquity / remainingInit) * 100.0 else null
        return DeleverageWaterfallResult(
            status = if (remainingCount == 0) "FULL_LIQUIDATION" else "DELEVERAGE_REQUIRED",
            equity = safeEquity,
            usedInitialMarginUsd = usedInit,
            maintenanceMarginUsd = totalMaint,
            marginRatioPct = marginRatioPct,
            maintenanceThresholdPct = maintPct,
            warningThresholdPct = warnPct,
            actions = actions,
            remainingPositionsCount = remainingCount,
            postDeleverageInitialMarginUsd = remainingInit,
            postDeleverageMaintenanceMarginUsd = postMaint,
            postDeleverageMarginRatioPct = postRatio,
            releasedInitialMarginUsd = releasedInit,
        )
    }
}
