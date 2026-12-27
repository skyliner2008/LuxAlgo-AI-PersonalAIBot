package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.quant.AutoBotAnalyticsAccordion
import com.personalaibot.trading.ui.screens.*

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 2: Dedicated Auto-Bot Control Center (Co-Pilot / Full-Auto / Paused,
//            Continuous Auto-Loop, 4-Agent Pipeline Cards & Live Pulse Feed!)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
internal fun QuantAutoBotView(
    state: TradingUiState,
    strings: Strings,
    onSelectAutonomy: (String) -> Unit,
    onToggleAutoBotLoop: (Boolean) -> Unit,
    onRun4Agents: () -> Unit,
    onTriggerLivePulse: () -> Unit,
    onApproveProposal: () -> Unit,
    onRejectProposal: () -> Unit,
    onScanWatchlist: () -> Unit,
    onOpenOpportunity: (SignalOpportunityItem) -> Unit,
    onProposeOpportunity: (SignalOpportunityItem) -> Unit,
    onSaveRiskGuardrails: (RiskGuardrailsConfig) -> Unit,
    onToggleKillSwitch: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showRiskSheet by remember { mutableStateOf(false) }
    val modeDesc = when (state.autonomyMode) {
        "full-auto" -> strings.botDescFullAuto
        "paused" -> strings.botDescPaused
        else -> strings.botDescCoPilot
    }

    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 0. Daily Equity Target & Kill-Switch Reset Audit Banner
        item(key = "autobot-status-banner") {
            AutoBotStatusBanner(
                state = state,
                onOpenRiskSettings = { showRiskSheet = true },
                onToggleKillSwitch = onToggleKillSwitch,
            )
        }

        // 0a. Consecutive-Loss Cooldown Circuit Breaker Banner (shown only on WARN / COOLDOWN)
        item(key = "autobot-cooldown-banner") {
            val cooldown = remember(state.journal.recentClosedTrades) {
                AutoBotCooldownHelper.evaluate(state.journal.recentClosedTrades)
            }
            if (cooldown.severity != CooldownSeverity.CLEAR) {
                AutoBotCooldownBanner(
                    summary = cooldown,
                    lang = state.lang,
                    botRunning = state.autoBotRunning,
                    onPauseBot = { onToggleAutoBotLoop(false) },
                    onAuditRisk = { showRiskSheet = true },
                )
            }
        }

        // 1. Autonomy Mode Selector + Continuous Auto-Loop Switch
        item {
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
                    Text(
                        text = strings.botModeTitle,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        text = if (state.killSwitchOn) "KILL SWITCH ON" else "Risk Gate $${formatPrice(state.riskHud.dailyHeadroom, 0)}",
                        fontSize = 10.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = if (state.killSwitchOn) VelaColors.BearBright else VelaColors.BullBright,
                    )
                }

                val modes = listOf(
                    Triple("co-pilot", "Co-Pilot", strings.botCoPilotSub),
                    Triple("full-auto", "Full-Auto", strings.botFullAutoSub),
                    Triple("paused", strings.botPausedLabel, strings.botPausedSub),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    modes.forEach { (id, label, sub) ->
                        val selected = state.autonomyMode == id
                        val accent = when (id) {
                            "full-auto" -> VelaColors.BullBright
                            "paused" -> VelaColors.BearBright
                            else -> VelaColors.AccentCyan
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (selected) accent.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(
                                    1.dp,
                                    if (selected) accent else VelaColors.BorderSubtle,
                                    RoundedCornerShape(12.dp),
                                )
                                .clickable { onSelectAutonomy(id) }
                                .padding(horizontal = 6.dp, vertical = 9.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Text(
                                text = label,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (selected) accent else VelaColors.TextPrimary,
                                maxLines = 1,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = sub,
                                fontSize = 9.5.sp,
                                color = if (selected) accent.copy(alpha = 0.85f) else VelaColors.TextMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                Text(
                    text = modeDesc,
                    fontSize = 11.5.sp,
                    lineHeight = 16.sp,
                    color = VelaColors.TextSecondary,
                )

                HorizontalDivider(color = VelaColors.BorderSubtle)

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = strings.botAutoScanTitle,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                        )
                        Text(
                            text = if (state.autoBotRunning) strings.botAutoScanOn else strings.botAutoScanOff,
                            fontSize = 10.5.sp,
                            color = if (state.autoBotRunning) VelaColors.BullBright else VelaColors.TextMuted,
                        )
                    }
                    Switch(
                        checked = state.autoBotRunning,
                        onCheckedChange = onToggleAutoBotLoop,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color(0xFF041416),
                            checkedTrackColor = VelaColors.BullBright,
                            uncheckedThumbColor = VelaColors.TextSecondary,
                            uncheckedTrackColor = VelaColors.SurfaceElevated,
                        ),
                    )
                }
            }
        }

        // 2. Instant Trigger Buttons
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
                        .clickable(enabled = !state.cycleRunning, onClick = onRun4Agents)
                        .padding(vertical = 12.dp, horizontal = 10.dp),
                ) {
                    Icon(Icons.Rounded.PlayArrow, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(
                        text = if (state.cycleRunning) strings.botRunning4Agents else strings.quantRun4Agents,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                        maxLines = 1,
                    )
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(VelaColors.BullGreen.copy(alpha = 0.16f))
                        .border(1.dp, VelaColors.BullBright.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                        .clickable(enabled = !state.pulseRunning, onClick = onTriggerLivePulse)
                        .padding(vertical = 12.dp, horizontal = 10.dp),
                ) {
                    Icon(Icons.Rounded.Bolt, contentDescription = null, tint = VelaColors.BullBright, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(
                        text = if (state.pulseRunning) strings.botScanningPulse else strings.quantLivePulseNow,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.BullBright,
                        maxLines = 1,
                    )
                }
            }
        }

        // 3. Interactive Co-Pilot Trade Proposal Card (Approve / Reject!)
        state.pendingProposal?.let { proposal ->
            item(key = proposal.id) {
                CoPilotProposalCard(
                    proposal = proposal,
                    strings = strings,
                    onApprove = onApproveProposal,
                    onReject = onRejectProposal,
                )
            }
        }

        // 3a. Risk Guardrails & Persistent Kill-Switch Card
        item(key = "risk-guardrails-card") {
            RiskGuardrailsCard(
                state = state,
                strings = strings,
                onConfigure = { showRiskSheet = true },
                onToggleKillSwitch = onToggleKillSwitch,
            )
            if (showRiskSheet) {
                RiskGuardrailsDialog(
                    current = state.riskGuardrails.copy(killSwitchArmed = state.killSwitchOn),
                    strings = strings,
                    lang = state.lang,
                    equityUsd = state.equity,
                    onSave = { cfg ->
                        showRiskSheet = false
                        onSaveRiskGuardrails(cfg)
                    },
                    onDismiss = { showRiskSheet = false },
                )
            }
        }

        // 3b. Multi-Symbol Watchlist Opportunity Scanner
        item(key = "watchlist-scanner-card") {
            WatchlistScannerCard(
                state = state,
                strings = strings,
                onScan = onScanWatchlist,
                onOpenChart = onOpenOpportunity,
                onPropose = onProposeOpportunity,
            )
        }

        // 4. Inline 4-Agent Pipeline Result Card
        item {
            val latestRun = state.agentRuns.firstOrNull()
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = strings.botLatest4AgentTitle,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    if (latestRun != null) {
                        val badgeColor = when (latestRun.finalAction) {
                            "executed" -> VelaColors.BullBright
                            "proposed" -> Color(0xFFF59E0B)
                            "blocked" -> VelaColors.BearBright
                            else -> VelaColors.TextSecondary
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(badgeColor.copy(alpha = 0.16f))
                                .padding(horizontal = 8.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = latestRun.finalAction.uppercase(),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = badgeColor,
                            )
                        }
                    }
                }

                if (latestRun == null) {
                    Text(
                        text = strings.botNoRunsYet,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    AgentRunDetailBlock(run = latestRun)
                }
            }
        }

        // 5. Dedicated Live Pulse Results Feed
        item {
            Text(
                text = "${strings.botLivePulseTitle} (${state.liveInsights.size})",
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextSecondary,
                modifier = Modifier.padding(start = 4.dp, top = 2.dp),
            )
        }

        if (state.liveInsights.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
                        .padding(14.dp),
                ) {
                    Text(
                        text = strings.botNoPulseYet,
                        fontSize = 12.sp,
                        color = VelaColors.TextMuted,
                    )
                }
            }
        } else {
            items(state.liveInsights.take(6), key = { it.id }) { insight ->
                LivePulseCard(insight = insight)
            }
        }

        // 6. Progressive Disclosure Accordion for 20 Secondary Auto-Bot Analytics Cards
        item(key = "autobot-advanced-analytics") {
            AutoBotAnalyticsAccordion(
                equity = state.equity,
                maxDrawdownUsd = state.journal.maxDrawdownUsd,
                maxDrawdownPct = state.journal.maxDrawdownPct,
                positions = state.positions,
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }
    }
}

