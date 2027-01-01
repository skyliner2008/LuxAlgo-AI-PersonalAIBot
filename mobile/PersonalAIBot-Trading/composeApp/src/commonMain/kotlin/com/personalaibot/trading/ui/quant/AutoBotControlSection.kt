package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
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
            AutoBotModeCard(
                state = state,
                strings = strings,
                modeDesc = modeDesc,
                onSelectAutonomy = onSelectAutonomy,
                onToggleAutoBotLoop = onToggleAutoBotLoop,
            )
        }

        // 2. Instant Trigger Buttons
        item {
            AutoBotTriggerButtonsRow(
                cycleRunning = state.cycleRunning,
                pulseRunning = state.pulseRunning,
                strings = strings,
                onRun4Agents = onRun4Agents,
                onTriggerLivePulse = onTriggerLivePulse,
            )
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

// WatchlistScannerCard, CoPilotProposalCard, AgentRunDetailBlock & LivePulseCard
// extracted to `ui/quant/AutoBotScannerSection.kt`.

// RiskGuardrailsCard, AutoBotStatusBanner & AutoBotCooldownBanner extracted to `ui/quant/AutoBotStatusAndRiskCards.kt`.
