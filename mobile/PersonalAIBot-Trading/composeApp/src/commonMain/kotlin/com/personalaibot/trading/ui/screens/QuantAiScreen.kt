package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.quant.*

/**
 * Screen 3: Quant AI Command Center — Clean 2-Mode Architecture:
 *  - Sub-tab 1 (`แชท AI`): Focused AI Chat + Real-Time Gemini Live Voice, clear 1-tap prompts,
 *    TRUE recent chat resumption (never overwrites with pulse), and non-destructive `←` Back navigation!
 *  - Sub-tab 2 (`บอทอัตโนมัติ`): Dedicated Auto-Bot hub for Co-Pilot / Full-Auto / Paused,
 *    Continuous Auto-Scan loop toggle, 4-Agent Pipeline with inline 4-stage cards + Co-Pilot
 *    Approve/Reject trade proposal, and Live Pulse insights feed!
 */
@Composable
fun QuantAiScreen(
    state: TradingUiState,
    strings: Strings,
    onSendChat: (String) -> Unit,
    onClearChat: () -> Unit,
    onRun4Agents: () -> Unit,
    onTriggerLivePulse: () -> Unit,
    onSelectAutonomy: (String) -> Unit,
    onSelectQuantSubTab: (QuantSubTab) -> Unit = {},
    onOpenQuantChat: () -> Unit = {},
    onBackToQuantHub: () -> Unit = {},
    onToggleAutoBotLoop: (Boolean) -> Unit = {},
    onApproveProposal: () -> Unit = {},
    onRejectProposal: () -> Unit = {},
    onScanWatchlist: () -> Unit = {},
    onOpenOpportunity: (SignalOpportunityItem) -> Unit = {},
    onProposeOpportunity: (SignalOpportunityItem) -> Unit = {},
    onSaveRiskGuardrails: (RiskGuardrailsConfig) -> Unit = {},
    onToggleKillSwitch: () -> Unit = {},
    onTogglePinMessage: (String) -> Unit = {},
    onTranscriptCopied: () -> Unit = {},
    onToggleReadMessage: (messageId: String, content: String) -> Unit = { _, _ -> },
    onOpenPersonaSettings: () -> Unit = {},
    onToggleAutoRead: () -> Unit = {},
    onStartVoiceLive: () -> Unit = {},
    onStopVoiceLive: () -> Unit = {},
    onToggleVoiceMute: () -> Unit = {},
    onInterruptVoice: () -> Unit = {},
    onVoiceQuickPrompt: (String) -> Unit = {},
) {
    var input by remember { mutableStateOf("") }
    var showTpmSheet by remember { mutableStateOf(false) }
    var showHistorySheet by remember { mutableStateOf(false) }

    val tpm = state.liveSession.tpm
    val inActiveChat = state.quantSubTab == QuantSubTab.CHAT && state.quantChatOpen
    val chatListState = rememberLazyListState()

    LaunchedEffect(state.chatMessages.size, state.chatSending, inActiveChat) {
        if (inActiveChat) {
            val totalItems = state.chatMessages.size + if (state.chatSending) 1 else 0
            if (totalItems > 0) {
                chatListState.animateScrollToItem(totalItems - 1)
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ObsidianBg)
            .statusBarsPadding(),
    ) {
        // ── Top Bar: [← or ≡] | [BTC-USD · 15m] | [+ New Chat or ⋮ TPM] ──────
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(VelaColors.SurfaceElevated)
                    .border(
                        1.dp,
                        if (inActiveChat) VelaColors.AccentCyan.copy(alpha = 0.45f) else VelaColors.BorderSubtle,
                        CircleShape,
                    )
                    .clickable {
                        if (inActiveChat) onBackToQuantHub() else showHistorySheet = true
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (inActiveChat) Icons.AutoMirrored.Rounded.ArrowBack else Icons.Rounded.Menu,
                    contentDescription = if (inActiveChat) "Back to Quant Hub" else "History",
                    tint = if (inActiveChat) VelaColors.AccentCyan else VelaColors.TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }

            // Center Active Symbol Pill
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .clip(RoundedCornerShape(22.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp))
                    .clickable { showTpmSheet = true }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                AssetEmblem(symbol = state.activeSymbol, size = 21.dp)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = state.activeDisplaySymbol,
                    fontSize = 14.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Text(
                    text = "  ·  ${state.activeTimeframe}",
                    fontSize = 13.5.sp,
                    color = VelaColors.TextSecondary,
                )
            }

            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(VelaColors.SurfaceElevated)
                    .border(1.dp, if (tpm.throttled) VelaColors.BearRed else VelaColors.BorderSubtle, CircleShape)
                    .clickable {
                        if (inActiveChat) onClearChat() else showTpmSheet = true
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (inActiveChat) Icons.Rounded.Add else Icons.Rounded.MoreVert,
                    contentDescription = if (inActiveChat) "New Chat" else "TPM Monitor",
                    tint = VelaColors.TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }

        // ── Clean 2-Tab Segmented Switcher: [แชท AI] | [บอทอัตโนมัติ] ─────────
        QuantSubTabBar(
            activeSubTab = state.quantSubTab,
            autonomyMode = state.autonomyMode,
            autoBotRunning = state.autoBotRunning,
            hasProposal = state.pendingProposal != null,
            chatCount = state.chatMessages.size,
            strings = strings,
            onSelect = onSelectQuantSubTab,
        )

        Spacer(Modifier.height(6.dp))

        // ── Main Body ────────────────────────────────────────────────────────
        when (state.quantSubTab) {
            QuantSubTab.CHAT -> {
                if (!state.quantChatOpen) {
                    QuantChatHubView(
                        state = state,
                        strings = strings,
                        input = input,
                        onInputChange = { input = it },
                        onSend = { prompt ->
                            onSendChat(prompt)
                            input = ""
                        },
                        onStartVoiceLive = onStartVoiceLive,
                        onOpenPersonaSettings = onOpenPersonaSettings,
                        onToggleAutoRead = onToggleAutoRead,
                        onOpenRecentChat = onOpenQuantChat,
                        onClearChat = onClearChat,
                        onOpenTpmSheet = { showTpmSheet = true },
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    QuantActiveChatView(
                        state = state,
                        strings = strings,
                        input = input,
                        onInputChange = { input = it },
                        listState = chatListState,
                        onSend = { prompt ->
                            onSendChat(prompt)
                            input = ""
                        },
                        onToggleReadMessage = onToggleReadMessage,
                        onOpenPersonaSettings = onOpenPersonaSettings,
                        onToggleAutoRead = onToggleAutoRead,
                        onTogglePinMessage = onTogglePinMessage,
                        onTranscriptCopied = onTranscriptCopied,
                        onStartVoiceLive = onStartVoiceLive,
                        onOpenTpmSheet = { showTpmSheet = true },
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            QuantSubTab.AUTOBOT -> {
                QuantAutoBotView(
                    state = state,
                    strings = strings,
                    onSelectAutonomy = onSelectAutonomy,
                    onToggleAutoBotLoop = onToggleAutoBotLoop,
                    onRun4Agents = onRun4Agents,
                    onTriggerLivePulse = onTriggerLivePulse,
                    onApproveProposal = onApproveProposal,
                    onRejectProposal = onRejectProposal,
                    onScanWatchlist = onScanWatchlist,
                    onOpenOpportunity = onOpenOpportunity,
                    onProposeOpportunity = onProposeOpportunity,
                    onSaveRiskGuardrails = onSaveRiskGuardrails,
                    onToggleKillSwitch = onToggleKillSwitch,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }

    if (state.voiceLive.active) {
        LiveVoiceOverlayDialog(
            state = state,
            strings = strings,
            onToggleMute = onToggleVoiceMute,
            onInterrupt = onInterruptVoice,
            onQuickPrompt = onVoiceQuickPrompt,
            onRetry = onStartVoiceLive,
            onEndCall = onStopVoiceLive,
        )
    }

    if (showTpmSheet) {
        GeminiLiveTpmDialog(state = state, strings = strings, onDismiss = { showTpmSheet = false })
    }

    if (showHistorySheet) {
        AgentHistoryDialog(
            state = state,
            strings = strings,
            onOpenChat = {
                showHistorySheet = false
                onOpenQuantChat()
            },
            onOpenAutoBot = {
                showHistorySheet = false
                onSelectQuantSubTab(QuantSubTab.AUTOBOT)
            },
            onClear = onClearChat,
            onDismiss = { showHistorySheet = false },
        )
    }
}

@Composable
private fun QuantSubTabBar(
    activeSubTab: QuantSubTab,
    autonomyMode: String,
    autoBotRunning: Boolean,
    hasProposal: Boolean,
    chatCount: Int,
    strings: Strings,
    onSelect: (QuantSubTab) -> Unit,
) {
    val botDotColor = when {
        autonomyMode == "paused" -> VelaColors.BearBright
        autonomyMode == "full-auto" -> VelaColors.BullBright
        else -> VelaColors.AccentCyan
    }
    val botShortMode = when (autonomyMode) {
        "full-auto" -> "Full-Auto"
        "paused" -> strings.botPausedLabel
        else -> "Co-Pilot"
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        val chatSelected = activeSubTab == QuantSubTab.CHAT
        Row(
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .background(if (chatSelected) VelaColors.SurfaceElevated else Color.Transparent)
                .border(
                    1.dp,
                    if (chatSelected) VelaColors.AccentCyan.copy(alpha = 0.45f) else Color.Transparent,
                    RoundedCornerShape(12.dp),
                )
                .clickable { onSelect(QuantSubTab.CHAT) }
                .padding(vertical = 9.dp, horizontal = 10.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.AutoMirrored.Rounded.Chat,
                contentDescription = null,
                tint = if (chatSelected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                modifier = Modifier.size(15.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = strings.quantTabChat,
                fontSize = 13.sp,
                fontWeight = if (chatSelected) FontWeight.Bold else FontWeight.Medium,
                color = if (chatSelected) VelaColors.TextPrimary else VelaColors.TextSecondary,
                maxLines = 1,
            )
            if (chatCount > 0) {
                Spacer(Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                        .padding(horizontal = 6.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = "$chatCount",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                }
            }
        }

        val botSelected = activeSubTab == QuantSubTab.AUTOBOT
        Row(
            modifier = Modifier
                .weight(1.15f)
                .clip(RoundedCornerShape(12.dp))
                .background(if (botSelected) VelaColors.SurfaceElevated else Color.Transparent)
                .border(
                    1.dp,
                    if (botSelected) botDotColor.copy(alpha = 0.55f) else Color.Transparent,
                    RoundedCornerShape(12.dp),
                )
                .clickable { onSelect(QuantSubTab.AUTOBOT) }
                .padding(vertical = 9.dp, horizontal = 8.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Rounded.SmartToy,
                contentDescription = null,
                tint = if (botSelected) botDotColor else VelaColors.TextSecondary,
                modifier = Modifier.size(15.dp),
            )
            Spacer(Modifier.width(5.dp))
            Text(
                text = strings.quantTabAutoBot,
                fontSize = 13.sp,
                fontWeight = if (botSelected) FontWeight.Bold else FontWeight.Medium,
                color = if (botSelected) VelaColors.TextPrimary else VelaColors.TextSecondary,
                maxLines = 1,
            )
            Spacer(Modifier.width(5.dp))
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(if (autoBotRunning) VelaColors.BullBright else botDotColor),
            )
            Spacer(Modifier.width(4.dp))
            Text(
                text = if (hasProposal) "!" else botShortMode,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (hasProposal) Color(0xFFF59E0B) else botDotColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
