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
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.LiveInsightItem
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.OpportunityBiasFilter
import com.personalaibot.trading.ui.screens.OpportunityFilterHelper
import com.personalaibot.trading.ui.screens.OpportunityGrade
import com.personalaibot.trading.ui.screens.OpportunityGradeHelper
import com.personalaibot.trading.ui.screens.OpportunitySortMode

/**
 * Scanner feed, Co-Pilot proposal card, 4-Agent stage trace, and live pulse cards
 * extracted from `AutoBotControlSection.kt`.
 */
@Composable
internal fun WatchlistScannerCard(
    state: TradingUiState,
    strings: Strings,
    onScan: () -> Unit,
    onOpenChart: (SignalOpportunityItem) -> Unit,
    onPropose: (SignalOpportunityItem) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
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
                Text(
                    text = strings.botScannerTitle,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = state.activeTimeframe,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                    modifier = Modifier
                        .clip(RoundedCornerShape(5.dp))
                        .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                        .padding(horizontal = 5.dp, vertical = 1.5.dp),
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = if (state.scannerRunning) 0.08f else 0.16f))
                    .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                    .clickable(enabled = !state.scannerRunning, onClick = onScan)
                    .padding(horizontal = 10.dp, vertical = 6.dp),
            ) {
                Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(13.dp))
                Text(
                    text = if (state.scannerRunning) strings.botScannerScanning else strings.botScannerBtn,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
            }
        }

        if (state.opportunityFeed.isEmpty()) {
            Text(
                text = strings.botScannerEmpty,
                fontSize = 11.5.sp,
                color = VelaColors.TextMuted,
                lineHeight = 16.sp,
            )
        } else {
            fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
                AppLang.TH -> th
                AppLang.EN -> en
                AppLang.ZH -> zh
                AppLang.VI -> vi
                AppLang.ID -> id
            }
            var biasFilter by remember { mutableStateOf(OpportunityBiasFilter.ALL) }
            var sortMode by remember { mutableStateOf(OpportunitySortMode.SCORE) }
            var highConfOnly by remember { mutableStateOf(false) }

            val counts = remember(state.opportunityFeed) {
                OpportunityFilterHelper.countByBias(state.opportunityFeed)
            }
            val filteredOps = remember(state.opportunityFeed, biasFilter, sortMode, highConfOnly) {
                OpportunityFilterHelper.filterAndSort(state.opportunityFeed, biasFilter, sortMode, highConfOnly)
            }

            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    listOf(
                        Triple(OpportunityBiasFilter.ALL, "${t5("ทั้งหมด", "All", "全部", "Tất cả", "Semua")} ${counts.all}", VelaColors.AccentCyan),
                        Triple(OpportunityBiasFilter.LONG, "L ${counts.longCount}", VelaColors.BullBright),
                        Triple(OpportunityBiasFilter.SHORT, "S ${counts.shortCount}", VelaColors.BearBright),
                    ).forEach { (f, lbl, accent) ->
                        val active = biasFilter == f
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(7.dp))
                                .background(if (active) accent.copy(alpha = 0.18f) else VelaColors.SurfaceElevated)
                                .border(0.7.dp, if (active) accent else VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                                .clickable { biasFilter = f }
                                .padding(horizontal = 7.dp, vertical = 3.dp),
                        ) {
                            Text(lbl, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = if (active) accent else VelaColors.TextSecondary, maxLines = 1)
                        }
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(7.dp))
                            .background(if (highConfOnly) VelaColors.WarnAmber.copy(alpha = 0.18f) else VelaColors.SurfaceElevated)
                            .border(0.7.dp, if (highConfOnly) VelaColors.WarnAmber else VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                            .clickable { highConfOnly = !highConfOnly }
                            .padding(horizontal = 6.dp, vertical = 3.dp),
                    ) {
                        Text("70%+", fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = if (highConfOnly) VelaColors.WarnAmber else VelaColors.TextMuted)
                    }
                    Spacer(Modifier.weight(1f))
                    listOf(
                        OpportunitySortMode.SCORE to t5("คะแนน", "Score", "评分", "Điểm", "Skor"),
                        OpportunitySortMode.CONFIDENCE to t5("มั่นใจ", "Conf", "置信", "Tin cậy", "Yakin"),
                        OpportunitySortMode.RR to "R:R",
                    ).forEach { (m, lbl) ->
                        val active = sortMode == m
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(7.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(0.6.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                                .clickable { sortMode = m }
                                .padding(horizontal = 6.dp, vertical = 3.dp),
                        ) {
                            Text(lbl, fontSize = 9.sp, fontWeight = FontWeight.Bold, color = if (active) VelaColors.AccentCyan else VelaColors.TextMuted, maxLines = 1)
                        }
                    }
                }
                if (filteredOps.isEmpty()) {
                    Text(
                        text = t5(
                            "ไม่พบสัญญาณตามตัวกรองนี้ — แตะเพื่อล้าง",
                            "No setups match this filter — tap to reset",
                            "无匹配机会 — 点击重置",
                            "Không có kèo phù hợp — chạm để đặt lại",
                            "Tidak ada setup cocok — ketuk untuk reset",
                        ),
                        fontSize = 11.sp,
                        color = VelaColors.TextMuted,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                biasFilter = OpportunityBiasFilter.ALL
                                highConfOnly = false
                            }
                            .padding(vertical = 6.dp),
                    )
                } else {
                    filteredOps.take(10).forEach { op ->
                        val isLong = op.bias == "long"
                        val isShort = op.bias == "short"
                        val biasColor = when {
                            isLong -> VelaColors.BullBright
                            isShort -> VelaColors.BearBright
                            else -> VelaColors.TextMuted
                        }
                        val biasLabel = when {
                            isLong -> "LONG"
                            isShort -> "SHORT"
                            else -> "FLAT"
                        }
                        val scorePrefix = if (op.score >= 0) "+" else ""
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(11.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, biasColor.copy(alpha = if (isLong || isShort) 0.35f else 0.18f), RoundedCornerShape(11.dp))
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                val gradeRes = remember(op) {
                                    OpportunityGradeHelper.grade(
                                        op = op,
                                        sessionOpen = OpportunityGradeHelper.isSessionOpenForOpportunity(op, currentTimeMillis()),
                                    )
                                }
                                val gradeColor = when (gradeRes.grade) {
                                    OpportunityGrade.A_PLUS -> VelaColors.BullBright
                                    OpportunityGrade.A -> VelaColors.AccentCyan
                                    OpportunityGrade.B -> VelaColors.WarnAmber
                                    OpportunityGrade.C -> VelaColors.TextMuted
                                }
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    Text(
                                        text = gradeRes.grade.badge,
                                        fontSize = 8.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        color = gradeColor,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(gradeColor.copy(alpha = 0.16f))
                                            .border(0.6.dp, gradeColor.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                                            .padding(horizontal = 4.dp, vertical = 0.5.dp),
                                    )
                                    Text(
                                        text = biasLabel,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = biasColor,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(biasColor.copy(alpha = 0.16f))
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    )
                                    Text(
                                        text = "${if (op.pinned) "★ " else ""}${op.displaySymbol}",
                                        fontSize = 12.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = VelaColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = "$scorePrefix${op.score} · ${op.confidence}%",
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = biasColor,
                                    )
                                }
                                Text(
                                    text = "${formatPrice(op.price, op.decimals)} · RSI ${formatPrice(op.rsi, 0)} · ATR ${formatPrice(op.atrPct, 2)}% · TP +${formatPrice(op.tpPct, 1)}% / SL -${formatPrice(op.slPct, 1)}%",
                                    fontSize = 9.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.TextMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Spacer(Modifier.width(6.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                Text(
                                    text = strings.botScannerOpenChart,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = VelaColors.TextSecondary,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .background(VelaColors.SurfaceCard)
                                        .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                                        .clickable { onOpenChart(op) }
                                        .padding(horizontal = 7.dp, vertical = 5.dp),
                                )
                                if (isLong || isShort) {
                                    Text(
                                        text = strings.botScannerPropose,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = biasColor,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(7.dp))
                                            .background(biasColor.copy(alpha = 0.14f))
                                            .border(0.6.dp, biasColor.copy(alpha = 0.45f), RoundedCornerShape(7.dp))
                                            .clickable { onPropose(op) }
                                            .padding(horizontal = 7.dp, vertical = 5.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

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
