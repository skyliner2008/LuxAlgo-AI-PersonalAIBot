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
import com.personalaibot.trading.ui.screens.AutoBotDrawdownContribHelper
import com.personalaibot.trading.ui.screens.AutoBotHoldEdgeHelper
import com.personalaibot.trading.ui.screens.AutoBotReasonStatsHelper
import com.personalaibot.trading.ui.screens.AutoBotSessionHelper
import com.personalaibot.trading.ui.screens.AutoBotSymbolEdgeHelper
import com.personalaibot.trading.ui.screens.DrawdownContribState

@Composable
internal fun AutoBotSymbolEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSymbolEdgeHelper.summarize(trades) }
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
                text = AutoBotSymbolEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.totalSymbols > 0) {
                Text(
                    text = "${summary.totalSymbols} SYM · ${summary.validTrades}t",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotSymbolEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                for (row in summary.rows) {
                    val isBest = row.symbol == summary.bestSymbol
                    val isWeak = row.symbol == summary.weakSymbol
                    val valColor = when {
                        row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(
                                0.6.dp,
                                when {
                                    isBest -> VelaColors.BullBright.copy(alpha = 0.45f)
                                    isWeak -> VelaColors.BearBright.copy(alpha = 0.45f)
                                    else -> VelaColors.BorderSubtle
                                },
                                RoundedCornerShape(8.dp),
                            )
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = row.symbol,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                            )
                            if (isBest || isWeak) {
                                val badgeCol = if (isBest) VelaColors.BullBright else VelaColors.BearBright
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(badgeCol.copy(alpha = 0.14f))
                                        .padding(horizontal = 4.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = if (isBest) AutoBotSymbolEdgeHelper.bestTag(lang) else AutoBotSymbolEdgeHelper.weakTag(lang),
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = badgeCol,
                                    )
                                }
                            }
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${row.trades}t · ${row.winRatePct.toInt()}% · PF ${AutoBotSymbolEdgeHelper.formatPf(row)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            Text(
                                text = AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = valColor,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun AutoBotHoldEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotHoldEdgeHelper.summarize(trades) }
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
                text = AutoBotHoldEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.validTrades > 0) {
                Text(
                    text = "${summary.validTrades}t",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotHoldEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                for (row in summary.rows) {
                    val isBest = row.bucket == summary.bestBucket
                    val isWeak = row.bucket == summary.weakBucket
                    val valColor = when {
                        row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = AutoBotHoldEdgeHelper.bucketLabel(row.bucket, lang),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                            )
                            if (isBest || isWeak) {
                                val badgeCol = if (isBest) VelaColors.BullBright else VelaColors.BearBright
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(badgeCol.copy(alpha = 0.16f))
                                        .padding(horizontal = 4.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = if (isBest) AutoBotHoldEdgeHelper.bestTag(lang) else AutoBotHoldEdgeHelper.weakTag(lang),
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = badgeCol,
                                    )
                                }
                            }
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${row.trades}t · ${row.winRatePct.toInt()}%",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            Text(
                                text = AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = valColor,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun AutoBotDrawdownContribCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotDrawdownContribHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        DrawdownContribState.CONCENTRATED -> VelaColors.BearBright
        DrawdownContribState.SPREAD -> VelaColors.WarnAmber
        DrawdownContribState.ZERO_LOSS -> VelaColors.BullBright
        DrawdownContribState.EMPTY -> VelaColors.TextMuted
    }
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
                text = AutoBotDrawdownContribHelper.cardTitle(lang),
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
                    text = AutoBotDrawdownContribHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        when (summary.state) {
            DrawdownContribState.EMPTY -> Text(
                text = AutoBotDrawdownContribHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
            DrawdownContribState.ZERO_LOSS -> Text(
                text = AutoBotDrawdownContribHelper.zeroLossHint(lang),
                fontSize = 10.sp,
                color = VelaColors.BullBright,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                summary.topLossSymbol?.let { sym ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${AutoBotDrawdownContribHelper.topSymbolLabel(lang)} · $sym",
                            fontSize = 10.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "${AutoBotSessionHelper.formatSignedUsd(-summary.topLossSymbolUsd)} (${AutoBotDrawdownContribHelper.formatShare(summary.topLossSymbolSharePct)})",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                        )
                    }
                }
                summary.topLossReason?.let { reason ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${AutoBotDrawdownContribHelper.topReasonLabel(lang)} · ${AutoBotReasonStatsHelper.bucketLabel(reason, lang)}",
                            fontSize = 10.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "${AutoBotSessionHelper.formatSignedUsd(-summary.topLossReasonUsd)} (${AutoBotDrawdownContribHelper.formatShare(summary.topLossReasonSharePct)})",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.WarnAmber,
                        )
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${summary.lossTrades}/${summary.validTrades}L · ${AutoBotSessionHelper.formatSignedUsd(-summary.grossLossUsd)}",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                    Text(
                        text = AutoBotDrawdownContribHelper.recoveryText(summary, lang),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = if (summary.netDeficitUsd <= 1e-9) VelaColors.BullBright else VelaColors.AccentCyan,
                    )
                }
            }
        }
    }
}
