package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*
@Composable
internal fun AutoBotFeeDragCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotFeeDragHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        FeeDragTier.LOW -> VelaColors.BullBright
        FeeDragTier.MODERATE -> VelaColors.WarnAmber
        FeeDragTier.HEAVY -> VelaColors.BearBright
        FeeDragTier.EMPTY -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        FeeDragTier.HEAVY -> VelaColors.BearBright.copy(alpha = 0.55f)
        FeeDragTier.MODERATE -> VelaColors.WarnAmber.copy(alpha = 0.45f)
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
                text = AutoBotFeeDragHelper.titleLabel(lang),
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
                    text = if (summary.feeFlippedSign) {
                        "${AutoBotFeeDragHelper.tierBadge(summary.tier, lang)} · ${AutoBotFeeDragHelper.flippedTag(lang)}"
                    } else {
                        AutoBotFeeDragHelper.tierBadge(summary.tier, lang)
                    },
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
                label = AutoBotFeeDragHelper.feesLabel(lang),
                value = "$${OrderSpreadCostHelper.formatFixed(summary.totalFeesUsd, 2)}",
                sub = if (summary.totalTrades > 0) {
                    "~$${OrderSpreadCostHelper.formatFixed(summary.avgFeeUsd, 2)}/t"
                } else {
                    "0t"
                },
                valueColor = if (summary.totalFeesUsd > 0.0) VelaColors.WarnAmber else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotFeeDragHelper.dragLabel(lang),
                value = AutoBotFeeDragHelper.formatDragPct(summary.feeDragPct),
                sub = "GP $${OrderSpreadCostHelper.formatFixed(summary.grossProfitUsd, 0)}",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotFeeDragHelper.grossNetLabel(lang),
                value = AutoBotSessionHelper.formatSignedUsd(summary.netPnlUsd),
                sub = AutoBotSessionHelper.formatSignedUsd(summary.grossNetUsd),
                valueColor = when {
                    summary.netPnlUsd > 1e-9 -> VelaColors.BullBright
                    summary.netPnlUsd < -1e-9 -> VelaColors.BearBright
                    else -> VelaColors.TextPrimary
                },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotSizingDriftCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSizingDriftHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        SizingDriftTier.CONSISTENT -> VelaColors.BullBright
        SizingDriftTier.DRIFT -> VelaColors.WarnAmber
        SizingDriftTier.ERRATIC -> VelaColors.BearBright
        SizingDriftTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        SizingDriftTier.ERRATIC -> VelaColors.BearBright.copy(alpha = 0.55f)
        SizingDriftTier.DRIFT -> VelaColors.WarnAmber.copy(alpha = 0.45f)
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
                text = AutoBotSizingDriftHelper.titleLabel(lang),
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
                    text = AutoBotSizingDriftHelper.tierBadge(summary.tier, lang),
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
                label = AutoBotSizingDriftHelper.cvLabel(lang),
                value = if (summary.sampleCount >= AutoBotSizingDriftHelper.MIN_TRADES) {
                    "${OrderSpreadCostHelper.formatFixed(summary.cvPct, 1)}%"
                } else {
                    "—"
                },
                sub = "${summary.sampleCount}t",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotSizingDriftHelper.ratioLabel(lang),
                value = if (summary.maxMinRatio > 0.0) {
                    "${OrderSpreadCostHelper.formatFixed(summary.maxMinRatio, 2)}x"
                } else {
                    "—"
                },
                sub = "${AutoBotSizingDriftHelper.formatCompactUsd(summary.minNotionalUsd)}–${AutoBotSizingDriftHelper.formatCompactUsd(summary.maxNotionalUsd)}",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotSizingDriftHelper.latestLabel(lang),
                value = if (summary.latestNotionalUsd > 0.0) {
                    AutoBotSizingDriftHelper.formatCompactUsd(summary.latestNotionalUsd)
                } else {
                    "—"
                },
                sub = if (summary.avgNotionalUsd > 0.0) {
                    "avg ${AutoBotSizingDriftHelper.formatCompactUsd(summary.avgNotionalUsd)}"
                } else {
                    "—"
                },
                valueColor = if (summary.isLatestSpike) VelaColors.WarnAmber else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotRrRealizationCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotRrRealizationHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        RrRealizationTier.OUTPERFORM -> VelaColors.BullBright
        RrRealizationTier.ON_TARGET -> VelaColors.AccentCyan
        RrRealizationTier.EARLY_EXIT -> VelaColors.WarnAmber
        RrRealizationTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        RrRealizationTier.EARLY_EXIT -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        RrRealizationTier.OUTPERFORM -> VelaColors.BullBright.copy(alpha = 0.45f)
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
                text = AutoBotRrRealizationHelper.titleLabel(lang),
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
                    text = AutoBotRrRealizationHelper.tierBadge(summary.tier, lang),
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
                label = AutoBotRrRealizationHelper.realizedLabel(lang),
                value = AutoBotPayoffHelper.formatPayoff(summary.realizedR),
                sub = "vs ${OrderSpreadCostHelper.formatFixed(summary.plannedR, 1)}R",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRrRealizationHelper.captureLabel(lang),
                value = if (summary.captureRatio != null) {
                    "${OrderSpreadCostHelper.formatFixed(summary.captureRatio * 100.0, 0)}%"
                } else {
                    "—"
                },
                sub = AutoBotRrRealizationHelper.formatSignedGapR(summary.gapR),
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRrRealizationHelper.exitsLabel(lang),
                value = "${summary.tpHitCount} / ${summary.manualExitCount}",
                sub = "${summary.totalTrades}t",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotExtremeMiniBox(
    label: String,
    value: String,
    sub: String,
    valueColor: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
            .padding(horizontal = 7.dp, vertical = 5.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(text = label, fontSize = 9.sp, color = VelaColors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            text = value,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = valueColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (sub.isNotEmpty()) {
            Text(
                text = sub,
                fontSize = 8.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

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

