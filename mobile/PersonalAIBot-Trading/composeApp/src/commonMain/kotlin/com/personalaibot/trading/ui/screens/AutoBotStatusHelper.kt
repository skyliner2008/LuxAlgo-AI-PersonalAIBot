package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.TradingUiState
import kotlin.math.abs

enum class AutoBotBannerState {
    KILL_SWITCH,
    BREACHED,
    CAUTION,
    READY,
}

data class AutoBotStatusSummary(
    val bannerState: AutoBotBannerState,
    val dailyHeadroomUsd: Double,
    val dailyHeadroomRemainingPct: Double,
    val dailyLossUsedPct: Double,
    val maxLossUsedPct: Double,
    val sessionNetPnlUsd: Double,
    val dailyTargetUsd: Double,
    val dailyTargetProgressPct: Double,
    val openPositionRiskUsd: Double,
    val totalExposureUsd: Double,
    val maxNotionalCapUsd: Double,
    val exposureUtilizationPct: Double,
    val canResumeTrading: Boolean,
    val requiresResetAudit: Boolean,
)

/**
 * Pure KMP helper computing the Auto-Bot daily equity target progress,
 * loss headroom, open-position stop risk, and kill-switch reset audit state.
 */
object AutoBotStatusHelper {

    fun evaluate(state: TradingUiState, targetMultipleOfRisk: Double = 2.0): AutoBotStatusSummary =
        evaluate(
            equityUsd = state.equity,
            dailyHeadroomUsd = state.riskHud.dailyHeadroom,
            maxDailyLossUsd = state.riskGuardrails.maxDailyLossUsd,
            dailyLossPctUsed = state.riskHud.dailyLossPctUsed,
            maxLossPctUsed = state.riskHud.maxLossPctUsed,
            breachedReason = state.riskHud.breached,
            killSwitchOn = state.killSwitchOn,
            maxPositionNotionalUsd = state.riskGuardrails.maxPositionNotionalUsd,
            riskPerTradePct = state.riskGuardrails.riskPerTradePct,
            positions = state.positions,
            realizedNetPnlUsd = state.journal.netPnl,
            unrealizedPnlUsd = state.unrealizedPnl,
            targetMultipleOfRisk = targetMultipleOfRisk,
        )

    fun evaluate(
        equityUsd: Double,
        dailyHeadroomUsd: Double,
        maxDailyLossUsd: Double,
        dailyLossPctUsed: Double,
        maxLossPctUsed: Double,
        breachedReason: String?,
        killSwitchOn: Boolean,
        maxPositionNotionalUsd: Double,
        riskPerTradePct: Double,
        positions: List<PositionItem>,
        realizedNetPnlUsd: Double,
        unrealizedPnlUsd: Double,
        targetMultipleOfRisk: Double = 2.0,
    ): AutoBotStatusSummary {
        val safeEquity = if (equityUsd.isFinite() && equityUsd > 0.0) equityUsd else 0.0
        val safeDailyCap = if (maxDailyLossUsd.isFinite() && maxDailyLossUsd > 0.0) maxDailyLossUsd else 5_000.0
        val safeMaxCap = if (maxPositionNotionalUsd.isFinite() && maxPositionNotionalUsd > 0.0) maxPositionNotionalUsd else 0.0
        val safeRiskPct = if (riskPerTradePct.isFinite() && riskPerTradePct > 0.0) riskPerTradePct else 0.75
        val safeMult = if (targetMultipleOfRisk.isFinite() && targetMultipleOfRisk > 0.0) targetMultipleOfRisk else 2.0
        val safeHeadroom = if (dailyHeadroomUsd.isFinite() && dailyHeadroomUsd > 0.0) dailyHeadroomUsd else 0.0

        val usedDailyPct = if (dailyLossPctUsed.isFinite() && dailyLossPctUsed >= 0.0) {
            dailyLossPctUsed.coerceIn(0.0, 100.0)
        } else {
            (((safeDailyCap - safeHeadroom) / safeDailyCap) * 100.0).coerceIn(0.0, 100.0)
        }
        val remainingHeadroomPct = (100.0 - usedDailyPct).coerceIn(0.0, 100.0)
        val usedMaxPct = if (maxLossPctUsed.isFinite() && maxLossPctUsed >= 0.0) {
            maxLossPctUsed.coerceIn(0.0, 100.0)
        } else {
            0.0
        }

        val sessionRealized = if (realizedNetPnlUsd.isFinite()) realizedNetPnlUsd else 0.0
        val sessionUnrealized = if (unrealizedPnlUsd.isFinite()) unrealizedPnlUsd else 0.0
        val sessionNetPnl = sessionRealized + sessionUnrealized
        val dailyTargetUsd = (safeEquity * (safeRiskPct / 100.0) * safeMult).coerceAtLeast(1.0)
        val targetProgressPct = if (sessionNetPnl > 0.0) {
            ((sessionNetPnl / dailyTargetUsd) * 100.0).coerceIn(0.0, 100.0)
        } else {
            0.0
        }

        var totalExposure = 0.0
        var openRisk = 0.0
        for (pos in positions) {
            val notional = PortfolioHelper.positionNotional(pos)
            totalExposure += notional
            val qty = if (pos.quantity.isFinite()) abs(pos.quantity) else 0.0
            val entry = if (pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0) pos.averageEntryPrice else 0.0
            val sl = pos.stopLoss
            openRisk += if (sl != null && sl.isFinite() && sl > 0.0 && entry > 0.0 && qty > 0.0) {
                abs(entry - sl) * qty
            } else {
                notional * (safeRiskPct / 100.0)
            }
        }
        val exposurePct = if (safeMaxCap > 0.0) {
            ((totalExposure / safeMaxCap) * 100.0).coerceIn(0.0, 999.0)
        } else {
            0.0
        }

        val breached = !breachedReason.isNullOrBlank() || usedDailyPct >= 100.0 || usedMaxPct >= 100.0
        val bannerState = when {
            killSwitchOn -> AutoBotBannerState.KILL_SWITCH
            breached -> AutoBotBannerState.BREACHED
            usedDailyPct >= 60.0 || usedMaxPct >= 70.0 || exposurePct >= 85.0 -> AutoBotBannerState.CAUTION
            else -> AutoBotBannerState.READY
        }
        val requiresResetAudit = bannerState == AutoBotBannerState.KILL_SWITCH || bannerState == AutoBotBannerState.BREACHED

        return AutoBotStatusSummary(
            bannerState = bannerState,
            dailyHeadroomUsd = safeHeadroom,
            dailyHeadroomRemainingPct = remainingHeadroomPct,
            dailyLossUsedPct = usedDailyPct,
            maxLossUsedPct = usedMaxPct,
            sessionNetPnlUsd = sessionNetPnl,
            dailyTargetUsd = dailyTargetUsd,
            dailyTargetProgressPct = targetProgressPct,
            openPositionRiskUsd = openRisk,
            totalExposureUsd = totalExposure,
            maxNotionalCapUsd = safeMaxCap,
            exposureUtilizationPct = exposurePct,
            canResumeTrading = !requiresResetAudit,
            requiresResetAudit = requiresResetAudit,
        )
    }
}