@Composable
private fun WatchlistScannerCard(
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
private fun CoPilotProposalCard(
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
private fun AgentRunDetailBlock(run: AgentRunItem) {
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
private fun LivePulseCard(insight: LiveInsightItem) {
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


@Composable
private fun RiskGuardrailsCard(
    state: TradingUiState,
    strings: Strings,
    onConfigure: () -> Unit,
    onToggleKillSwitch: () -> Unit,
) {
    val g = state.riskGuardrails
    val armed = state.killSwitchOn
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, if (armed) VelaColors.BearBright.copy(alpha = 0.55f) else VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(
                    imageVector = Icons.Rounded.Shield,
                    contentDescription = null,
                    tint = if (armed) VelaColors.BearBright else VelaColors.AccentCyan,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    text = strings.botRiskTitle,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(10.dp))
                    .clickable(onClick = onConfigure)
                    .padding(horizontal = 10.dp, vertical = 5.dp),
            ) {
                Text(
                    text = strings.botRiskConfigure,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskDailyLoss, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("$${formatPrice(g.maxDailyLossUsd, 0)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskMaxPos, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("$${formatPrice(g.maxPositionNotionalUsd, 0)}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            ) {
                Text(strings.botRiskPerTrade, fontSize = 9.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${formatPrice(g.riskPerTradePct, 2)}%", fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(if (armed) Color(0x26FF5252) else VelaColors.SurfaceElevated)
                .padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = strings.botRiskKillSwitch,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (armed) VelaColors.BearBright else VelaColors.TextPrimary,
            )
            Switch(
                checked = armed,
                onCheckedChange = { onToggleKillSwitch() },
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Color.White,
                    checkedTrackColor = VelaColors.BearBright,
                ),
            )
        }
    }
}

@Composable
private fun AutoBotStatusBanner(
    state: TradingUiState,
    onOpenRiskSettings: () -> Unit,
    onToggleKillSwitch: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val status = remember(
        state.equity,
        state.riskHud.dailyHeadroom,
        state.riskHud.dailyLossPctUsed,
        state.riskHud.maxLossPctUsed,
        state.riskHud.breached,
        state.killSwitchOn,
        state.riskGuardrails,
        state.positions,
        state.journal.netPnl,
        state.unrealizedPnl,
    ) { AutoBotStatusHelper.evaluate(state) }

    val accent = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH, AutoBotBannerState.BREACHED -> VelaColors.BearBright
        AutoBotBannerState.CAUTION -> VelaColors.WarnAmber
        AutoBotBannerState.READY -> VelaColors.BullBright
    }
    val badgeLabel = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH -> t5("ล็อกฉุกเฉิน", "KILL SWITCH", "急停锁定", "KHÓA KHẨN", "KILL SWITCH")
        AutoBotBannerState.BREACHED -> t5("เกินลิมิต", "BREACHED", "已超限", "VƯỢT HẠN", "TERLANGGAR")
        AutoBotBannerState.CAUTION -> t5("เฝ้าระวัง", "CAUTION", "注意风控", "THẬN TRỌNG", "WASPADA")
        AutoBotBannerState.READY -> t5("พร้อมเทรด", "READY", "就绪", "SẴN SÀNG", "SIAP")
    }
    val subtitle = when (status.bannerState) {
        AutoBotBannerState.KILL_SWITCH -> t5(
            "ตรวจพอร์ตและด่านความเสี่ยงก่อนปลดล็อก Kill Switch",
            "Audit positions & limits before disarming Kill Switch.",
            "解除急停前请先核查持仓与风控限制。",
            "Kiểm tra vị thế & hạn mức trước khi mở khóa.",
            "Audit posisi & batas risiko sebelum menonaktifkan Kill Switch.",
        )
        AutoBotBannerState.BREACHED -> t5(
            "ชนเพดานขาดทุน — อนุญาตเฉพาะการปิดลดความเสี่ยง",
            "Loss limit breached — reduce-only closes allowed.",
            "触及亏损上限 — 仅允许减仓平仓。",
            "Chạm giới hạn lỗ — chỉ cho phép đóng giảm rủi ro.",
            "Batas rugi terlampaui — hanya penutupan kurangi risiko.",
        )
        AutoBotBannerState.CAUTION -> t5(
            "ใกล้แตะเพดานความเสี่ยง ควรลดขนาดไม้ถัดไป",
            "Approaching risk cap — consider sizing down next entry.",
            "接近风控上限 — 建议下笔减仓。",
            "Gần chạm hạn mức rủi ro — nên giảm khối lượng.",
            "Mendekati batas risiko — pertimbangkan perkecil ukuran posisi.",
        )
        AutoBotBannerState.READY -> t5(
            "ด่านนิรภัยปกติ พร้อมสแกนและคำนวณขนาดตามความเสี่ยง",
            "Guardrails clear — sizing active within daily headroom.",
            "风控正常 — 可在日内额度内按风险定仓。",
            "Rào chắn an toàn — định cỡ trong hạn mức ngày.",
            "Guardrails aman — sizing aktif sesuai headroom harian.",
        )
    }

    val targetFrac = (status.dailyTargetProgressPct / 100.0).toFloat().coerceIn(0f, 1f)
    val headroomFrac = (status.dailyHeadroomRemainingPct / 100.0).toFloat().coerceIn(0f, 1f)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(accent.copy(alpha = 0.08f))
            .border(1.dp, accent.copy(alpha = 0.42f), RoundedCornerShape(16.dp))
            .padding(13.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.Shield, contentDescription = null, tint = accent, modifier = Modifier.size(16.dp))
                Text(
                    text = t5("สถานะพอร์ตรายวัน & ด่านนิรภัย", "Daily Equity & Reset Audit", "日内权益与急停核查", "Vốn ngày & Kiểm tra khóa", "Ekuitas Harian & Audit"),
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(accent.copy(alpha = 0.2f))
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            ) {
                Text(badgeLabel, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = accent)
            }
        }

        Text(subtitle, fontSize = 10.5.sp, color = VelaColors.TextSecondary, lineHeight = 14.sp)

        // Daily Target (2R) & Remaining Headroom Bars
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    text = t5("เป้ารายวัน (2R)", "Daily Target (2R)", "日内目标 (2R)", "Mục tiêu ngày (2R)", "Target Harian (2R)"),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
                val sign = if (status.sessionNetPnlUsd >= 0.0) "+" else ""
                Text(
                    text = "$sign$${formatPrice(status.sessionNetPnlUsd, 0)} / $${formatPrice(status.dailyTargetUsd, 0)} (${formatPrice(status.dailyTargetProgressPct, 0)}%)",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (status.sessionNetPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                )
            }
            Box(
                modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.SurfaceElevated),
            ) {
                if (targetFrac > 0f) {
                    Box(
                        modifier = Modifier.fillMaxWidth(targetFrac).height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.BullBright),
                    )
                }
            }

            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    text = t5("โควตาขาดทุนคงเหลือ", "Daily Headroom Left", "剩余日内额度", "Hạn mức lỗ còn lại", "Sisa Headroom Harian"),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
                Text(
                    text = "$${formatPrice(status.dailyHeadroomUsd, 0)} (${formatPrice(status.dailyHeadroomRemainingPct, 0)}%)",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = accent,
                )
            }
            Box(
                modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(4.dp)).background(VelaColors.SurfaceElevated),
            ) {
                if (headroomFrac > 0f) {
                    Box(
                        modifier = Modifier.fillMaxWidth(headroomFrac).height(5.dp).clip(RoundedCornerShape(4.dp)).background(accent),
                    )
                }
            }
        }

        // Open Risk + Action Chip Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "${t5("ความเสี่ยงเปิด", "Open Risk", "持仓风险", "Rủi ro mở", "Risiko Terbuka")}: $${formatPrice(status.openPositionRiskUsd, 0)} · Cap ${formatPrice(status.exposureUtilizationPct, 0)}%",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 8.dp),
            )
            if (status.bannerState == AutoBotBannerState.KILL_SWITCH) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.BullGreen)
                        .clickable { onToggleKillSwitch() }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = t5("ปลดล็อก", "Disarm", "解除急停", "Mở khóa", "Nonaktifkan"),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                    )
                }
            } else if (status.requiresResetAudit || status.bannerState == AutoBotBannerState.CAUTION) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.7.dp, accent.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                        .clickable { onOpenRiskSettings() }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = t5("ตรวจตั้งค่า", "Audit Risk", "核查风控", "Kiểm tra", "Audit Risiko"),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = accent,
                    )
                }
            }
        }
    }
}

@Composable
private fun AutoBotCooldownBanner(
    summary: CooldownBreakerSummary,
    lang: AppLang,
    botRunning: Boolean,
    onPauseBot: () -> Unit,
    onAuditRisk: () -> Unit,
) {
    val accent = if (summary.severity == CooldownSeverity.COOLDOWN) VelaColors.BearBright else VelaColors.WarnAmber
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(accent.copy(alpha = 0.11f))
            .border(1.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = AutoBotCooldownHelper.title(summary, lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = AutoBotCooldownHelper.subtitle(summary, lang),
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(accent.copy(alpha = 0.2f))
                .border(0.8.dp, accent.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                .clickable { if (botRunning) onPauseBot() else onAuditRisk() }
                .padding(horizontal = 9.dp, vertical = 5.dp),
        ) {
            Text(
                text = if (botRunning) {
                    AutoBotCooldownHelper.pauseButtonLabel(lang)
                } else {
                    AutoBotCooldownHelper.auditRiskLabel(lang)
                },
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                color = accent,
                maxLines = 1,
            )
        }
    }
}
