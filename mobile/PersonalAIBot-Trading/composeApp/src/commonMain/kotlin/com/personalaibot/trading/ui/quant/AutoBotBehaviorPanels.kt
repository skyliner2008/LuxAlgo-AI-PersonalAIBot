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

/**
 * Reason-stats and streak/tilt behavioral panels split from `AutoBotEdgePanels.kt`
 * (Wave 152, Cycle 826) — same package, zero caller edits, zero UI/i18n drift.
 */
@Composable
internal fun AutoBotReasonStatsCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val stats = remember(trades) { AutoBotReasonStatsHelper.summarize(trades) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotReasonStatsHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotReasonStatsHelper.leaderPillText(stats.topSymbol, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            stats.rows.forEach { row ->
                val color = when {
                    row.count == 0 -> VelaColors.TextMuted
                    row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                    row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                    else -> VelaColors.TextSecondary
                }
                AutoBotExtremeMiniBox(
                    label = AutoBotReasonStatsHelper.bucketLabel(row.bucket, lang),
                    value = if (row.count > 0) "${row.winRatePct.toInt()}%" else "—",
                    sub = if (row.count > 0) "${row.count}t ${AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd)}" else "0t",
                    valueColor = color,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
internal fun AutoBotStreakCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotStreakHelper.analyze(trades) }
    val tierColor = when (summary.tiltTier) {
        StreakTiltTier.TILT_STOP -> VelaColors.BearBright
        StreakTiltTier.COOL_DOWN -> VelaColors.WarnAmber
        StreakTiltTier.HOT_RUN -> VelaColors.BullBright
        StreakTiltTier.NEUTRAL -> VelaColors.TextSecondary
    }
    val curColor = when (summary.currentDirection) {
        StreakDirection.WIN -> VelaColors.BullBright
        StreakDirection.LOSS -> VelaColors.BearBright
        StreakDirection.NONE -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tiltTier) {
        StreakTiltTier.TILT_STOP -> VelaColors.BearBright.copy(alpha = 0.55f)
        StreakTiltTier.COOL_DOWN -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotStreakHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotStreakHelper.tierBadge(summary.tiltTier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.currentLabel(lang),
                value = AutoBotStreakHelper.formatCurrentCode(summary),
                sub = if (summary.currentCount > 0) AutoBotSessionHelper.formatSignedUsd(summary.currentStreakPnlUsd) else "${summary.totalTrades}t",
                valueColor = curColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.maxWinLabel(lang),
                value = if (summary.maxWinStreak > 0) "${summary.maxWinStreak}W" else "—",
                sub = "${summary.totalTrades}t",
                valueColor = if (summary.maxWinStreak > 0) VelaColors.BullBright else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.maxLossLabel(lang),
                value = if (summary.maxLossStreak > 0) "${summary.maxLossStreak}L" else "—",
                sub = if (summary.maxLossStreak >= AutoBotStreakHelper.TILT_STOP_LOSS_COUNT) "≥4L" else "<4L",
                valueColor = if (summary.maxLossStreak > 0) VelaColors.BearBright else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
        }
    }
}
