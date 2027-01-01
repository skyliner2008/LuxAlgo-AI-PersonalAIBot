package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*

@Composable
internal fun AutoBotReturnVolCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotReturnVolHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        ReturnVolState.TAIL_RISK -> VelaColors.BearBright
        ReturnVolState.SMOOTH -> VelaColors.BullBright
        ReturnVolState.VOLATILE -> VelaColors.WarnAmber
        ReturnVolState.INSUFFICIENT, ReturnVolState.EMPTY -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotReturnVolHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotReturnVolHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == ReturnVolState.EMPTY || summary.state == ReturnVolState.INSUFFICIENT) {
            Text(
                text = AutoBotReturnVolHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotReturnVolHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = if (summary.state == ReturnVolState.TAIL_RISK) VelaColors.BearBright else VelaColors.AccentCyan,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun AutoBotRegimeDriftCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotRegimeDriftHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        RegimeDriftState.IMPROVING -> VelaColors.BullBright
        RegimeDriftState.DECAYING -> VelaColors.BearBright
        RegimeDriftState.STABLE -> VelaColors.AccentCyan
        RegimeDriftState.LOW_SAMPLE -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotRegimeDriftHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotRegimeDriftHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == RegimeDriftState.LOW_SAMPLE) {
            Text(
                text = AutoBotRegimeDriftHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotRegimeDriftHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = badgeColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun AutoBotPnlSkewCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotPnlSkewHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        PnlSkewState.LOTTERY_DRIVEN -> VelaColors.WarnAmber
        PnlSkewState.NEGATIVE_SKEW -> VelaColors.BearBright
        PnlSkewState.BALANCED -> VelaColors.BullBright
        PnlSkewState.EMPTY -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotPnlSkewHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotPnlSkewHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == PnlSkewState.EMPTY) {
            Text(
                text = AutoBotPnlSkewHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotPnlSkewHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = badgeColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

// AutoBotCooldownGuardCard & AutoBotHourEdgeCard extracted to `ui/quant/AutoBotCooldownAndHourCards.kt` (Cycle 856).
// AutoBotSessionCard, AutoBotPerformanceCard & DirectionPerfTile extracted to `ui/quant/AutoBotSessionAndDirectionCards.kt`.
