package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.LiveInsightItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

/**
 * Co-Pilot proposal card, 4-Agent stage trace, and live pulse cards
 * extracted from [AutoBotScannerSection] (Wave 88, Cycle 504).
 */
@Composable
internal fun CoPilotProposalCard(
    proposal: TradeProposalItem,
    strings: Strings,
    onApprove: () -> Unit,
    onReject: () -> Unit,
) {
    val isLong = proposal.side == "buy"
    val sideColor = if (isLong) VelaColors.BullBright else VelaColors.BearBright
    val sideText = if (isLong) "LONG" else "SHORT"

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Color(0xFF102026))
            .border(1.2.dp, Color(0xFFF59E0B).copy(alpha = 0.75f), RoundedCornerShape(18.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.Shield, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(16.dp))
                Text(
                    text = strings.botProposalTitle,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFFF59E0B),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(8.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(sideColor.copy(alpha = 0.18f))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(
                    text = "$sideText · ${proposal.confidence}%",
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = sideColor,
                    maxLines = 1,
                )
            }
        }

        Text(
            text = "${proposal.displaySymbol} (${proposal.timeframe})  @  ${formatPrice(proposal.entryPrice)}",
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.TextPrimary,
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.BullGreen.copy(alpha = 0.10f))
                    .border(1.dp, VelaColors.BullBright.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Text("TP (+${formatPrice(proposal.tpPct, 2)}%)", fontSize = 10.sp, color = VelaColors.BullBright.copy(alpha = 0.85f))
                Text(
                    formatPrice(proposal.takeProfitPrice),
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BullBright,
                    maxLines = 1,
                )
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.BearRed.copy(alpha = 0.10f))
                    .border(1.dp, VelaColors.BearBright.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Text("SL (-${formatPrice(proposal.slPct, 2)}%)", fontSize = 10.sp, color = VelaColors.BearBright.copy(alpha = 0.85f))
                Text(
                    formatPrice(proposal.stopLossPrice),
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BearBright,
                    maxLines = 1,
                )
            }
        }

        Text(
            text = proposal.reason,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            color = VelaColors.TextSecondary,
        )

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
                modifier = Modifier
                    .weight(1.25f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(VelaColors.BullGreen)
                    .clickable(onClick = onApprove)
                    .padding(vertical = 10.dp),
            ) {
                Icon(Icons.Rounded.Check, contentDescription = null, tint = Color(0xFF041416), modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text(
                    text = "${strings.botApproveOrder} ($${formatPrice(proposal.notionalUsd, 0)})",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF041416),
                    maxLines = 1,
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
                modifier = Modifier
                    .weight(0.75f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(12.dp))
                    .clickable(onClick = onReject)
                    .padding(vertical = 10.dp),
            ) {
                Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(4.dp))
                Text(
                    text = strings.botSkipProposal,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
internal fun AgentRunDetailBlock(run: AgentRunItem) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            text = "${run.symbol}  ·  ${run.orderSummary ?: run.finalAction.uppercase()}",
            fontSize = 12.sp,
            fontFamily = FontFamily.Monospace,
            color = VelaColors.AccentCyan,
        )
        run.stages.forEach { st ->
            val stColor = when (st.status) {
                "ok" -> VelaColors.BullBright
                "pending" -> Color(0xFFF59E0B)
                "blocked" -> VelaColors.BearBright
                else -> VelaColors.TextMuted
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .padding(top = 5.dp)
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(stColor),
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(st.title, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Text(st.summary, fontSize = 11.5.sp, lineHeight = 16.sp, color = VelaColors.TextSecondary)
                }
            }
        }
    }
}

@Composable
internal fun LivePulseCard(insight: LiveInsightItem) {
    val isLong = insight.bias.equals("long", ignoreCase = true)
    val biasColor = if (isLong) VelaColors.BullBright else VelaColors.BearBright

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
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "${insight.symbol} @ ${formatPrice(insight.price)}",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(biasColor.copy(alpha = 0.16f))
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "${insight.bias.uppercase()} ${insight.confidence}%",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = biasColor,
                    )
                }
            }
            Text(
                text = insight.at,
                fontSize = 10.5.sp,
                color = VelaColors.TextMuted,
            )
        }
        Text(
            text = insight.summary,
            fontSize = 12.5.sp,
            lineHeight = 18.sp,
            color = VelaColors.TextPrimary,
        )
        Text(
            text = "${insight.modelUsed} · ${insight.tokensUsed} tok",
            fontSize = 10.sp,
            fontFamily = FontFamily.Monospace,
            color = VelaColors.AccentCyan.copy(alpha = 0.75f),
        )
    }
}
