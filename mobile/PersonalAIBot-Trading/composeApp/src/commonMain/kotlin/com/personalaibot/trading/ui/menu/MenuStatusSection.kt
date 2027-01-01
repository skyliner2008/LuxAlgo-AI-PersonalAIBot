package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AutoBotConsistencyHelper
import com.personalaibot.trading.ui.screens.ConsistencyGateStatus
import com.personalaibot.trading.ui.screens.MenuJournalStatus
import com.personalaibot.trading.ui.screens.MenuJournalSummaryHelper
import com.personalaibot.trading.ui.screens.MenuRiskGuardHelper
import com.personalaibot.trading.ui.screens.MenuRiskGuardSummary
import com.personalaibot.trading.ui.screens.MenuRiskTier
import com.personalaibot.trading.ui.screens.MenuSessionPulse
import com.personalaibot.trading.ui.screens.MenuSessionPulseHelper

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MenuJournalStatusStrip(
    status: MenuJournalStatus,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val wrColor = when {
        status.winRatePct == null -> VelaColors.TextMuted
        status.winRatePct >= 50.0 -> VelaColors.BullBright
        status.winRatePct < 45.0 -> VelaColors.BearBright
        else -> VelaColors.WarnAmber
    }
    val consistencyColor = when (status.consistency.status) {
        ConsistencyGateStatus.PASS -> VelaColors.BullBright
        ConsistencyGateStatus.WARN -> VelaColors.WarnAmber
        ConsistencyGateStatus.BREACH -> VelaColors.BearBright
        ConsistencyGateStatus.NO_PROFIT -> VelaColors.TextMuted
    }
    val bestDirText = MenuJournalSummaryHelper.bestDirectionLabel(status.bestDirection, lang)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.tradesLabel(status.closedTrades, lang),
                textColor = VelaColors.TextPrimary,
                borderColor = VelaColors.BorderSubtle,
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.winRateLabel(status.winRatePct),
                textColor = wrColor,
                borderColor = wrColor.copy(alpha = 0.35f),
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.consistencyPillText(status.consistency, lang),
                textColor = consistencyColor,
                borderColor = consistencyColor.copy(alpha = 0.4f),
            )
            if (bestDirText != null) {
                MenuJournalMiniPill(
                    text = bestDirText,
                    textColor = VelaColors.AccentCyan,
                    borderColor = VelaColors.AccentCyan.copy(alpha = 0.35f),
                )
            }
        }
        if (
            status.consistency.status == ConsistencyGateStatus.WARN ||
            status.consistency.status == ConsistencyGateStatus.BREACH
        ) {
            Text(
                text = AutoBotConsistencyHelper.footerHint(status.consistency, lang),
                fontSize = 11.sp,
                color = consistencyColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun MenuJournalMiniPill(
    text: String,
    textColor: Color,
    borderColor: Color,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.8.dp, borderColor, RoundedCornerShape(10.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Text(
            text = text,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = textColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MenuRiskGuardStrip(
    summary: MenuRiskGuardSummary,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val tierColor = when (summary.tier) {
        MenuRiskTier.SAFE -> VelaColors.BullBright
        MenuRiskTier.CAUTION -> VelaColors.WarnAmber
        MenuRiskTier.CRITICAL, MenuRiskTier.LOCKED -> VelaColors.BearBright
    }
    val killColor = if (summary.killSwitchOn) VelaColors.BearBright else VelaColors.AccentCyan
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.tierLabel(summary.tier, lang),
            textColor = tierColor,
            borderColor = tierColor.copy(alpha = 0.45f),
        )
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.killBadgeLabel(summary.killSwitchOn, lang),
            textColor = killColor,
            borderColor = killColor.copy(alpha = 0.4f),
        )
        Spacer(Modifier.weight(1f))
        Text(
            text = MenuRiskGuardHelper.bufferLabel(summary, lang),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Monospace,
            color = tierColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MenuSessionPulseStrip(
    pulse: MenuSessionPulse,
    lang: AppLang,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = MenuSessionPulseHelper.headerLabel(lang),
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = VelaColors.TextMuted,
            maxLines = 1,
        )
        Spacer(Modifier.weight(1f))
        MenuJournalMiniPill(
            text = MenuSessionPulseHelper.openPillLabel(pulse.openCount, lang),
            textColor = if (pulse.hasOpen) VelaColors.BullBright else VelaColors.TextMuted,
            borderColor = (if (pulse.hasOpen) VelaColors.BullBright else VelaColors.BorderSubtle).copy(alpha = 0.45f),
        )
        if (pulse.extendedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.extendedPillLabel(pulse.extendedCount, lang),
                textColor = VelaColors.WarnAmber,
                borderColor = VelaColors.WarnAmber.copy(alpha = 0.45f),
            )
        }
        if (pulse.closedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.closedPillLabel(pulse.closedCount, lang),
                textColor = VelaColors.TextSecondary,
                borderColor = VelaColors.BorderStrong,
            )
        }
    }
}

@Composable
fun MenuNavRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = VelaColors.TextPrimary, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
            Text(subtitle, fontSize = 11.5.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.TextSecondary)
    }
}
