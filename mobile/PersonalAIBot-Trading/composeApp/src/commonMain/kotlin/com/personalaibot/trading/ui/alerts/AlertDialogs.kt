package com.personalaibot.trading.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*

@Composable
internal fun EmptyAlertsCard(strings: Strings) {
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
internal fun AlertRowCard(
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
internal fun AlertEditorDialog(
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
