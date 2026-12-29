package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*

@Composable
internal fun AutoBotConcentrationCard(
    positions: List<PositionItem>,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(positions, trades) {
        AutoBotConcentrationHelper.analyze(positions = positions, closedTrades = trades)
    }
    val tierColor = when (summary.tier) {
        ConcentrationTier.SINGLE_BET -> VelaColors.BearBright
        ConcentrationTier.CONCENTRATED -> VelaColors.WarnAmber
        ConcentrationTier.BALANCED -> VelaColors.BullBright
        ConcentrationTier.EMPTY -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        ConcentrationTier.SINGLE_BET -> VelaColors.BearBright.copy(alpha = 0.55f)
        ConcentrationTier.CONCENTRATED -> VelaColors.WarnAmber.copy(alpha = 0.45f)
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
                text = AutoBotConcentrationHelper.titleLabel(lang),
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
                    text = AutoBotConcentrationHelper.tierBadge(summary.tier, lang),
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
                label = AutoBotConcentrationHelper.topLeaderLabel(lang),
                value = summary.topSymbol?.take(8) ?: "—",
                sub = AutoBotConcentrationHelper.formatPct(summary.topSharePct),
                valueColor = if (summary.topSymbol != null) tierColor else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotConcentrationHelper.basisLabel(summary.basis, lang),
                value = if (summary.basis == ConcentrationBasis.OPEN_BOOK) {
                    "$${OrderSpreadCostHelper.formatFixed(summary.openTotalNotionalUsd, 0)}"
                } else {
                    "${summary.closedTradeCount}t"
                },
                sub = if (summary.basis == ConcentrationBasis.OPEN_BOOK) "${summary.openSymbolCount} pos" else "${summary.closedUniqueSymbols} sym",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotConcentrationHelper.symbolsLabel(lang),
                value = "${summary.uniqueSymbols}",
                sub = if (summary.tier == ConcentrationTier.SINGLE_BET) "≥80%" else if (summary.tier == ConcentrationTier.CONCENTRATED) "≥50%" else "<50%",
                valueColor = if (summary.uniqueSymbols >= 3) VelaColors.BullBright else VelaColors.TextSecondary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotPayoffCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotPayoffHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        PayoffEdgeTier.POSITIVE_EDGE -> VelaColors.BullBright
        PayoffEdgeTier.MARGINAL -> VelaColors.WarnAmber
        PayoffEdgeTier.NEGATIVE_EDGE -> VelaColors.BearBright
        PayoffEdgeTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        PayoffEdgeTier.NEGATIVE_EDGE -> VelaColors.BearBright.copy(alpha = 0.55f)
        PayoffEdgeTier.MARGINAL -> VelaColors.WarnAmber.copy(alpha = 0.45f)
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
                text = AutoBotPayoffHelper.titleLabel(lang),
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
                    text = AutoBotPayoffHelper.tierBadge(summary.tier, lang),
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
                label = AutoBotPayoffHelper.payoffLabel(lang),
                value = AutoBotPayoffHelper.formatPayoff(summary.payoffRatio),
                sub = if (summary.avgWinUsd != null && summary.avgLossUsd != null) {
                    "$${OrderSpreadCostHelper.formatFixed(summary.avgWinUsd, 0)}/$${OrderSpreadCostHelper.formatFixed(summary.avgLossUsd, 0)}"
                } else {
                    "${summary.winCount}W/${summary.lossCount}L"
                },
                valueColor = if (summary.payoffRatio != null && summary.payoffRatio >= 1.5) VelaColors.BullBright else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotPayoffHelper.breakEvenLabel(lang),
                value = if (summary.breakEvenWinRatePct != null) {
                    "${OrderSpreadCostHelper.formatFixed(summary.breakEvenWinRatePct, 1)}%"
                } else {
                    "—"
                },
                sub = if (summary.winRatePct != null) {
                    "WR ${OrderSpreadCostHelper.formatFixed(summary.winRatePct, 1)}%"
                } else {
                    "0t"
                },
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotPayoffHelper.marginLabel(lang),
                value = AutoBotPayoffHelper.formatSignedPct(summary.edgeMarginPct),
                sub = if (summary.expectancyUsd != null) {
                    AutoBotSessionHelper.formatSignedUsd(summary.expectancyUsd)
                } else {
                    "—"
                },
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
        }
        val expBridge = remember(trades) { AutoBotExpectancyHelper.evaluate(trades) }
        if (expBridge.state != FeeExpectancyState.EMPTY) {
            val expColor = when (expBridge.state) {
                FeeExpectancyState.HEALTHY -> VelaColors.BullBright
                FeeExpectancyState.HEAVY_DRAG -> VelaColors.WarnAmber
                FeeExpectancyState.FEE_KILLED, FeeExpectancyState.NEGATIVE_GROSS -> VelaColors.BearBright
                FeeExpectancyState.EMPTY -> VelaColors.TextMuted
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = AutoBotExpectancyHelper.bridgeText(expBridge, lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(expColor.copy(alpha = 0.14f))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = AutoBotExpectancyHelper.stateBadge(expBridge.state, lang),
                        fontSize = 8.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = expColor,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
