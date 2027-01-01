package com.personalaibot.trading.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis

/**
 * Derived alerts audit & analytics snapshot extracted from `AlertsScreen.kt`
 * (Wave 154, Cycle 836) — same package, zero caller edits, zero UI/i18n drift.
 */
internal data class AlertsComputedSnapshot(
    val audit: AlertAuditSummary,
    val filterHealth: AlertFilterHealthSummary,
    val rearmSummary: AlertRearmSummary,
    val sideBalance: AlertSideBalanceSummary,
    val priorityMix: AlertPriorityMixSummary,
    val targetDensity: AlertTargetDensitySummary,
    val coverageGap: AlertCoverageGapSummary,
    val distanceBuckets: AlertDistanceBucketSummary,
    val staleAge: AlertStaleAgeSummary,
)

@Composable
internal fun rememberAlertsComputedSnapshot(
    state: TradingUiState,
    filteredAlerts: List<PriceAlertItem>,
    selectedSegment: Int,
    effectiveSymbolGroup: String?,
    searchQuery: String,
): AlertsComputedSnapshot {
    val nowMs = remember(state.alerts, state.activePrice) { currentTimeMillis() }
    val audit = remember(
        state.alerts,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
        nowMs,
    ) {
        AlertAuditHelper.audit(
            alerts = state.alerts,
            nowMs = nowMs,
            priceForSymbol = { sym -> AlertAuditHelper.resolveMatchedPrice(sym, state) },
        )
    }
    val filterHealth = remember(
        state.alerts,
        filteredAlerts,
        selectedSegment,
        effectiveSymbolGroup,
        searchQuery,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
    ) {
        AlertFilterHealthHelper.summarize(
            allAlerts = state.alerts,
            filteredAlerts = filteredAlerts,
            selectedSegment = selectedSegment,
            effectiveSymbolGroup = effectiveSymbolGroup,
            searchQuery = searchQuery,
            priceForSymbol = { sym -> AlertAuditHelper.resolveMatchedPrice(sym, state) },
        )
    }
    val rearmSummary = remember(
        state.alerts,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
    ) {
        AlertRearmReadyHelper.summarize(
            alerts = state.alerts,
            priceForSymbol = { sym -> AlertAuditHelper.resolveMatchedPrice(sym, state) },
        )
    }
    val sideBalance = remember(state.alerts) { AlertSideBalanceHelper.summarize(state.alerts) }
    val priorityMix = remember(state.alerts) { AlertPriorityMixHelper.summarize(state.alerts) }
    val targetDensity = remember(state.alerts) { AlertTargetDensityHelper.summarize(state.alerts) }
    val coverageGap = remember(state.watchlist, state.alerts) {
        AlertCoverageGapHelper.summarize(state.watchlist, state.alerts)
    }
    val distanceBuckets = remember(
        state.alerts,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
    ) {
        AlertDistanceBucketHelper.summarize(state.alerts) { sym ->
            AlertAuditHelper.resolveMatchedPrice(sym, state)
        }
    }
    val staleAge = remember(
        state.alerts,
        state.activeSymbol,
        state.activeDisplaySymbol,
        state.activePrice,
        state.watchlist,
        nowMs,
    ) {
        AlertStaleAgeHelper.summarize(
            alerts = state.alerts,
            nowMs = nowMs,
            priceForSymbol = { sym -> AlertAuditHelper.resolveMatchedPrice(sym, state) },
        )
    }
    return AlertsComputedSnapshot(
        audit = audit,
        filterHealth = filterHealth,
        rearmSummary = rearmSummary,
        sideBalance = sideBalance,
        priorityMix = priorityMix,
        targetDensity = targetDensity,
        coverageGap = coverageGap,
        distanceBuckets = distanceBuckets,
        staleAge = staleAge,
    )
}
