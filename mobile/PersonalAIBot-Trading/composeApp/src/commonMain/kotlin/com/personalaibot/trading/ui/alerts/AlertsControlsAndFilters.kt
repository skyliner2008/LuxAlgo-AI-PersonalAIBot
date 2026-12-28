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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AlertFilterHealthHelper
import com.personalaibot.trading.ui.screens.AlertFilterHealthSummary
import com.personalaibot.trading.ui.screens.AlertGroupHelper
import com.personalaibot.trading.ui.screens.AlertSymbolGroup

/**
 * Pure status, search, symbol-group, and active-filter composables extracted from
 * `AlertsScreen.kt` (Wave 71, Cycle 417) so `AlertsScreen.kt` drops comfortably
 * `< 680` lines with zero visual or behavioral changes.
 */
@Composable
internal fun AlertsPulseStatusCard(
    pulseEnabled: Boolean,
    strings: Strings,
    onOpenSettings: () -> Unit,
    onTogglePulseLoop: (Boolean) -> Unit,
) {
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
                imageVector = if (pulseEnabled) Icons.Outlined.Notifications else Icons.Outlined.NotificationsOff,
                contentDescription = null,
                tint = if (pulseEnabled) VelaColors.AccentCyan else VelaColors.TextSecondary,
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
                        .background(if (pulseEnabled) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                        .border(
                            1.dp,
                            if (pulseEnabled) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                            RoundedCornerShape(18.dp),
                        )
                        .clickable { onTogglePulseLoop(!pulseEnabled) }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                ) {
                    Text(
                        text = if (pulseEnabled) "Live Pulse: ON" else "Live Pulse: OFF",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (pulseEnabled) VelaColors.AccentCyan else VelaColors.TextSecondary,
                    )
                }
            }
        }
    }
}

@Composable
internal fun AlertsSearchBar(
    searchQuery: String,
    lang: AppLang,
    cancelCd: String,
    onQueryChange: (String) -> Unit,
) {
    OutlinedTextField(
        value = searchQuery,
        onValueChange = onQueryChange,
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
                    contentDescription = cancelCd,
                    tint = VelaColors.TextMuted,
                    modifier = Modifier.size(17.dp).clickable { onQueryChange("") },
                )
            }
        },
        placeholder = {
            Text(
                text = when (lang) {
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

@Composable
internal fun AlertsSymbolGroupStrip(
    totalAlerts: Int,
    lang: AppLang,
    symbolGroups: List<AlertSymbolGroup>,
    effectiveSymbolGroup: String?,
    onSelectGroup: (String?) -> Unit,
) {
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
                .clickable { onSelectGroup(null) }
                .padding(horizontal = 8.dp, vertical = 4.dp),
        ) {
            Text(
                text = AlertGroupHelper.allChipLabel(totalAlerts, lang),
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
                        onSelectGroup(if (selected) null else group.bareSymbol)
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

@Composable
internal fun AlertsActiveFilterBar(
    filterHealth: AlertFilterHealthSummary,
    lang: AppLang,
    onReset: () -> Unit,
) {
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
                text = AlertFilterHealthHelper.filterBadgeText(filterHealth, lang),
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
                        text = AlertFilterHealthHelper.nearPillText(filterHealth.filteredNearCount, lang),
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
                .clickable(onClick = onReset)
                .padding(horizontal = 8.dp, vertical = 3.dp),
        ) {
            Text(
                text = AlertFilterHealthHelper.resetLabel(lang),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.AccentCyan,
                maxLines = 1,
            )
        }
    }
}
