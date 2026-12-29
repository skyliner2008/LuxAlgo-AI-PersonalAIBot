package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.alerts.AlertDecisionMarkLogCard
import com.personalaibot.trading.ui.alerts.AlertEditorDialog
import com.personalaibot.trading.ui.alerts.AlertFormattedRow
import com.personalaibot.trading.ui.alerts.AlertInsightLogCard
import com.personalaibot.trading.ui.alerts.AlertsActiveFilterBar
import com.personalaibot.trading.ui.alerts.AlertsCounterAndActionsRow
import com.personalaibot.trading.ui.alerts.AlertsHeaderBar
import com.personalaibot.trading.ui.alerts.AlertsHealthBannerCard
import com.personalaibot.trading.ui.alerts.AlertsPulseStatusCard
import com.personalaibot.trading.ui.alerts.AlertsSearchBar
import com.personalaibot.trading.ui.alerts.AlertsSearchEmptyCard
import com.personalaibot.trading.ui.alerts.AlertsSymbolGroupStrip
import com.personalaibot.trading.ui.alerts.ClearTriggeredAlertsDialog
import com.personalaibot.trading.ui.alerts.EmptyAlertsCard

/**
 * Screen 4: Alerts (การแจ้งเตือน):
 *  - Bold header + circular "+" create button
 *  - Scrollable status filter strip: All | Active | Triggered | Paused | AI/Logs (with live counts)
 *  - Live notification / Gemini Live Pulse status card
 *  - Collapsible health panel (`ui/alerts/AlertHealthPanel.kt`)
 *  - Formatted alert rows, AI/decision logs, and confirmation dialog (`ui/alerts/AlertRowAndLogs.kt`)
 */
