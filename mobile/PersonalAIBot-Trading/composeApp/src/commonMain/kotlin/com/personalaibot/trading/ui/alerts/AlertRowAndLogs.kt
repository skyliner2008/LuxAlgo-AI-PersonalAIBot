package com.personalaibot.trading.ui.alerts

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.LiveInsightItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.AlertAuditFlag
import com.personalaibot.trading.ui.screens.AlertAuditHelper
import com.personalaibot.trading.ui.screens.AlertAuditSummary
import com.personalaibot.trading.ui.screens.AlertProximityHelper
import com.personalaibot.trading.ui.screens.AlertProximityTier
import com.personalaibot.trading.ui.screens.AlertRearmReadyHelper
import com.personalaibot.trading.ui.screens.AlertRearmStatus
import com.personalaibot.trading.ui.screens.AlertRearmSummary

/**
 * Alert row formatter, AI/decision log cards, and clear-triggered confirmation dialog
 * extracted from `AlertsScreen.kt`.
 */
@Composable
fun AlertFormattedRow(
    alert: PriceAlertItem,
    state: TradingUiState,
    strings: Strings,
    audit: AlertAuditSummary,
    rearmSummary: AlertRearmSummary,
    onToggle: () -> Unit,
    onRearm: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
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
        onToggle = onToggle,
        onRearm = onRearm,
        onEdit = onEdit,
        onDelete = onDelete,
    )
}

@Composable
fun AlertInsightLogCard(ins: LiveInsightItem) {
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

@Composable
fun AlertDecisionMarkLogCard(mark: DecisionMark) {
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

@Composable
fun ClearTriggeredAlertsDialog(
    triggeredCount: Int,
    strings: Strings,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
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
                    text = "${strings.alertsClearConfirmBody} ($triggeredCount)",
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
                            .clickable(onClick = onDismiss)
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
                            .clickable(onClick = onConfirm)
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
