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
import androidx.compose.material.icons.rounded.DeleteOutline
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

/**
 * Screen 4: Alerts (การแจ้งเตือน) — faithfully matching Vela mobile Screenshot 4:
 *  - Bold "การแจ้งเตือน" header + circular "+" button
 *  - Segmented pill filter bar: ใช้งานอยู่ | สัญญาณ AI/Pine | หยุดชั่วคราว | บันทึกเหตุการณ์
 *  - Live notification / Gemini Live Pulse status card with "เปิดการตั้งค่า" pill button
 *  - Active counter summary + bold white pill CTA "การแจ้งเตือนใหม่"
 *  - Empty state card (bell icon) OR scrollable active Price Alerts & Gemini Live Pulse insights!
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
) {
    var selectedSegment by remember { mutableIntStateOf(0) }
    var showCreateDialog by remember { mutableStateOf(false) }

    val segments = listOf(
        strings.alertsTabActive,
        strings.alertsTabAiPine,
        strings.alertsTabPaused,
        strings.alertsTabLogs,
    )

    val activeAlerts = state.alerts.filter { it.active && !it.triggered }
    val pausedAlerts = state.alerts.filter { !it.active && !it.triggered }
    val triggeredAlerts = state.alerts.filter { it.triggered }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ObsidianBg)
            .statusBarsPadding(),
    ) {
        // Header: "การแจ้งเตือน" + "+" circle button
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

        // Segmented Filter Pill Strip (matching Screenshot 4!)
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
                        fontSize = 13.5.sp,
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
            // Notification / Gemini Live Pulse Status Card (Screenshot 4)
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

            // Counter Row + Crisp White Pill CTA Button ("การแจ้งเตือนใหม่" matching Screenshot 4!)
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = "${strings.alertsTabActive}: ${activeAlerts.size}  ·  ${strings.alertsTabAiPine}: ${state.liveInsights.size}",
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

            when (selectedSegment) {
                0 -> {
                    if (activeAlerts.isEmpty()) {
                        item { EmptyAlertsCard(strings = strings) }
                    } else {
                        items(activeAlerts, key = { it.id }) { alert ->
                            AlertRowCard(
                                symbol = alert.symbol,
                                badge = "${alert.condition} ${formatPrice(alert.targetPrice)}",
                                subtitle = alert.note,
                                positive = alert.condition == "ABOVE",
                                onToggle = { onToggleAlert(alert.id) },
                                onDelete = { onDeleteAlert(alert.id) },
                            )
                        }
                    }
                }
                1 -> {
                    if (state.liveInsights.isEmpty()) {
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
                    }
                }
                2 -> {
                    if (pausedAlerts.isEmpty()) {
                        item { EmptyAlertsCard(strings = strings) }
                    } else {
                        items(pausedAlerts, key = { it.id }) { alert ->
                            AlertRowCard(
                                symbol = alert.symbol,
                                badge = "PAUSED · ${formatPrice(alert.targetPrice)}",
                                subtitle = alert.note,
                                positive = false,
                                onToggle = { onToggleAlert(alert.id) },
                                onDelete = { onDeleteAlert(alert.id) },
                            )
                        }
                    }
                }
                else -> {
                    if (triggeredAlerts.isEmpty() && state.decisionMarks.isEmpty()) {
                        item { EmptyAlertsCard(strings = strings) }
                    } else {
                        items(triggeredAlerts, key = { "trig-${it.id}" }) { alert ->
                            AlertRowCard(
                                symbol = alert.symbol,
                                badge = "TRIGGERED · ${alert.condition} ${formatPrice(alert.targetPrice)}",
                                subtitle = alert.note,
                                positive = alert.condition == "ABOVE",
                                onToggle = { onToggleAlert(alert.id) },
                                onDelete = { onDeleteAlert(alert.id) },
                            )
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
    }

    if (showCreateDialog) {
        CreateAlertDialog(
            defaultSymbol = state.activeSymbol,
            defaultPrice = state.activePrice,
            strings = strings,
            onCreate = { sym, cond, target, note ->
                showCreateDialog = false
                onCreateAlert(sym, cond, target, note)
            },
            onDismiss = { showCreateDialog = false },
        )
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
    subtitle: String,
    positive: Boolean,
    onToggle: () -> Unit,
    onDelete: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .clickable(onClick = onToggle)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(symbol, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(if (positive) VelaColors.BullPillBg else VelaColors.BearPillBg)
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                ) {
                    Text(badge, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = if (positive) VelaColors.BullBright else VelaColors.BearBright)
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(subtitle, fontSize = 12.5.sp, color = VelaColors.TextSecondary)
        }
        Icon(
            Icons.Rounded.DeleteOutline,
            contentDescription = "Delete",
            tint = VelaColors.TextMuted,
            modifier = Modifier.size(20.dp).clickable(onClick = onDelete),
        )
    }
}

@Composable
private fun CreateAlertDialog(
    defaultSymbol: String,
    defaultPrice: Double,
    strings: Strings,
    onCreate: (String, String, Double, String) -> Unit,
    onDismiss: () -> Unit,
) {
    var symbol by remember { mutableStateOf(defaultSymbol) }
    var condition by remember { mutableStateOf("ABOVE") }
    var target by remember { mutableStateOf(formatPrice(defaultPrice * 1.005).replace(",", "")) }
    var note by remember { mutableStateOf("") }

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
                    Text(strings.alertsNewBtn, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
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
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf("ABOVE", "BELOW").forEach { c ->
                        val active = condition == c
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.ActiveNavPill else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { condition = c }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(c, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary)
                        }
                    }
                }
                OutlinedTextField(
                    value = target,
                    onValueChange = { target = it },
                    label = { Text(strings.alertsTargetPrice, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("Note", fontSize = 11.sp) },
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
                        onCreate(symbol, condition, target.toDoubleOrNull() ?: defaultPrice, note)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color.White),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(strings.alertsCreate, fontWeight = FontWeight.Bold, color = Color(0xFF0A0D12))
                }
            }
        }
    }
}