@Composable
fun AlertsScreen(
    state: TradingUiState,
    strings: Strings,
    onCreateAlert: (symbol: String, condition: String, targetPrice: Double, note: String) -> Unit,
    onToggleAlert: (String) -> Unit,
    onDeleteAlert: (String) -> Unit,
    onTogglePulseLoop: (Boolean) -> Unit,
    onOpenSettings: () -> Unit,
    onRearmAlert: (String) -> Unit = {},
    onEditAlert: (id: String, condition: String, targetPrice: Double, note: String) -> Unit = { _, _, _, _ -> },
    onClearTriggered: () -> Unit = {},
    onPauseAllActive: () -> Unit = {},
    onResumeAllPaused: () -> Unit = {},
    onAlertsCopied: () -> Unit = {},
) {
    var selectedSegment by remember { mutableIntStateOf(0) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var healthDetailsExpanded by remember { mutableStateOf(false) }
    var showClearConfirm by remember { mutableStateOf(false) }
    var editingAlert by remember { mutableStateOf<PriceAlertItem?>(null) }
    var searchQuery by remember { mutableStateOf("") }
    var selectedSymbolGroup by remember { mutableStateOf<String?>(null) }
    val clipboard = LocalClipboardManager.current

    val symbolGroups = remember(state.alerts) { AlertGroupHelper.groupBySymbol(state.alerts) }
    val effectiveSymbolGroup = if (selectedSymbolGroup != null && symbolGroups.any { it.bareSymbol == selectedSymbolGroup }) {
        selectedSymbolGroup
    } else {
        null
    }

    val counts = remember(state.alerts) { AlertsHelper.countByStatus(state.alerts) }
    val segments = listOf(
        "${strings.alertsTabAll} (${counts.total})",
        "${strings.alertsTabActive} (${counts.active})",
        "${strings.alertsTabTriggered} (${counts.triggered})",
        "${strings.alertsTabPaused} (${counts.paused})",
        "${strings.alertsTabAiPine} (${state.liveInsights.size})",
    )

    val filteredAlerts = remember(state.alerts, selectedSegment, searchQuery, effectiveSymbolGroup) {
        val byStatus = when (selectedSegment) {
            0 -> AlertsHelper.filterAlerts(state.alerts, AlertStatusFilter.ALL)
            1 -> AlertsHelper.filterAlerts(state.alerts, AlertStatusFilter.ACTIVE)
            2 -> AlertsHelper.filterAlerts(state.alerts, AlertStatusFilter.TRIGGERED)
            3 -> AlertsHelper.filterAlerts(state.alerts, AlertStatusFilter.PAUSED)
            else -> emptyList()
        }
        val bySymbol = AlertGroupHelper.filterBySymbol(byStatus, effectiveSymbolGroup)
        AlertSearchHelper.filterByQuery(bySymbol, searchQuery)
    }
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ObsidianBg)
            .statusBarsPadding(),
    ) {
        // Header: title + export/create icon buttons
        AlertsHeaderBar(
            hasAlerts = state.alerts.isNotEmpty(),
            strings = strings,
            onCopyAlerts = {
                clipboard.setText(AnnotatedString(AlertsHelper.formatAlertsTextReport(state.alerts)))
                onAlertsCopied()
            },
            onShareCsv = {
                val csv = AlertsHelper.formatAlertsCsv(state.alerts)
                val shared = PlatformShare.shareText("LuxAlgo-AI Alerts CSV", csv)
                if (!shared) {
                    clipboard.setText(AnnotatedString(csv))
                    onAlertsCopied()
                }
            },
            onCreateClick = { showCreateDialog = true },
        )

        // Segmented Filter Pill Strip (All | Active | Triggered | Paused | AI)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .clip(RoundedCornerShape(22.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp))
                .horizontalScroll(rememberScrollState())
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            segments.forEachIndexed { idx, label ->
                val sel = selectedSegment == idx
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(if (sel) VelaColors.ActiveNavPill else Color.Transparent)
                        .clickable { selectedSegment = idx }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) {
                    Text(
                        text = label,
                        fontSize = 13.sp,
                        fontWeight = if (sel) FontWeight.Bold else FontWeight.Medium,
                        color = if (sel) VelaColors.TextPrimary else VelaColors.TextSecondary,
                    )
                }
            }
        }

        Spacer(Modifier.height(14.dp))

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 18.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // Notification / Gemini Live Pulse Status Card
            item {
                AlertsPulseStatusCard(
                    pulseEnabled = state.liveSession.pulseEnabled,
                    strings = strings,
                    onOpenSettings = onOpenSettings,
                    onTogglePulseLoop = onTogglePulseLoop,
                )
            }

            // Counter Row + White Pill CTA Button
            item {
                AlertsCounterAndActionsRow(
                    activeCount = counts.active,
                    triggeredCount = counts.triggered,
                    pausedCount = counts.paused,
                    limitTpmK = state.liveSession.tpm.limitTpm / 1000,
                    pulseIntervalSec = state.liveSession.pulseIntervalSec,
                    lang = state.lang,
                    strings = strings,
                    onPauseAllActive = onPauseAllActive,
                    onResumeAllPaused = onResumeAllPaused,
                    onClearTriggeredClick = { showClearConfirm = true },
                    onCreateClick = { showCreateDialog = true },
                )
            }

            if (selectedSegment in 0..3) {
                if (state.alerts.isNotEmpty()) {
                    item(key = "alerts-health-banner") {
                        AlertsHealthBannerCard(
                            state = state,
                            audit = audit,
                            filterHealth = filterHealth,
                            rearmSummary = rearmSummary,
                            sideBalance = sideBalance,
                            priorityMix = priorityMix,
                            targetDensity = targetDensity,
                            coverageGap = coverageGap,
                            distanceBuckets = distanceBuckets,
                            staleAge = staleAge,
                            healthDetailsExpanded = healthDetailsExpanded,
                            onToggleExpanded = { healthDetailsExpanded = !healthDetailsExpanded },
                            onRearmAlert = onRearmAlert,
                            onToggleAlert = onToggleAlert,
                            onRequestClearStale = { showClearConfirm = true },
                        )
                    }
                }
                item(key = "alerts-search-bar") {
                    AlertsSearchBar(
                        searchQuery = searchQuery,
                        lang = state.lang,
                        cancelCd = strings.alertsCancel,
                        onQueryChange = { searchQuery = it },
                    )
                }
                if (symbolGroups.size >= 2) {
                    item(key = "alerts-symbol-groups") {
                        AlertsSymbolGroupStrip(
                            totalAlerts = state.alerts.size,
                            lang = state.lang,
                            symbolGroups = symbolGroups,
                            effectiveSymbolGroup = effectiveSymbolGroup,
                            onSelectGroup = { selectedSymbolGroup = it },
                        )
                    }
                }
                if (filterHealth.hasActiveFilter) {
                    item(key = "alerts-active-filter-bar") {
                        AlertsActiveFilterBar(
                            filterHealth = filterHealth,
                            lang = state.lang,
                            onReset = {
                                selectedSegment = 0
                                selectedSymbolGroup = null
                                searchQuery = ""
                            },
                        )
                    }
                }
                if (filteredAlerts.isEmpty()) {
                    if (searchQuery.isNotBlank()) {
                        item(key = "alerts-search-empty") {
                            AlertsSearchEmptyCard(
                                lang = state.lang,
                                onClearSearch = { searchQuery = "" },
                            )
                        }
                    } else {
                        item { EmptyAlertsCard(strings = strings) }
                    }
                } else {
                    items(filteredAlerts, key = { it.id }) { alert ->
                        AlertFormattedRow(
                            alert = alert,
                            state = state,
                            strings = strings,
                            audit = audit,
                            rearmSummary = rearmSummary,
                            onToggle = { onToggleAlert(alert.id) },
                            onRearm = { onRearmAlert(alert.id) },
                            onEdit = { editingAlert = alert },
                            onDelete = { onDeleteAlert(alert.id) },
                        )
                    }
                }
            } else {
                if (state.liveInsights.isEmpty() && state.decisionMarks.isEmpty()) {
                    item { EmptyAlertsCard(strings = strings) }
                } else {
                    items(state.liveInsights, key = { it.id }) { ins ->
                        AlertInsightLogCard(ins = ins)
                    }
                    items(state.decisionMarks.take(15), key = { it.id }) { mark ->
                        AlertDecisionMarkLogCard(mark = mark)
                    }
                }
            }
        }
    }

    if (showCreateDialog) {
        AlertEditorDialog(
            title = strings.alertsNewBtn,
            submitLabel = strings.alertsCreate,
            defaultSymbol = state.activeSymbol,
            defaultCondition = "ABOVE",
            defaultPrice = state.activePrice * 1.005,
            defaultNote = "",
            symbolEditable = true,
            referencePrice = AlertAuditHelper.resolveMatchedPrice(state.activeSymbol, state) ?: 0.0,
            strings = strings,
            onSubmit = { sym, cond, target, note ->
                showCreateDialog = false
                onCreateAlert(sym, cond, target, note)
            },
            onDismiss = { showCreateDialog = false },
        )
    }

    editingAlert?.let { targetAlert ->
        AlertEditorDialog(
            title = "${strings.alertsEditTitle} · ${targetAlert.symbol}",
            submitLabel = strings.alertsSaveBtn,
            defaultSymbol = targetAlert.symbol,
            defaultCondition = targetAlert.condition,
            defaultPrice = targetAlert.targetPrice,
            defaultNote = targetAlert.note,
            symbolEditable = false,
            referencePrice = AlertAuditHelper.resolveMatchedPrice(targetAlert.symbol, state) ?: 0.0,
            strings = strings,
            onSubmit = { _, cond, target, note ->
                editingAlert = null
                onEditAlert(targetAlert.id, cond, target, note)
            },
            onDismiss = { editingAlert = null },
        )
    }

    if (showClearConfirm) {
        ClearTriggeredAlertsDialog(
            triggeredCount = counts.triggered,
            strings = strings,
            onConfirm = {
                showClearConfirm = false
                onClearTriggered()
            },
            onDismiss = { showClearConfirm = false },
        )
    }
}
