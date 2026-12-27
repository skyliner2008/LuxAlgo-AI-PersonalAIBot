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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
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
import com.personalaibot.trading.ui.alerts.AlertsHealthBannerCard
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
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = strings.alertsTitle,
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (state.alerts.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                            .clickable {
                                clipboard.setText(AnnotatedString(AlertsHelper.formatAlertsTextReport(state.alerts)))
                                onAlertsCopied()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Rounded.ContentCopy,
                            contentDescription = strings.alertsExportCopy,
                            tint = VelaColors.TextSecondary,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                            .clickable {
                                val csv = AlertsHelper.formatAlertsCsv(state.alerts)
                                val shared = PlatformShare.shareText("LuxAlgo-AI Alerts CSV", csv)
                                if (!shared) {
                                    clipboard.setText(AnnotatedString(csv))
                                    onAlertsCopied()
                                }
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Rounded.Share,
                            contentDescription = strings.alertsExportShare,
                            tint = VelaColors.AccentCyan,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                        .clickable { showCreateDialog = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = strings.alertsNewBtn, tint = VelaColors.TextPrimary)
                }
            }
        }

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
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(20.dp))
                        .padding(16.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(VelaColors.SurfaceElevated),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = if (state.liveSession.pulseEnabled) Icons.Outlined.Notifications else Icons.Outlined.NotificationsOff,
                            contentDescription = null,
                            tint = if (state.liveSession.pulseEnabled) VelaColors.AccentCyan else VelaColors.TextSecondary,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = strings.alertsBannerTitle,
                            fontSize = 14.sp,
                            lineHeight = 20.sp,
                            color = VelaColors.TextPrimary,
                        )
                        Spacer(Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(18.dp))
                                    .clickable(onClick = onOpenSettings)
                                    .padding(horizontal = 16.dp, vertical = 8.dp),
                            ) {
                                Text(strings.alertsOpenSettings, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(if (state.liveSession.pulseEnabled) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                    .border(
                                        1.dp,
                                        if (state.liveSession.pulseEnabled) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                        RoundedCornerShape(18.dp),
                                    )
                                    .clickable { onTogglePulseLoop(!state.liveSession.pulseEnabled) }
                                    .padding(horizontal = 14.dp, vertical = 8.dp),
                            ) {
                                Text(
                                    text = if (state.liveSession.pulseEnabled) "Live Pulse: ON" else "Live Pulse: OFF",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (state.liveSession.pulseEnabled) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                )
                            }
                        }
                    }
                }
            }

            // Counter Row + White Pill CTA Button
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = "${strings.alertsTabActive}: ${counts.active}  ·  ${strings.alertsTabTriggered}: ${counts.triggered}",
                            fontSize = 14.sp,
                            lineHeight = 20.sp,
                            fontWeight = FontWeight.Medium,
                            color = VelaColors.TextPrimary,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "Gemini Live Free-Tier: ${state.liveSession.tpm.limitTpm / 1000}K TPM · Pulse ${state.liveSession.pulseIntervalSec}s",
                            fontSize = 12.sp,
                            color = VelaColors.TextSecondary,
                        )
                        if (counts.triggered > 0 || counts.active > 0 || counts.paused > 0) {
                            Spacer(Modifier.height(6.dp))
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                if (counts.active > 0) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(VelaColors.SurfaceElevated)
                                            .border(0.8.dp, VelaColors.WarnAmber.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                                            .clickable { onPauseAllActive() }
                                            .padding(horizontal = 9.dp, vertical = 4.dp),
                                    ) {
                                        Text(
                                            text = when (state.lang) {
                                                AppLang.TH -> "พักทั้งหมด (${counts.active})"
                                                AppLang.EN -> "Pause All (${counts.active})"
                                                AppLang.ZH -> "全部暂停 (${counts.active})"
                                                AppLang.VI -> "Tạm dừng (${counts.active})"
                                                AppLang.ID -> "Jeda (${counts.active})"
                                            },
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.WarnAmber,
                                        )
                                    }
                                } else if (counts.paused > 0) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(VelaColors.BullPillBg)
                                            .border(0.8.dp, VelaColors.BullBright.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                                            .clickable { onResumeAllPaused() }
                                            .padding(horizontal = 9.dp, vertical = 4.dp),
                                    ) {
                                        Text(
                                            text = when (state.lang) {
                                                AppLang.TH -> "เปิดทั้งหมด (${counts.paused})"
                                                AppLang.EN -> "Resume All (${counts.paused})"
                                                AppLang.ZH -> "全部恢复 (${counts.paused})"
                                                AppLang.VI -> "Bật lại (${counts.paused})"
                                                AppLang.ID -> "Lanjutkan (${counts.paused})"
                                            },
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.BullBright,
                                        )
                                    }
                                }
                                if (counts.triggered > 0) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(VelaColors.BearPillBg)
                                            .border(0.8.dp, VelaColors.BearRed.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                                            .clickable { showClearConfirm = true }
                                            .padding(horizontal = 10.dp, vertical = 4.dp),
                                    ) {
                                        Text(
                                            text = "${strings.alertsClearTriggered} (${counts.triggered})",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.BearBright,
                                        )
                                    }
                                }
                            }
                        }
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(22.dp))
                            .background(Color.White)
                            .clickable { showCreateDialog = true }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = strings.alertsNewBtn,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF0B0E12),
                        )
                    }
                }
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
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        singleLine = true,
                        leadingIcon = {
                            Icon(
                                Icons.Rounded.Search,
                                contentDescription = null,
                                tint = VelaColors.TextMuted,
                                modifier = Modifier.size(18.dp),
                            )
                        },
                        trailingIcon = {
                            if (searchQuery.isNotEmpty()) {
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = strings.alertsCancel,
                                    tint = VelaColors.TextMuted,
                                    modifier = Modifier.size(17.dp).clickable { searchQuery = "" },
                                )
                            }
                        },
                        placeholder = {
                            Text(
                                text = when (state.lang) {
                                    AppLang.TH -> "ค้นหาสัญลักษณ์, โน้ต หรือ ABOVE/BELOW..."
                                    AppLang.EN -> "Search symbol, note, or ABOVE/BELOW..."
                                    AppLang.ZH -> "搜索品种、备注或 ABOVE/BELOW..."
                                    AppLang.VI -> "Tìm mã, ghi chú hoặc ABOVE/BELOW..."
                                    AppLang.ID -> "Cari simbol, catatan, atau ABOVE/BELOW..."
                                },
                                fontSize = 12.sp,
                                color = VelaColors.TextMuted,
                            )
                        },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.AccentCyan,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                            focusedContainerColor = VelaColors.SurfaceCard,
                            unfocusedContainerColor = VelaColors.SurfaceCard,
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (symbolGroups.size >= 2) {
                    item(key = "alerts-symbol-groups") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            val allSelected = effectiveSymbolGroup == null
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (allSelected) VelaColors.AccentCyan.copy(alpha = 0.18f) else VelaColors.SurfaceCard)
                                    .border(
                                        width = 0.8.dp,
                                        color = if (allSelected) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                        shape = RoundedCornerShape(8.dp),
                                    )
                                    .clickable { selectedSymbolGroup = null }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = AlertGroupHelper.allChipLabel(state.alerts.size, state.lang),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (allSelected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                    maxLines = 1,
                                )
                            }
                            symbolGroups.forEach { group ->
                                val selected = effectiveSymbolGroup == group.bareSymbol
                                val borderCol = when {
                                    selected -> VelaColors.AccentCyan
                                    group.triggeredCount > 0 -> VelaColors.WarnAmber.copy(alpha = 0.55f)
                                    else -> VelaColors.BorderSubtle
                                }
                                val txtCol = when {
                                    selected -> VelaColors.AccentCyan
                                    group.triggeredCount > 0 -> VelaColors.WarnAmber
                                    else -> VelaColors.TextPrimary
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (selected) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceCard)
                                        .border(0.8.dp, borderCol, RoundedCornerShape(8.dp))
                                        .clickable {
                                            selectedSymbolGroup = if (selected) null else group.bareSymbol
                                        }
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                ) {
                                    Text(
                                        text = AlertGroupHelper.chipLabel(group),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = txtCol,
                                        maxLines = 1,
                                    )
                                }
                            }
                        }
                    }
                }
                if (filterHealth.hasActiveFilter) {
                    item(key = "alerts-active-filter-bar") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.AccentCyan.copy(alpha = 0.08f))
                                .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.weight(1f),
                            ) {
                                Text(
                                    text = AlertFilterHealthHelper.filterBadgeText(filterHealth, state.lang),
                                    fontSize = 10.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (filterHealth.filteredNearCount > 0) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                                            .padding(horizontal = 6.dp, vertical = 2.dp),
                                    ) {
                                        Text(
                                            text = AlertFilterHealthHelper.nearPillText(filterHealth.filteredNearCount, state.lang),
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.AccentCyan,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.8.dp, VelaColors.BorderStrong, RoundedCornerShape(6.dp))
                                    .clickable {
                                        selectedSegment = 0
                                        selectedSymbolGroup = null
                                        searchQuery = ""
                                    }
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Text(
                                    text = AlertFilterHealthHelper.resetLabel(state.lang),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.AccentCyan,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
                if (filteredAlerts.isEmpty()) {
                    if (searchQuery.isNotBlank()) {
                        item(key = "alerts-search-empty") {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(VelaColors.SurfaceCard)
                                    .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(14.dp))
                                    .padding(16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = when (state.lang) {
                                        AppLang.TH -> "ไม่พบแจ้งเตือนที่ตรงกับคำค้นหา"
                                        AppLang.EN -> "No alerts match this search."
                                        AppLang.ZH -> "未找到匹配的提醒。"
                                        AppLang.VI -> "Không tìm thấy cảnh báo phù hợp."
                                        AppLang.ID -> "Tidak ada alert yang cocok."
                                    },
                                    fontSize = 12.5.sp,
                                    color = VelaColors.TextSecondary,
                                )
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                                        .clickable { searchQuery = "" }
                                        .padding(horizontal = 12.dp, vertical = 5.dp),
                                ) {
                                    Text(
                                        text = when (state.lang) {
                                            AppLang.TH -> "ล้างคำค้น"
                                            AppLang.EN -> "Clear Search"
                                            AppLang.ZH -> "清除搜索"
                                            AppLang.VI -> "Xóa tìm kiếm"
                                            AppLang.ID -> "Hapus Pencarian"
                                        },
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = VelaColors.AccentCyan,
                                    )
                                }
                            }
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
