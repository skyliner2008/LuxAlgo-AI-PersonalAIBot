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

@Composable
internal fun AutoBotCooldownGuardCard(
    equity: Double,
    maxDrawdownUsd: Double,
    maxDrawdownPct: Double,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val guard = remember(equity, maxDrawdownUsd, maxDrawdownPct, trades) {
        AutoBotCooldownGuardHelper.evaluate(
            currentEquity = equity,
            maxDrawdownUsd = maxDrawdownUsd,
            maxDrawdownPct = maxDrawdownPct,
            tradesNewestFirst = trades,
        )
    }
    val tone = when (guard.action) {
        AutoBotGuardAction.COOLDOWN -> VelaColors.BearBright
        AutoBotGuardAction.REDUCE_SIZE -> VelaColors.WarnAmber
        AutoBotGuardAction.ACTIVE -> VelaColors.BullBright
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, tone.copy(alpha = if (guard.action == AutoBotGuardAction.ACTIVE) 0.28f else 0.55f), RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotCooldownGuardHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(tone.copy(alpha = 0.14f))
                    .border(0.6.dp, tone.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                    .padding(horizontal = 6.dp, vertical = 1.dp),
            ) {
                Text(
                    text = AutoBotCooldownGuardHelper.actionLabel(guard.action, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tone,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.streakLabel(lang),
                value = "${guard.consecutiveLosses}L",
                sub = if (guard.recommendedPauseMin > 0) "${guard.recommendedPauseMin}m" else "OK",
                valueColor = if (guard.triggeredByStreak) tone else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.ddLabel(lang),
                value = "${OrderSpreadCostHelper.formatFixed(guard.drawdownPct, 1)}%",
                sub = "+${OrderSpreadCostHelper.formatFixed(guard.requiredReturnPct, 1)}%",
                valueColor = if (guard.triggeredByDrawdown) tone else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.sizeLabel(lang),
                value = "${OrderSpreadCostHelper.formatFixed(guard.sizeMultiplier, 1)}x",
                sub = if (guard.action == AutoBotGuardAction.ACTIVE) "FULL" else "CAP",
                valueColor = tone,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotHourEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotHourEdgeHelper.summarize(trades) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotHourEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.bestBlock != null || summary.worstBlock != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    summary.bestBlock?.let { best ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.BullBright.copy(alpha = 0.14f))
                                .border(0.6.dp, VelaColors.BullBright.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = "${AutoBotHourEdgeHelper.bestTag(lang)} ${best.hoursLabel}",
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BullBright,
                                maxLines = 1,
                            )
                        }
                    }
                    summary.worstBlock?.let { worst ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.BearBright.copy(alpha = 0.14f))
                                .border(0.6.dp, VelaColors.BearBright.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = "${AutoBotHourEdgeHelper.worstTag(lang)} ${worst.hoursLabel}",
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BearBright,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotHourEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (b in summary.buckets) {
                    val col = when {
                        b.trades == 0 -> VelaColors.TextMuted
                        b.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        b.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    val wr = b.winRatePct?.let { "${it.toInt()}%" } ?: "—"
                    AutoBotExtremeMiniBox(
                        label = b.block.hoursLabel,
                        value = if (b.trades == 0) "—" else AutoBotSessionHelper.formatSignedUsd(b.netPnlUsd),
                        sub = "${b.trades}t · $wr",
                        valueColor = col,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

// AutoBotSessionCard, AutoBotPerformanceCard & DirectionPerfTile extracted to `ui/quant/AutoBotSessionAndDirectionCards.kt`.
