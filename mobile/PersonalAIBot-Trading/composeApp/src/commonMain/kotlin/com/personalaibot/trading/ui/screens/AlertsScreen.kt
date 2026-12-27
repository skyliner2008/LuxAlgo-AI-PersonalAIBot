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
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

/**
 * Screen 4: Alerts (การแจ้งเตือน):
 *  - Bold header + circular "+" create button
 *  - Scrollable status filter strip: All | Active | Triggered | Paused | AI/Logs (with live counts)
 *  - Live notification / Gemini Live Pulse status card
 *  - Per-row Edit target price/condition/note dialog & 1-tap Re-Arm pill for triggered alerts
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
        // Header: title + "+" circle button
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
                        val health = remember(
                            state.alerts,
                            state.activeSymbol,
                            state.activeDisplaySymbol,
                            state.activePrice,
                            state.watchlist,
                        ) {
                            AlertHealthHelper.summarize(state.alerts) { sym ->
                                AlertAuditHelper.resolveMatchedPrice(sym, state)
                            }
                        }
                        val near = health.nearest
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(VelaColors.SurfaceCard)
                                .border(0.8.dp, if (audit.hasIssues) VelaColors.WarnAmber.copy(alpha = 0.45f) else VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                                .padding(horizontal = 11.dp, vertical = 7.dp),
                            verticalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "${when (state.lang) {
                                            AppLang.TH -> "ใช้งาน"
                                            AppLang.EN -> "ACT"
                                            AppLang.ZH -> "生效"
                                            AppLang.VI -> "BẬT"
                                            AppLang.ID -> "AKT"
                                        }} ${health.active}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.BullBright,
                                    )
                                    Text(
                                        text = "${when (state.lang) {
                                            AppLang.TH -> "ถึงเป้า"
                                            AppLang.EN -> "HIT"
                                            AppLang.ZH -> "触发"
                                            AppLang.VI -> "CHẠM"
                                            AppLang.ID -> "PICU"
                                        }} ${health.triggered}",
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.WarnAmber,
                                    )
                                    if (health.duplicateTargetCount > 0) {
                                        Text(
                                            text = "${when (state.lang) {
                                                AppLang.TH -> "ซ้ำ"
                                                AppLang.EN -> "DUP"
                                                AppLang.ZH -> "重复"
                                                AppLang.VI -> "TRÙNG"
                                                AppLang.ID -> "DUP"
                                            }} ${health.duplicateTargetCount}",
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.BearBright,
                                        )
                                    }
                                    if (filterHealth.totalNearCount > 0) {
                                        Text(
                                            text = AlertFilterHealthHelper.nearPillText(filterHealth.totalNearCount, state.lang),
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.AccentCyan,
                                        )
                                    }
                                }
                                if (near != null) {
                                    val arrow = if (near.condition == "ABOVE") "▲" else "▼"
                                    val nearColor = if (near.condition == "ABOVE") VelaColors.WarnAmber else VelaColors.AccentCyan
                                    Text(
                                        text = "$arrow ${near.symbol.take(8)} ${AlertHealthHelper.formatDistancePct(near.distancePct)}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = nearColor,
                                        maxLines = 1,
                                    )
                                }
                            }
                            if (sideBalance.totalActive > 0) {
                                val biasColor = when (sideBalance.bias) {
                                    AlertSideBias.UPSIDE_HEAVY -> VelaColors.BullBright
                                    AlertSideBias.DOWNSIDE_HEAVY -> VelaColors.BearBright
                                    else -> VelaColors.TextSecondary
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertSideBalanceHelper.ratioText(sideBalance),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                    )
                                    Row(
                                        modifier = Modifier
                                            .weight(1f)
                                            .height(4.dp)
                                            .clip(RoundedCornerShape(2.dp))
                                            .background(VelaColors.SurfaceElevated),
                                    ) {
                                        if (sideBalance.aboveCount > 0) {
                                            Box(
                                                modifier = Modifier
                                                    .weight(sideBalance.aboveCount.toFloat())
                                                    .height(4.dp)
                                                    .background(VelaColors.BullBright),
                                            )
                                        }
                                        if (sideBalance.belowCount > 0) {
                                            Box(
                                                modifier = Modifier
                                                    .weight(sideBalance.belowCount.toFloat())
                                                    .height(4.dp)
                                                    .background(VelaColors.BearBright),
                                            )
                                        }
                                    }
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(biasColor.copy(alpha = 0.14f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = if (sideBalance.isOneSided) {
                                                "${AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, state.lang)} · ${AlertSideBalanceHelper.oneSidedHint(state.lang)}"
                                            } else {
                                                AlertSideBalanceHelper.biasBadgeLabel(sideBalance.bias, state.lang)
                                            },
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = biasColor,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            if (priorityMix.totalActive > 0) {
                                val mixColor = when (priorityMix.state) {
                                    AlertPriorityState.CONCENTRATED -> VelaColors.WarnAmber
                                    AlertPriorityState.SINGLE_SIDED -> VelaColors.AccentCyan
                                    AlertPriorityState.DIVERSIFIED, AlertPriorityState.EMPTY -> VelaColors.TextSecondary
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertPriorityMixHelper.compactText(priorityMix, state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Medium,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(mixColor.copy(alpha = 0.14f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = AlertPriorityMixHelper.badgeLabel(priorityMix.state, state.lang),
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = mixColor,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            if (targetDensity.totalActive >= 2) {
                                val densColor = when (targetDensity.state) {
                                    AlertDensityState.REDUNDANT -> VelaColors.BearBright
                                    AlertDensityState.COMPACT -> VelaColors.WarnAmber
                                    AlertDensityState.CLEAN, AlertDensityState.EMPTY -> VelaColors.BullBright
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertTargetDensityHelper.compactText(targetDensity, state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Medium,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(densColor.copy(alpha = 0.14f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = AlertTargetDensityHelper.badgeLabel(targetDensity.state, state.lang),
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = densColor,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            if (coverageGap.state != AlertCoverageGapState.EMPTY) {
                                val gapColor = when (coverageGap.state) {
                                    AlertCoverageGapState.WATCH_GAP -> VelaColors.WarnAmber
                                    AlertCoverageGapState.COVERED, AlertCoverageGapState.EMPTY -> VelaColors.BullBright
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertCoverageGapHelper.compactText(coverageGap, state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Medium,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(gapColor.copy(alpha = 0.14f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = AlertCoverageGapHelper.badgeLabel(coverageGap.state, state.lang),
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = gapColor,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            if (distanceBuckets.totalActive > 0) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertDistanceBucketHelper.sectionLabel(state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                    )
                                    if (distanceBuckets.pricedTotal > 0) {
                                        Row(
                                            modifier = Modifier
                                                .width(44.dp)
                                                .height(4.dp)
                                                .clip(RoundedCornerShape(2.dp))
                                                .background(VelaColors.SurfaceElevated),
                                        ) {
                                            if (distanceBuckets.crossedCount > 0) {
                                                Box(
                                                    modifier = Modifier
                                                        .weight(distanceBuckets.crossedCount.toFloat())
                                                        .height(4.dp)
                                                        .background(VelaColors.BearBright),
                                                )
                                            }
                                            if (distanceBuckets.nearCount > 0) {
                                                Box(
                                                    modifier = Modifier
                                                        .weight(distanceBuckets.nearCount.toFloat())
                                                        .height(4.dp)
                                                        .background(VelaColors.WarnAmber),
                                                )
                                            }
                                            if (distanceBuckets.midCount > 0) {
                                                Box(
                                                    modifier = Modifier
                                                        .weight(distanceBuckets.midCount.toFloat())
                                                        .height(4.dp)
                                                        .background(VelaColors.AccentCyan),
                                                )
                                            }
                                            if (distanceBuckets.farCount > 0) {
                                                Box(
                                                    modifier = Modifier
                                                        .weight(distanceBuckets.farCount.toFloat())
                                                        .height(4.dp)
                                                        .background(VelaColors.TextSecondary.copy(alpha = 0.45f)),
                                                )
                                            }
                                        }
                                    }
                                    Text(
                                        text = AlertDistanceBucketHelper.compactCountsText(distanceBuckets, state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = if (distanceBuckets.isHotCluster) VelaColors.WarnAmber else VelaColors.TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (distanceBuckets.isHotCluster) {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(5.dp))
                                                .background(VelaColors.WarnAmber.copy(alpha = 0.16f))
                                                .padding(horizontal = 5.dp, vertical = 1.dp),
                                        ) {
                                            Text(
                                                text = AlertDistanceBucketHelper.hotBadgeLabel(state.lang),
                                                fontSize = 8.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                fontFamily = FontFamily.Monospace,
                                                color = VelaColors.WarnAmber,
                                                maxLines = 1,
                                            )
                                        }
                                    }
                                }
                            }
                            if (staleAge.hasCleanupHints) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertStaleAgeHelper.bannerText(staleAge, state.lang),
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.WarnAmber,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(5.dp))
                                            .background(VelaColors.WarnAmber.copy(alpha = 0.14f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = AlertStaleAgeHelper.cleanupBadgeLabel(state.lang),
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.WarnAmber,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            if (rearmSummary.triggeredCount > 0) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertRearmReadyHelper.bannerText(rearmSummary, state.lang),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = when {
                                            rearmSummary.willRefireCount > 0 -> VelaColors.BearBright
                                            rearmSummary.readyCount > 0 -> VelaColors.BullBright
                                            else -> VelaColors.TextSecondary
                                        },
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (rearmSummary.readyIds.isNotEmpty()) {
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(VelaColors.BullPillBg)
                                                .border(0.6.dp, VelaColors.BullBright.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                                                .clickable {
                                                    rearmSummary.readyIds.forEach { onRearmAlert(it) }
                                                }
                                                .padding(horizontal = 7.dp, vertical = 2.dp),
                                        ) {
                                            Text(
                                                text = AlertRearmReadyHelper.rearmReadyLabel(rearmSummary.readyIds.size, state.lang),
                                                fontSize = 9.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = VelaColors.BullBright,
                                                maxLines = 1,
                                            )
                                        }
                                    }
                                }
                            }
                            if (audit.hasIssues) {
                                val crossedPauseIds = AlertBatchAuditHelper.crossedIdsToPause(state.alerts, audit)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = AlertAuditHelper.bannerText(audit, state.lang),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = if (audit.crossedCount > 0) VelaColors.BearBright else VelaColors.WarnAmber,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        if (crossedPauseIds.isNotEmpty()) {
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(Color(0x28F59E0B))
                                                    .clickable {
                                                        crossedPauseIds.forEach { onToggleAlert(it) }
                                                    }
                                                    .padding(horizontal = 7.dp, vertical = 2.dp),
                                            ) {
                                                Text(
                                                    text = AlertBatchAuditHelper.pauseCrossedLabel(crossedPauseIds.size, state.lang),
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = VelaColors.WarnAmber,
                                                    maxLines = 1,
                                                )
                                            }
                                        }
                                        if (audit.staleTriggeredCount > 0) {
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(VelaColors.BearPillBg)
                                                    .clickable { showClearConfirm = true }
                                                    .padding(horizontal = 7.dp, vertical = 2.dp),
                                            ) {
                                                Text(
                                                    text = AlertAuditHelper.clearStaleLabel(state.lang),
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = VelaColors.BearBright,
                                                    maxLines = 1,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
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
                        val dec = if (alert.targetPrice < 10.0) 5 else 2
                        val formattedPrice = formatPrice(alert.targetPrice, dec)
                        val condLabel = if (alert.condition.equals("BELOW", ignoreCase = true)) {
                            strings.chartAlertBelow
                        } else {
                            strings.chartAlertAbove
                        }
                        val statusBadge = when {
                            alert.triggered -> "${strings.alertsTabTriggered} · $condLabel $formattedPrice"
                            !alert.active -> "${strings.alertsTabPaused} · $formattedPrice"
                            else -> "$condLabel $formattedPrice"
                        }
                        val badgeTint = when {
                            alert.triggered -> VelaColors.WarnAmber
                            !alert.active -> VelaColors.TextSecondary
                            alert.condition.equals("ABOVE", ignoreCase = true) -> VelaColors.BullBright
                            else -> VelaColors.BearBright
                        }
                        val badgeBg = when {
                            alert.triggered -> Color(0x28F59E0B)
                            !alert.active -> VelaColors.SurfaceElevated
                            alert.condition.equals("ABOVE", ignoreCase = true) -> VelaColors.BullPillBg
                            else -> VelaColors.BearPillBg
                        }
                        val auditFlag = AlertAuditHelper.flagFor(alert.id, audit)
                        val auditBadge = when (auditFlag) {
                            AlertAuditFlag.CROSSED -> AlertAuditHelper.crossedBadgeLabel(state.lang)
                            AlertAuditFlag.STALE_TRIGGERED -> AlertAuditHelper.staleBadgeLabel(state.lang)
                            null -> null
                        }
                        val auditColor = if (auditFlag == AlertAuditFlag.CROSSED) VelaColors.BearBright else VelaColors.WarnAmber
                        val auditBg = if (auditFlag == AlertAuditFlag.CROSSED) VelaColors.BearPillBg else Color(0x28F59E0B)
                        val proximity = AlertProximityHelper.evaluate(
                            alert = alert,
                            livePrice = AlertAuditHelper.resolveMatchedPrice(alert.symbol, state),
                        )
                        val proxBadge = if (proximity != null && proximity.tier != AlertProximityTier.CROSSED) {
                            AlertProximityHelper.badgeLabel(proximity, state.lang)
                        } else {
                            null
                        }
                        val proxColor = when (proximity?.tier) {
                            AlertProximityTier.NEAR -> VelaColors.AccentCyan
                            AlertProximityTier.NORMAL -> VelaColors.TextSecondary
                            else -> VelaColors.TextMuted
                        }
                        val proxBg = if (proximity?.tier == AlertProximityTier.NEAR) {
                            Color(0x2222D3EE)
                        } else {
                            VelaColors.SurfaceElevated
                        }
                        val rearmEval = rearmSummary.evalsById[alert.id]
                        val rearmPill = if (rearmEval != null) {
                            AlertRearmReadyHelper.rowPillLabel(rearmEval, state.lang)
                        } else {
                            null
                        }
                        val rearmPillColor = when (rearmEval?.status) {
                            AlertRearmStatus.READY -> VelaColors.BullBright
                            AlertRearmStatus.CLOSE -> VelaColors.WarnAmber
                            AlertRearmStatus.WILL_REFIRE -> VelaColors.BearBright
                            else -> VelaColors.TextMuted
                        }
                        val rearmPillBg = when (rearmEval?.status) {
                            AlertRearmStatus.READY -> VelaColors.BullPillBg
                            AlertRearmStatus.CLOSE -> Color(0x28F59E0B)
                            AlertRearmStatus.WILL_REFIRE -> VelaColors.BearPillBg
                            else -> VelaColors.SurfaceElevated
                        }
                        AlertRowCard(
                            symbol = alert.symbol,
                            badge = statusBadge,
                            badgeColor = badgeTint,
                            badgeBg = badgeBg,
                            subtitle = alert.note,
                            isTriggered = alert.triggered,
                            isNear = proximity?.isNear == true,
                            auditBadge = auditBadge,
                            auditBadgeColor = auditColor,
                            auditBadgeBg = auditBg,
                            proximityBadge = proxBadge,
                            proximityBadgeColor = proxColor,
                            proximityBadgeBg = proxBg,
                            rearmLabel = strings.alertsRearmBtn,
                            rearmReadyBadge = rearmPill,
                            rearmReadyColor = rearmPillColor,
                            rearmReadyBg = rearmPillBg,
                            editCd = strings.alertsEditTitle,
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
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(VelaColors.SurfaceCard)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
                                .padding(14.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "${ins.symbol} · ${ins.bias.uppercase()} (${ins.confidence}%)",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (ins.bias == "long") VelaColors.BullBright else if (ins.bias == "short") VelaColors.BearBright else VelaColors.AccentCyan,
                                )
                                Text(ins.modelUsed, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextMuted)
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(ins.summary, fontSize = 13.sp, lineHeight = 19.sp, color = VelaColors.TextPrimary)
                        }
                    }
                    items(state.decisionMarks.take(15), key = { it.id }) { mark ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.SurfaceCard)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(14.dp))
                                .padding(12.dp),
                        ) {
                            Text("${mark.title} @ ${formatPrice(mark.price)}", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                            Spacer(Modifier.height(3.dp))
                            Text(mark.summary, fontSize = 12.sp, color = VelaColors.TextSecondary)
                        }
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
        Dialog(onDismissRequest = { showClearConfirm = false }) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = VelaColors.SurfaceCard,
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
            ) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = strings.alertsClearConfirmTitle,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        text = "${strings.alertsClearConfirmBody} (${counts.triggered})",
                        fontSize = 13.sp,
                        color = VelaColors.TextSecondary,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(14.dp))
                                .clickable { showClearConfirm = false }
                                .padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(strings.alertsCancel, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
                        }
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.BearRed)
                                .clickable {
                                    showClearConfirm = false
                                    onClearTriggered()
                                }
                                .padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(strings.alertsClearTriggered, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyAlertsCard(strings: Strings) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp))
            .padding(horizontal = 24.dp, vertical = 38.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(VelaColors.SurfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Outlined.Notifications, contentDescription = null, tint = Color(0xFFDCEBFF), modifier = Modifier.size(28.dp))
        }
        Spacer(Modifier.height(16.dp))
        Text(strings.alertsEmptyTitle, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
        Spacer(Modifier.height(8.dp))
        Text(
            text = strings.alertsEmptyDesc,
            fontSize = 14.sp,
            lineHeight = 20.sp,
            color = VelaColors.TextSecondary,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun AlertRowCard(
    symbol: String,
    badge: String,
    badgeColor: Color,
    badgeBg: Color,
    subtitle: String,
    isTriggered: Boolean,
    isNear: Boolean = false,
    auditBadge: String? = null,
    auditBadgeColor: Color = VelaColors.WarnAmber,
    auditBadgeBg: Color = Color(0x28F59E0B),
    proximityBadge: String? = null,
    proximityBadgeColor: Color = VelaColors.TextSecondary,
    proximityBadgeBg: Color = VelaColors.SurfaceElevated,
    rearmLabel: String,
    rearmReadyBadge: String? = null,
    rearmReadyColor: Color = VelaColors.BullBright,
    rearmReadyBg: Color = VelaColors.BullPillBg,
    editCd: String,
    onToggle: () -> Unit,
    onRearm: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(
                1.dp,
                when {
                    isTriggered -> VelaColors.WarnAmber.copy(alpha = 0.4f)
                    isNear -> VelaColors.AccentCyan.copy(alpha = 0.55f)
                    else -> VelaColors.BorderSubtle
                },
                RoundedCornerShape(16.dp),
            )
            .clickable(onClick = onToggle)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(symbol, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(badgeBg)
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    ) {
                        Text(badge, fontSize = 10.5.sp, fontFamily = FontFamily.Monospace, color = badgeColor)
                    }
                }
                if (auditBadge != null || proximityBadge != null) {
                    Spacer(Modifier.height(4.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        if (auditBadge != null) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(auditBadgeBg)
                                    .border(0.6.dp, auditBadgeColor.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = auditBadge,
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = auditBadgeColor,
                                    maxLines = 1,
                                )
                            }
                        }
                        if (proximityBadge != null) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(proximityBadgeBg)
                                    .border(0.6.dp, proximityBadgeColor.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = proximityBadge,
                                    fontSize = 9.5.sp,
                                    fontWeight = if (isNear) FontWeight.Bold else FontWeight.Medium,
                                    fontFamily = FontFamily.Monospace,
                                    color = proximityBadgeColor,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
                if (subtitle.isNotBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(subtitle, fontSize = 12.5.sp, color = VelaColors.TextSecondary)
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(
                    Icons.Rounded.Edit,
                    contentDescription = editCd,
                    tint = VelaColors.AccentCyan,
                    modifier = Modifier.size(19.dp).clickable(onClick = onEdit),
                )
                Icon(
                    Icons.Rounded.DeleteOutline,
                    contentDescription = null,
                    tint = VelaColors.TextMuted,
                    modifier = Modifier.size(20.dp).clickable(onClick = onDelete),
                )
            }
        }
        if (isTriggered) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color(0x2222D3EE))
                        .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.65f), RoundedCornerShape(10.dp))
                        .clickable(onClick = onRearm)
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(14.dp))
                    Text(rearmLabel, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                }
                if (rearmReadyBadge != null) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(rearmReadyBg)
                            .border(0.6.dp, rearmReadyColor.copy(alpha = 0.5f), RoundedCornerShape(8.dp))
                            .padding(horizontal = 7.dp, vertical = 4.dp),
                    ) {
                        Text(
                            text = rearmReadyBadge,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = rearmReadyColor,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertEditorDialog(
    title: String,
    submitLabel: String,
    defaultSymbol: String,
    defaultCondition: String,
    defaultPrice: Double,
    defaultNote: String,
    symbolEditable: Boolean,
    referencePrice: Double = defaultPrice,
    strings: Strings,
    onSubmit: (String, String, Double, String) -> Unit,
    onDismiss: () -> Unit,
) {
    var symbol by remember { mutableStateOf(defaultSymbol) }
    var condition by remember { mutableStateOf(if (defaultCondition.equals("BELOW", ignoreCase = true)) "BELOW" else "ABOVE") }
    var target by remember { mutableStateOf(AlertsHelper.formatEditablePrice(defaultPrice)) }
    var note by remember { mutableStateOf(defaultNote) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = strings.alertsCancel, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                if (symbolEditable) {
                    OutlinedTextField(
                        value = symbol,
                        onValueChange = { symbol = it.uppercase() },
                        label = { Text(strings.colSymbol, fontSize = 11.sp) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.AccentCyan,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf("ABOVE" to strings.chartAlertAbove, "BELOW" to strings.chartAlertBelow).forEach { (code, label) ->
                        val active = condition == code
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.ActiveNavPill else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { condition = code }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary)
                        }
                    }
                }
                if (referencePrice.isFinite() && referencePrice > 0.0) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        AlertSearchHelper.OFFSET_PRESETS_PCT.forEach { pct ->
                            val chipColor = if (pct >= 0.0) VelaColors.WarnAmber else VelaColors.AccentCyan
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.7.dp, chipColor.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                                    .clickable {
                                        val px = AlertSearchHelper.computeOffsetPrice(referencePrice, pct)
                                        if (px > 0.0) {
                                            target = AlertsHelper.formatEditablePrice(px)
                                            condition = AlertSearchHelper.suggestedConditionForOffset(pct)
                                            errorMsg = null
                                        }
                                    }
                                    .padding(horizontal = 8.dp, vertical = 5.dp),
                            ) {
                                Text(
                                    text = AlertSearchHelper.formatOffsetLabel(pct),
                                    fontSize = 10.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = chipColor,
                                )
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = target,
                    onValueChange = {
                        target = it
                        errorMsg = null
                    },
                    label = { Text(strings.alertsTargetPrice, fontSize = 11.sp) },
                    singleLine = true,
                    isError = errorMsg != null,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                errorMsg?.let { err ->
                    Text(err, fontSize = 11.sp, color = VelaColors.BearBright)
                }
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text(strings.chartAlertNoteHint, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        val parsed = AlertsHelper.validateTargetPrice(target)
                        if (parsed == null) {
                            errorMsg = strings.alertsInvalidPrice
                        } else {
                            onSubmit(symbol.trim().uppercase(), condition, parsed, note)
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color.White),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(submitLabel, fontWeight = FontWeight.Bold, color = Color(0xFF0A0D12))
                }
            }
        }
    }
}
