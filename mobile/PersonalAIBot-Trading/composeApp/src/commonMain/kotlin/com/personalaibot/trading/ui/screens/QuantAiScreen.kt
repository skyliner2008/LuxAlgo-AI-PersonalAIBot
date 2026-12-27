package com.personalaibot.trading.ui.screens

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.LiveInsightItem
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.state.QuantPaperEngine
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.components.PersonalBotEmblem
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import com.personalaibot.trading.voice.VoiceLiveStatus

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

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 1A: Clean Chat Hub (Hero + Clean Composer + 3 Clear Prompts + Real Recent Chat)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
private fun QuantChatHubView(
    state: TradingUiState,
    strings: Strings,
    input: String,
    onInputChange: (String) -> Unit,
    onSend: (String) -> Unit,
    onStartVoiceLive: () -> Unit,
    onOpenPersonaSettings: () -> Unit,
    onToggleAutoRead: () -> Unit,
    onOpenRecentChat: () -> Unit,
    onClearChat: () -> Unit,
    onOpenTpmSheet: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val sym = state.activeDisplaySymbol
    val tf = state.activeTimeframe
    val aiName = state.aiPersona.agentName.ifBlank { "PersonalAIBot" }
    val aiLang = state.aiPersona.resolvedLanguage(state.lang)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Spacer(Modifier.height(14.dp))
        PersonalBotEmblem(modifier = Modifier.size(42.dp))
        Spacer(Modifier.height(14.dp))
        Text(
            text = strings.quantReadyLine1,
            fontSize = 27.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.TextPrimary,
            textAlign = TextAlign.Center,
        )
        Text(
            text = aiName,
            fontSize = 23.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.TextPrimary,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(6.dp))
        QuantBudgetMeterStrip(
            state = state,
            onClick = onOpenTpmSheet,
            modifier = Modifier.padding(horizontal = 4.dp),
        )
        Spacer(Modifier.height(10.dp))
        PersonaVoiceQuickBar(
            state = state,
            onOpenPersonaSettings = onOpenPersonaSettings,
            onToggleAutoRead = onToggleAutoRead,
        )

        Spacer(Modifier.height(22.dp))

        // Clean Distraction-Free Composer (Text + Prominent Live Voice Mic + Send)
        CleanChatComposerCard(
            input = input,
            onInputChange = onInputChange,
            strings = strings,
            sending = state.chatSending,
            voiceActive = state.voiceLive.active,
            showVoiceLabel = true,
            onMicClick = onStartVoiceLive,
            onSend = { if (input.isNotBlank()) onSend(input) },
        )

        Spacer(Modifier.height(16.dp))

        Text(
            text = "${strings.quantQuickPromptsTitle} $sym ($tf)",
            fontSize = 11.5.sp,
            color = VelaColors.TextMuted,
            modifier = Modifier.fillMaxWidth().padding(start = 4.dp, bottom = 8.dp),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            QuickPromptPill(
                label = strings.quantQuick360,
                accent = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
                onClick = {
                    onSend(
                        when (aiLang) {
                            AppLang.TH -> "วิเคราะห์เชิงปริมาณ 360° ของ $sym ($tf) ทั้งแนวโน้ม, RSI, EMA, แนวรับแนวต้าน และแผนเทรด"
                            AppLang.ZH -> "请对 $sym ($tf) 进行 360° 量化分析，包括趋势、RSI、EMA、支撑阻力位与交易计划"
                            AppLang.VI -> "Phân tích định lượng 360° cho $sym ($tf) gồm xu hướng, RSI, EMA, hỗ trợ/kháng cự và kế hoạch giao dịch"
                            AppLang.ID -> "Berikan analisis kuantitatif 360° untuk $sym ($tf) mencakup tren, RSI, EMA, support/resistance, dan rencana trading"
                            AppLang.EN -> "Give a complete 360° quant analysis of $sym ($tf) covering trend, RSI, EMA, support/resistance, and trade plan"
                        },
                    )
                },
            )
            QuickPromptPill(
                label = strings.quantQuickSmc,
                accent = VelaColors.BullBright,
                modifier = Modifier.weight(1f),
                onClick = {
                    onSend(
                        when (aiLang) {
                            AppLang.TH -> "วิเคราะห์โครงสร้าง SMC, Order Block (OB), FVG และ Liquidity ของ $sym ($tf) พร้อมจุด Entry / SL / TP"
                            AppLang.ZH -> "请分析 $sym ($tf) 的 SMC 结构、订单块 (OB)、FVG 与流动性，并给出入场/止损/止盈点位"
                            AppLang.VI -> "Phân tích cấu trúc SMC, Order Block (OB), FVG và thanh khoản của $sym ($tf) kèm điểm Entry / SL / TP"
                            AppLang.ID -> "Analisis struktur SMC, Order Block (OB), FVG, dan Likuiditas untuk $sym ($tf) beserta Entry / SL / TP"
                            AppLang.EN -> "Analyze SMC structure, Order Block (OB), FVG, and Liquidity for $sym ($tf) with Entry / SL / TP"
                        },
                    )
                },
            )
            QuickPromptPill(
                label = strings.quantQuickPortfolio,
                accent = Color(0xFFF59E0B),
                modifier = Modifier.weight(0.92f),
                onClick = {
                    onSend(
                        when (aiLang) {
                            AppLang.TH -> "ประเมินสถานะพอร์ตจำลอง ออเดอร์ที่เปิดอยู่ และวงเงินเสี่ยง Prop Risk Gate วันนี้ให้หน่อย"
                            AppLang.ZH -> "请评估当前模拟账户仓位、持仓风险以及今日 Prop 风控剩余额度"
                            AppLang.VI -> "Đánh giá danh mục mô phỏng, vị thế đang mở và hạn mức rủi ro Prop Risk Gate hôm nay"
                            AppLang.ID -> "Evaluasi portofolio simulasi, posisi terbuka, dan sisa batas risiko Prop Risk Gate hari ini"
                            AppLang.EN -> "Review my current paper portfolio, open positions, and Prop Risk Gate daily headroom"
                        },
                    )
                },
            )
        }

        // Editable Custom Quick Prompt Templates (LocalPrefs, MAX_TEMPLATES = 8)
        var showTemplateDialog by remember { mutableStateOf(false) }
        var templates by remember(aiLang) {
            mutableStateOf(
                PromptTemplatesHelper.loadOrDefault(
                    LocalPrefs.getString(PromptTemplatesHelper.PREF_KEY_TEMPLATES, ""),
                    aiLang,
                ),
            )
        }
        val fitTarget = if (input.isNotBlank()) {
            input
        } else {
            templates.maxByOrNull { it.length }?.let { PromptTemplatesHelper.resolveTemplate(it, sym, tf) } ?: ""
        }
        val fitCheck = remember(fitTarget, state.liveSession.tpm) {
            QuantPromptBudgetHelper.check(fitTarget, state.liveSession.tpm)
        }
        val fitColor = when (fitCheck.tier) {
            PromptBudgetFitTier.FIT -> VelaColors.BullBright
            PromptBudgetFitTier.TIGHT -> VelaColors.WarnAmber
            PromptBudgetFitTier.OVER -> VelaColors.BearBright
        }
        Spacer(Modifier.height(6.dp))
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(fitColor.copy(alpha = 0.12f))
                    .border(0.6.dp, fitColor.copy(alpha = 0.42f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = QuantPromptBudgetHelper.badgeText(fitCheck, state.lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = fitColor,
                    maxLines = 1,
                )
            }
        }
        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            templates.forEach { tpl ->
                val resolved = PromptTemplatesHelper.resolveTemplate(tpl, sym, tf)
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                        .clickable { onSend(resolved) }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = resolved,
                        fontSize = 10.sp,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                    .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                    .clickable { showTemplateDialog = true }
                    .padding(horizontal = 8.dp, vertical = 5.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    Icon(Icons.Rounded.Add, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(12.dp))
                    Text(
                        text = "${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES}",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                }
            }
        }
        if (showTemplateDialog) {
            PromptTemplatesDialog(
                lang = aiLang,
                templates = templates,
                tpm = state.liveSession.tpm,
                onSave = { next ->
                    templates = next
                    LocalPrefs.putString(
                        PromptTemplatesHelper.PREF_KEY_TEMPLATES,
                        PromptTemplatesHelper.encodeTemplates(next),
                    )
                },
                onResetDefaults = {
                    val defaults = PromptTemplatesHelper.defaultTemplates(aiLang)
                    templates = defaults
                    LocalPrefs.putString(PromptTemplatesHelper.PREF_KEY_TEMPLATES, "")
                },
                onDismiss = { showTemplateDialog = false },
            )
        }

        // REAL Recent Chat Resume Card (ONLY shown when actual chatMessages exist!)
        if (state.chatMessages.isNotEmpty()) {
            Spacer(Modifier.height(18.dp))
            val lastUser = state.chatMessages.lastOrNull { it.role == "user" }
            val lastMsg = state.chatMessages.last()
            val previewRaw = (lastUser?.content ?: lastMsg.content)
                .replace("###", "")
                .replace("**", "")
                .replace("\n", " ")
                .trim()

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(18.dp))
                    .clickable(onClick = onOpenRecentChat)
                    .padding(horizontal = 16.dp, vertical = 14.dp),
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = strings.quantRecentChat,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.AccentCyan,
                        )
                        Text(
                            text = "· ${state.chatMessages.size} ${strings.quantMsgsCount}",
                            fontSize = 11.sp,
                            color = VelaColors.TextMuted,
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = previewRaw.ifBlank { strings.quantRecentChat },
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    text = strings.quantClearShort,
                    fontSize = 11.5.sp,
                    color = VelaColors.TextMuted,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onClearChat)
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                )
                Icon(Icons.Rounded.ChevronRight, contentDescription = "Resume Chat", tint = VelaColors.AccentCyan)
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
private fun QuantBudgetMeterStrip(
    state: TradingUiState,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val budget = remember(
        state.liveSession.tpm,
        state.memoryStats,
        state.coreIdentity,
        state.archivalFactsPreview,
        state.chatMessages,
    ) {
        QuantBudgetHelper.evaluate(
            tpm = state.liveSession.tpm,
            memoryStats = state.memoryStats,
            coreIdentity = state.coreIdentity,
            archivalFacts = state.archivalFactsPreview,
            chatMessages = state.chatMessages,
        )
    }
    val tierColor = when (budget.tier) {
        QuantBudgetTier.OK -> VelaColors.BullBright
        QuantBudgetTier.BUSY -> VelaColors.WarnAmber
        QuantBudgetTier.NEAR_CAP -> VelaColors.BearBright
    }
    val modeLabel = if (state.liveSession.hasApiKey) "Auto Free-Tier" else "Local Quant"
    val usedFrac = (budget.usedPct / 100.0).toFloat().coerceIn(0f, 1f)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, tierColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier.weight(1f).padding(end = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(tierColor),
                )
                Text(
                    text = "$modeLabel · ${QuantBudgetHelper.formatCompactCount(budget.usedTpm)}/${QuantBudgetHelper.formatCompactCount(budget.limitTpm)} TPM",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = QuantBudgetHelper.contextLabel(budget.memoryChars, state.lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                    maxLines = 1,
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(5.dp))
                        .background(tierColor.copy(alpha = 0.14f))
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = "${QuantBudgetHelper.tierLabel(budget.tier, state.lang)} · ${QuantBudgetHelper.headroomLabel(budget.headroomPct, state.lang)}",
                        fontSize = 8.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = tierColor,
                        maxLines = 1,
                    )
                }
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(3.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(VelaColors.BorderSubtle),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(usedFrac.coerceAtLeast(if (budget.usedTpm > 0) 0.02f else 0f))
                    .height(3.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(tierColor),
            )
        }
    }
}

@Composable
private fun PersonaVoiceQuickBar(
    state: TradingUiState,
    onOpenPersonaSettings: () -> Unit,
    onToggleAutoRead: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val tpm = state.liveSession.tpm
    val quotaGuarded = VoiceAutoReadHelper.isAutoReadQuotaGuarded(tpm.usedTpm, tpm.limitTpm)
    val pillLabel = VoiceAutoReadHelper.personaVoicePillLabel(
        agentName = state.aiPersona.agentName,
        voiceName = state.aiPersona.voiceName,
    )
    val autoLabel = when {
        state.autoReadReplies && quotaGuarded -> when (state.lang) {
            AppLang.TH -> "พักเสียง (TPM)"
            AppLang.EN -> "Auto (TPM Cap)"
            AppLang.ZH -> "自动暂停 (TPM)"
            AppLang.VI -> "Tạm dừng (TPM)"
            AppLang.ID -> "Jeda (TPM)"
        }
        state.autoReadReplies -> when (state.lang) {
            AppLang.TH -> "อ่านอัตโนมัติ"
            AppLang.EN -> "Auto-Read"
            AppLang.ZH -> "自动朗读"
            AppLang.VI -> "Tự đọc"
            AppLang.ID -> "Baca Oto"
        }
        else -> when (state.lang) {
            AppLang.TH -> "ปิดอ่านอัตโนมัติ"
            AppLang.EN -> "Auto-Read Off"
            AppLang.ZH -> "自动朗读关"
            AppLang.VI -> "Tắt tự đọc"
            AppLang.ID -> "Baca Off"
        }
    }
    val personaCd = when (state.lang) {
        AppLang.TH -> "ตั้งค่าตัวตนและเสียง AI"
        AppLang.EN -> "Configure AI Persona and Voice"
        AppLang.ZH -> "配置 AI 人设与声音"
        AppLang.VI -> "Cấu hình Persona & Giọng nói AI"
        AppLang.ID -> "Atur Persona & Suara AI"
    }
    val autoAccent = when {
        state.autoReadReplies && quotaGuarded -> VelaColors.WarnAmber
        state.autoReadReplies -> VelaColors.BullBright
        else -> VelaColors.TextMuted
    }
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(14.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                .clickable(onClick = onOpenPersonaSettings)
                .padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Icon(
                imageVector = Icons.Rounded.SmartToy,
                contentDescription = personaCd,
                tint = VelaColors.AccentCyan,
                modifier = Modifier.size(13.dp),
            )
            Text(
                text = pillLabel,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Icon(
                imageVector = Icons.Rounded.ChevronRight,
                contentDescription = null,
                tint = VelaColors.TextMuted,
                modifier = Modifier.size(13.dp),
            )
        }
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(14.dp))
                .background(
                    if (state.autoReadReplies) autoAccent.copy(alpha = 0.14f) else VelaColors.SurfaceCard,
                )
                .border(
                    1.dp,
                    if (state.autoReadReplies) autoAccent.copy(alpha = 0.55f) else VelaColors.BorderSubtle,
                    RoundedCornerShape(14.dp),
                )
                .clickable(onClick = onToggleAutoRead)
                .padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(
                imageVector = if (state.autoReadReplies) Icons.AutoMirrored.Rounded.VolumeUp else Icons.AutoMirrored.Rounded.VolumeOff,
                contentDescription = autoLabel,
                tint = autoAccent,
                modifier = Modifier.size(13.dp),
            )
            Text(
                text = autoLabel,
                fontSize = 10.5.sp,
                fontWeight = if (state.autoReadReplies) FontWeight.Bold else FontWeight.Medium,
                color = if (state.autoReadReplies) autoAccent else VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun QuickPromptPill(
    label: String,
    accent: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, accent.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 11.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = VelaColors.TextPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 1B: Active Chat Conversation (← Back preserves chat, + starts new)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
private fun QuantActiveChatView(
    state: TradingUiState,
    strings: Strings,
    input: String,
    onInputChange: (String) -> Unit,
    listState: androidx.compose.foundation.lazy.LazyListState,
    onSend: (String) -> Unit,
    onToggleReadMessage: (String, String) -> Unit,
    onOpenPersonaSettings: () -> Unit,
    onToggleAutoRead: () -> Unit,
    onTogglePinMessage: (String) -> Unit,
    onTranscriptCopied: () -> Unit,
    onStartVoiceLive: () -> Unit,
    onOpenTpmSheet: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    var searchQuery by remember { mutableStateOf("") }
    var pinnedOnly by remember { mutableStateOf(false) }
    val clipboard = LocalClipboardManager.current
    val filteredMessages = remember(state.chatMessages, searchQuery, state.pinnedChatMessageIds, pinnedOnly) {
        ChatTranscriptHelper.filterMessages(state.chatMessages, searchQuery, state.pinnedChatMessageIds, pinnedOnly)
    }
    val pinnedCount = remember(state.chatMessages, state.pinnedChatMessageIds) {
        state.chatMessages.count { it.id in state.pinnedChatMessageIds }
    }
    Column(modifier = modifier.fillMaxWidth()) {
        PersonaVoiceQuickBar(
            state = state,
            onOpenPersonaSettings = onOpenPersonaSettings,
            onToggleAutoRead = onToggleAutoRead,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 2.dp),
        )
        QuantBudgetMeterStrip(
            state = state,
            onClick = onOpenTpmSheet,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 3.dp),
        )
        if (state.chatMessages.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.TextMuted, modifier = Modifier.size(14.dp))
                    Box(modifier = Modifier.weight(1f)) {
                        if (searchQuery.isEmpty()) {
                            Text(strings.chatSearchHint, fontSize = 11.5.sp, color = VelaColors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        BasicTextField(
                            value = searchQuery,
                            onValueChange = { searchQuery = it },
                            singleLine = true,
                            textStyle = TextStyle(color = VelaColors.TextPrimary, fontSize = 12.sp),
                            cursorBrush = SolidColor(VelaColors.AccentCyan),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (searchQuery.isNotEmpty()) {
                        Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(14.dp).clickable { searchQuery = "" })
                    }
                }
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (pinnedOnly) Color(0x33F59E0B) else VelaColors.SurfaceCard)
                        .border(1.dp, if (pinnedOnly) VelaColors.WarnAmber else VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                        .clickable { pinnedOnly = !pinnedOnly }
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Icon(
                        imageVector = if (pinnedOnly) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = strings.chatPinnedOnly,
                        tint = if (pinnedOnly || pinnedCount > 0) VelaColors.WarnAmber else VelaColors.TextSecondary,
                        modifier = Modifier.size(14.dp),
                    )
                    if (pinnedCount > 0) {
                        Text("$pinnedCount", fontSize = 10.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = VelaColors.WarnAmber)
                    }
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                        .clickable {
                            val brief = QuantBriefExportHelper.formatMarkdownBrief(
                                messages = filteredMessages,
                                symbol = state.activeDisplaySymbol,
                                timeframe = state.activeTimeframe,
                                price = state.activePrice,
                                equity = state.equity,
                                openPositionsCount = state.positions.size,
                                riskHud = state.riskHud,
                                killSwitchOn = state.killSwitchOn,
                                agentName = state.aiPersona.agentName,
                                pinnedIds = state.pinnedChatMessageIds,
                                lang = state.lang,
                            )
                            clipboard.setText(AnnotatedString(brief))
                            onTranscriptCopied()
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.ContentCopy, contentDescription = strings.journalCopyLedger, tint = VelaColors.TextSecondary, modifier = Modifier.size(14.dp))
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                        .clickable {
                            val export = ChatTranscriptHelper.formatTranscriptExport(
                                messages = filteredMessages,
                                agentName = state.aiPersona.agentName,
                                pinnedIds = state.pinnedChatMessageIds,
                                symbol = state.activeDisplaySymbol,
                            )
                            val shared = PlatformShare.shareText("Quant Chat (${state.activeDisplaySymbol})", export)
                            if (!shared) {
                                clipboard.setText(AnnotatedString(export))
                                onTranscriptCopied()
                            }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.Share, contentDescription = strings.journalShareLedger, tint = VelaColors.AccentCyan, modifier = Modifier.size(14.dp))
                }
            }
        }
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (state.chatMessages.isEmpty() && !state.chatSending) {
                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = strings.quantChatEmptyHint,
                            fontSize = 13.sp,
                            color = VelaColors.TextMuted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else if (filteredMessages.isEmpty() && !state.chatSending) {
                item {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = strings.chatNoMatches,
                            fontSize = 12.5.sp,
                            color = VelaColors.TextMuted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
            items(filteredMessages, key = { it.id }) { msg ->
                val isUser = msg.role == "user"
                val isPinned = msg.id in state.pinnedChatMessageIds
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = if (isUser) Alignment.CenterEnd else Alignment.CenterStart,
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth(if (isUser) 0.84f else 0.96f)
                            .clip(RoundedCornerShape(16.dp))
                            .background(if (isUser) Color(0xFF142A2E) else VelaColors.SurfaceCard)
                            .border(
                                1.dp,
                                when {
                                    isPinned -> VelaColors.WarnAmber.copy(alpha = 0.7f)
                                    isUser -> VelaColors.AccentCyan.copy(alpha = 0.35f)
                                    else -> VelaColors.BorderSubtle
                                },
                                RoundedCornerShape(16.dp),
                            )
                            .padding(12.dp),
                    ) {
                        if (!isUser) {
                            val isSpeakingThis = state.speakingMessageId == msg.id
                            val isLoadingThis = isSpeakingThis && state.speakingMessageLoading
                            val speakerAccent = when {
                                isLoadingThis -> Color(0xFFF59E0B)
                                isSpeakingThis -> VelaColors.BearBright
                                else -> VelaColors.AccentCyan
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = if (!msg.modelUsed.isNullOrBlank()) {
                                        "${state.aiPersona.agentName} · ${msg.modelUsed}"
                                    } else {
                                        state.aiPersona.agentName
                                    },
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.AccentCyan,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Spacer(Modifier.width(6.dp))
                                Icon(
                                    imageVector = if (isPinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                                    contentDescription = if (isPinned) strings.chatUnpinMsg else strings.chatPinMsg,
                                    tint = if (isPinned) VelaColors.WarnAmber else VelaColors.TextMuted,
                                    modifier = Modifier.size(16.dp).clickable { onTogglePinMessage(msg.id) },
                                )
                                Spacer(Modifier.width(6.dp))
                                // Speaker / Stop Live AI Summary Read-Aloud Button
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(
                                            if (isSpeakingThis) speakerAccent.copy(alpha = 0.18f)
                                            else VelaColors.SurfaceElevated,
                                        )
                                        .border(
                                            1.dp,
                                            if (isSpeakingThis) speakerAccent else VelaColors.AccentCyan.copy(alpha = 0.4f),
                                            RoundedCornerShape(10.dp),
                                        )
                                        .clickable { onToggleReadMessage(msg.id, msg.content) }
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                ) {
                                    Icon(
                                        imageVector = if (isSpeakingThis) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp,
                                        contentDescription = if (isSpeakingThis) "Stop Reading" else "Read Summary Aloud",
                                        tint = speakerAccent,
                                        modifier = Modifier.size(14.dp),
                                    )
                                    Text(
                                        text = when {
                                            isLoadingThis -> strings.quantLoadingAudio
                                            isSpeakingThis -> strings.quantStopReading
                                            else -> strings.quantListenSummary
                                        },
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = speakerAccent,
                                        maxLines = 1,
                                    )
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                        }
                        if (isUser) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.Top,
                            ) {
                                Text(
                                    text = msg.content,
                                    fontSize = 14.sp,
                                    lineHeight = 20.sp,
                                    color = VelaColors.TextPrimary,
                                    modifier = Modifier.weight(1f),
                                )
                                Spacer(Modifier.width(6.dp))
                                Icon(
                                    imageVector = if (isPinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                                    contentDescription = if (isPinned) strings.chatUnpinMsg else strings.chatPinMsg,
                                    tint = if (isPinned) VelaColors.WarnAmber else VelaColors.TextMuted,
                                    modifier = Modifier.size(15.dp).clickable { onTogglePinMessage(msg.id) },
                                )
                            }
                        } else {
                            val formatted = remember(msg.content) { buildMarkdownAnnotatedString(msg.content) }
                            Text(
                                text = formatted,
                                fontSize = 13.5.sp,
                                lineHeight = 20.sp,
                                color = VelaColors.TextPrimary,
                            )
                        }
                    }
                }
            }
            if (state.chatSending) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color(0xFF102028))
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                            .padding(12.dp),
                    ) {
                        Text(strings.quantThinking, fontSize = 12.sp, color = VelaColors.AccentCyan)
                    }
                }
            }
        }

        // Clean Docked Composer (Zero overlapping mode dropdowns!)
        Box(modifier = Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 8.dp)) {
            CleanChatComposerCard(
                input = input,
                onInputChange = onInputChange,
                strings = strings,
                sending = state.chatSending,
                voiceActive = state.voiceLive.active,
                showVoiceLabel = false,
                onMicClick = onStartVoiceLive,
                onSend = { if (input.isNotBlank()) onSend(input) },
            )
        }
    }
}

@Composable
private fun CleanChatComposerCard(
    input: String,
    onInputChange: (String) -> Unit,
    strings: Strings,
    sending: Boolean,
    voiceActive: Boolean,
    showVoiceLabel: Boolean,
    onMicClick: () -> Unit,
    onSend: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.ComposerGlowBrush, RoundedCornerShape(22.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            if (input.isEmpty()) {
                Text(
                    text = strings.quantInputHint,
                    fontSize = 14.5.sp,
                    color = VelaColors.TextMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            BasicTextField(
                value = input,
                onValueChange = onInputChange,
                textStyle = TextStyle(color = VelaColors.TextPrimary, fontSize = 15.sp),
                cursorBrush = SolidColor(VelaColors.AccentCyan),
                maxLines = 3,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Spacer(Modifier.height(12.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            // Left: Prominent Real-Time Gemini Live Voice Pill
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (voiceActive) VelaColors.AccentCyan.copy(alpha = 0.22f) else VelaColors.SurfaceElevated)
                    .border(
                        1.dp,
                        if (voiceActive) VelaColors.AccentCyan else VelaColors.AccentCyan.copy(alpha = 0.4f),
                        RoundedCornerShape(12.dp),
                    )
                    .clickable(onClick = onMicClick)
                    .padding(horizontal = if (showVoiceLabel) 12.dp else 10.dp, vertical = 8.dp),
            ) {
                Icon(
                    imageVector = if (voiceActive) Icons.Rounded.GraphicEq else Icons.Rounded.Mic,
                    contentDescription = "Gemini Live Voice",
                    tint = VelaColors.AccentCyan,
                    modifier = Modifier.size(18.dp),
                )
                if (showVoiceLabel) {
                    Text(
                        text = strings.quantLiveVoiceBtn,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.AccentCyan,
                    )
                }
            }

            // Right: Send Button
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(if (input.isNotBlank() && !sending) VelaColors.AccentCyan else VelaColors.SurfaceElevated)
                    .clickable(enabled = input.isNotBlank() && !sending, onClick = onSend),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.ArrowUpward,
                    contentDescription = "Send",
                    tint = if (input.isNotBlank() && !sending) Color(0xFF041416) else VelaColors.TextSecondary,
                    modifier = Modifier.size(19.dp),
                )
            }
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 2: Dedicated Auto-Bot Control Center (Co-Pilot / Full-Auto / Paused,
//            Continuous Auto-Loop, 4-Agent Pipeline Cards & Live Pulse Feed!)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
private fun QuantAutoBotView(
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

        // 0b. Long vs Short Hit-Rate & TP/SL/Manual Exit Breakdown Card
        item(key = "autobot-perf-breakdown") {
            AutoBotPerformanceCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-session-breakdown") {
            AutoBotSessionCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-consistency-gate") {
            AutoBotConsistencyCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-trade-extremes") {
            AutoBotExtremesCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-dd-recovery") {
            AutoBotRecoveryCard(
                equity = state.equity,
                maxDrawdownUsd = state.journal.maxDrawdownUsd,
                maxDrawdownPct = state.journal.maxDrawdownPct,
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-reason-stats") {
            AutoBotReasonStatsCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-streak-guard") {
            AutoBotStreakCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-concentration-guard") {
            AutoBotConcentrationCard(
                positions = state.positions,
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-payoff-guard") {
            AutoBotPayoffCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-fee-drag") {
            AutoBotFeeDragCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-sizing-drift") {
            AutoBotSizingDriftCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-rr-realization") {
            AutoBotRrRealizationCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-hour-edge") {
            AutoBotHourEdgeCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-cooldown-guard") {
            AutoBotCooldownGuardCard(
                equity = state.equity,
                maxDrawdownUsd = state.journal.maxDrawdownUsd,
                maxDrawdownPct = state.journal.maxDrawdownPct,
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-symbol-edge") {
            AutoBotSymbolEdgeCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-hold-edge") {
            AutoBotHoldEdgeCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-dd-contrib") {
            AutoBotDrawdownContribCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-return-vol") {
            AutoBotReturnVolCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-regime-drift") {
            AutoBotRegimeDriftCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
        }

        item(key = "autobot-pnl-skew") {
            AutoBotPnlSkewCard(
                trades = state.journal.recentClosedTrades,
                lang = state.lang,
            )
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

/**
 * Lightweight Compose Multiplatform Markdown renderer for Quant chat bubbles:
 * renders ### headings, **bold**, *italic*, `inline code`, > blockquotes, and bullets cleanly.
 */
private fun buildMarkdownAnnotatedString(raw: String): AnnotatedString = buildAnnotatedString {
    val lines = raw.replace("\r\n", "\n").split("\n")
    lines.forEachIndexed { idx, line ->
        val trimmed = line.trimStart()
        val leadingSpaces = line.length - trimmed.length
        when {
            trimmed.startsWith("### ") || trimmed.startsWith("## ") || trimmed.startsWith("# ") -> {
                val content = trimmed.dropWhile { it == '#' }.trimStart()
                withStyle(SpanStyle(fontWeight = FontWeight.Bold, fontSize = 14.5.sp, color = VelaColors.AccentCyan)) {
                    appendInlineMarkdown(content, 0)
                }
            }
            trimmed.startsWith("> ") -> {
                withStyle(SpanStyle(color = VelaColors.AccentCyan.copy(alpha = 0.7f), fontWeight = FontWeight.Bold)) {
                    append("│ ")
                }
                withStyle(SpanStyle(fontStyle = FontStyle.Italic, color = VelaColors.TextSecondary)) {
                    appendInlineMarkdown(trimmed.removePrefix("> "), 0)
                }
            }
            trimmed.startsWith("* ") || trimmed.startsWith("- ") -> {
                val bullet = if (leadingSpaces >= 2) "   ◦ " else "• "
                withStyle(SpanStyle(color = VelaColors.AccentCyan, fontWeight = FontWeight.Bold)) {
                    append(bullet)
                }
                appendInlineMarkdown(trimmed.drop(2), 0)
            }
            trimmed == "---" || trimmed == "***" -> {
                withStyle(SpanStyle(color = VelaColors.BorderStrong)) {
                    append("──────────────")
                }
            }
            else -> {
                appendInlineMarkdown(line, 0)
            }
        }
        if (idx < lines.lastIndex) append("\n")
    }
}

private fun AnnotatedString.Builder.appendInlineMarkdown(text: String, depth: Int) {
    if (depth > 3) {
        append(text)
        return
    }
    var i = 0
    while (i < text.length) {
        when {
            text.startsWith("**", i) -> {
                val end = text.indexOf("**", i + 2)
                if (end > i + 2) {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = Color.White)) {
                        appendInlineMarkdown(text.substring(i + 2, end), depth + 1)
                    }
                    i = end + 2
                } else {
                    append('*')
                    i++
                }
            }
            text[i] == '`' -> {
                val end = text.indexOf('`', i + 1)
                if (end > i + 1) {
                    withStyle(
                        SpanStyle(
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.AccentCyan,
                            background = Color(0xFF0E252B),
                        ),
                    ) {
                        append(" ${text.substring(i + 1, end)} ")
                    }
                    i = end + 1
                } else {
                    append('`')
                    i++
                }
            }
            text[i] == '*' && i + 1 < text.length && text[i + 1] != ' ' && text[i + 1] != '*' -> {
                val end = text.indexOf('*', i + 1)
                if (end > i + 1 && text[end - 1] != ' ') {
                    withStyle(SpanStyle(fontStyle = FontStyle.Italic, color = VelaColors.TextSecondary)) {
                        appendInlineMarkdown(text.substring(i + 1, end), depth + 1)
                    }
                    i = end + 1
                } else {
                    append('*')
                    i++
                }
            }
            else -> {
                append(text[i])
                i++
            }
        }
    }
}

@Composable
private fun GeminiLiveTpmDialog(
    state: TradingUiState,
    strings: Strings,
    onDismiss: () -> Unit,
) {
    val ls = state.liveSession
    val tpm = ls.tpm
    val barFraction = (tpm.utilizationPct / 100.0).toFloat().coerceIn(0.02f, 1f)
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.quantTpmTitle, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Text(
                    "Model: ${ls.model} (${ls.transport})\nMode: ${if (ls.hasApiKey) "Direct Gemini Live" else "On-Device Local Quant"} · Standalone",
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Sliding 60s Usage", fontSize = 12.sp, color = VelaColors.TextSecondary)
                        Text("${tpm.usedTpm} / ${tpm.limitTpm} TPM (${formatPrice(tpm.utilizationPct, 1)}%)", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextPrimary)
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(VelaColors.SurfaceElevated),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(barFraction)
                                .height(8.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(
                                    Brush.horizontalGradient(
                                        listOf(VelaColors.BullGreen, if (tpm.throttled) VelaColors.BearRed else VelaColors.AccentCyan),
                                    ),
                                ),
                        )
                    }
                }
                Text(
                    "Router: Auto Free-Tier (Complexity-Based)\nMemory: 5-Layer SQLite (${state.memoryStats.activeVectorSpace}, L3=${state.memoryStats.archivalCount}, Graph=${state.memoryStats.graphNodesCount})\nLive Voice: gemini-4-live (∞ Bidi Audio) → gemini-live-1 (Fallback)\nPulse/Fast: 3.5/3.1-flash-lite (500/d) → 4-live (∞) → gemma-4\nDeep SMC: 3.5/3.1-flash-lite → 4-live → helium/hydrogen → gemma-4 → live-1",
                    fontSize = 11.sp,
                    lineHeight = 16.sp,
                    color = VelaColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
private fun AgentHistoryDialog(
    state: TradingUiState,
    strings: Strings,
    onOpenChat: () -> Unit,
    onOpenAutoBot: () -> Unit,
    onClear: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        strings.botHistoryTitle,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // Quick Jump to Saved Chat
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .clickable(onClick = onOpenChat)
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "${strings.quantTabChat} (${state.chatMessages.size} ${strings.quantMsgsCount})",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                        Text(
                            state.chatMessages.lastOrNull()?.content?.replace("\n", " ")?.take(52)
                                ?: strings.quantChatEmptyHint,
                            fontSize = 11.5.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.AccentCyan)
                }

                // 4-Agent Run History
                Text(
                    "${strings.botLatest4AgentTitle} (${state.agentRuns.size})",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                )
                if (state.agentRuns.isEmpty()) {
                    Text(
                        strings.botNoRunsYet,
                        fontSize = 12.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    LazyColumn(modifier = Modifier.height(170.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.agentRuns.take(8)) { run ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .clickable(onClick = onOpenAutoBot)
                                    .padding(10.dp),
                            ) {
                                Text("${run.finalAction.uppercase()} · ${run.symbol} (${run.modelUsed})", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                                run.orderSummary?.let {
                                    Text(it, fontSize = 11.sp, color = VelaColors.TextPrimary)
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)
                Text(
                    text = strings.botClearAllChats,
                    fontSize = 13.sp,
                    color = VelaColors.BearBright,
                    modifier = Modifier.clickable {
                        onClear()
                        onDismiss()
                    },
                )
            }
        }
    }
}

@Composable
private fun LiveVoiceOverlayDialog(
    state: TradingUiState,
    strings: Strings,
    onToggleMute: () -> Unit,
    onInterrupt: () -> Unit,
    onQuickPrompt: (String) -> Unit,
    onRetry: () -> Unit,
    onEndCall: () -> Unit,
) {
    val vs = state.voiceLive
    val aiName = state.aiPersona.agentName.ifBlank { "PersonalAIBot" }
    val aiLang = state.aiPersona.resolvedLanguage(state.lang)
    val activeEnergy = when {
        vs.status == VoiceLiveStatus.SPEAKING -> vs.speakerLevel.coerceIn(0.12f, 1f)
        vs.status == VoiceLiveStatus.LISTENING && !vs.muted -> vs.micLevel.coerceIn(0.04f, 1f)
        else -> 0f
    }
    val outerScale by animateFloatAsState(
        targetValue = 1f + activeEnergy * 0.42f,
        animationSpec = tween(durationMillis = 120),
        label = "voiceOuterScale",
    )
    val innerScale by animateFloatAsState(
        targetValue = 1f + activeEnergy * 0.22f,
        animationSpec = tween(durationMillis = 100),
        label = "voiceInnerScale",
    )

    val orbColor = when {
        vs.status == VoiceLiveStatus.ERROR -> VelaColors.BearBright
        vs.muted -> VelaColors.TextMuted
        vs.status == VoiceLiveStatus.SPEAKING -> VelaColors.BullBright
        vs.status == VoiceLiveStatus.CONNECTING -> Color(0xFFF59E0B)
        else -> VelaColors.AccentCyan
    }

    val statusText = when {
        vs.status == VoiceLiveStatus.ERROR -> strings.voiceStatusError
        vs.status == VoiceLiveStatus.CONNECTING -> strings.voiceStatusConnecting
        vs.muted -> strings.voiceStatusMuted
        vs.status == VoiceLiveStatus.SPEAKING -> "$aiName · ${strings.voiceStatusSpeaking}"
        else -> strings.voiceStatusListening
    }

    val sym = state.activeDisplaySymbol
    val quickPrompts = when (aiLang) {
        AppLang.TH -> listOf(
            "สรุปกราฟ $sym ตอนนี้ให้ฟังหน่อย",
            "วิเคราะห์แนวโน้ม SMC และจุดเข้า SL TP",
            "สถานะพอร์ตและความเสี่ยงวันนี้เป็นยังไง",
        )
        AppLang.ZH -> listOf(
            "总结一下 $sym 当前的走势",
            "分析 SMC 结构和入场止损止盈位",
            "今天的模拟仓位和风控额度怎么样",
        )
        AppLang.VI -> listOf(
            "Tóm tắt biểu đồ $sym hiện tại giúp tôi",
            "Phân tích SMC và điểm vào SL TP",
            "Tình trạng danh mục và hạn mức rủi ro hôm nay thế nào",
        )
        AppLang.ID -> listOf(
            "Ringkas grafik $sym saat ini",
            "Analisis SMC beserta titik entry SL dan TP",
            "Bagaimana status portofolio dan batas risiko hari ini",
        )
        AppLang.EN -> listOf(
            "Summarize $sym right now",
            "Analyze SMC structure with entry SL and TP",
            "How is my paper portfolio and risk headroom?",
        )
    }

    Dialog(
        onDismissRequest = onEndCall,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            color = VelaColors.ObsidianBg,
            modifier = Modifier
                .fillMaxSize()
                .padding(14.dp)
                .clip(RoundedCornerShape(28.dp))
                .border(1.dp, orbColor.copy(alpha = 0.45f), RoundedCornerShape(28.dp)),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 20.dp, vertical = 18.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(18.dp))
                                .background(VelaColors.SurfaceCard)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            AssetEmblem(symbol = state.activeSymbol, size = 18.dp)
                            Spacer(Modifier.width(6.dp))
                            Text(
                                "${state.activeDisplaySymbol} · ${state.activeTimeframe} · ${formatPrice(state.activePrice)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextPrimary,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(VelaColors.SurfaceElevated)
                                .clickable(onClick = onEndCall),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = "Close Voice", tint = VelaColors.TextSecondary, modifier = Modifier.size(18.dp))
                        }
                    }

                    Text(
                        text = "$aiName  ·  🔊 ${vs.voiceName}  ·  ${vs.modelUsed}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = orbColor,
                        textAlign = TextAlign.Center,
                    )
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Box(
                        modifier = Modifier.size(170.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(136.dp)
                                .scale(outerScale)
                                .clip(CircleShape)
                                .background(orbColor.copy(alpha = 0.14f)),
                        )
                        Box(
                            modifier = Modifier
                                .size(104.dp)
                                .scale(innerScale)
                                .clip(CircleShape)
                                .background(
                                    Brush.radialGradient(
                                        listOf(orbColor.copy(alpha = 0.42f), orbColor.copy(alpha = 0.10f)),
                                    ),
                                )
                                .border(1.5.dp, orbColor, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = when {
                                    vs.muted -> Icons.Rounded.MicOff
                                    vs.status == VoiceLiveStatus.SPEAKING -> Icons.AutoMirrored.Rounded.VolumeUp
                                    else -> Icons.Rounded.GraphicEq
                                },
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(40.dp),
                            )
                        }
                    }

                    Text(
                        text = statusText,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                        textAlign = TextAlign.Center,
                    )
                }

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (vs.status == VoiceLiveStatus.ERROR && !vs.errorMessage.isNullOrBlank()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(VelaColors.BearRed.copy(alpha = 0.14f))
                                .border(1.dp, VelaColors.BearBright.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(vs.errorMessage, fontSize = 12.5.sp, color = VelaColors.BearBright, lineHeight = 18.sp)
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.AccentCyan)
                                    .clickable(onClick = onRetry)
                                    .padding(horizontal = 14.dp, vertical = 7.dp),
                            ) {
                                Text(
                                    strings.voiceRetry,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF041416),
                                )
                            }
                        }
                    } else {
                        val userLine = vs.userTranscript.ifBlank { vs.lastUserTurn }
                        val aiLine = vs.aiTranscript.ifBlank { vs.lastAiTurn }
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(152.dp)
                                .clip(RoundedCornerShape(18.dp))
                                .background(VelaColors.SurfaceCard)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(18.dp))
                                .verticalScroll(rememberScrollState())
                                .padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (userLine.isBlank() && aiLine.isBlank()) {
                                Text(
                                    text = strings.voiceEmptyHint,
                                    fontSize = 12.5.sp,
                                    color = VelaColors.TextMuted,
                                    lineHeight = 18.sp,
                                )
                            } else {
                                if (userLine.isNotBlank()) {
                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = strings.voiceYouLabel,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = VelaColors.AccentCyan,
                                        )
                                        Text(
                                            text = userLine,
                                            fontSize = 13.sp,
                                            color = if (vs.userTranscript.isNotBlank()) VelaColors.TextPrimary else VelaColors.TextSecondary,
                                            lineHeight = 18.sp,
                                        )
                                    }
                                }
                                if (aiLine.isNotBlank()) {
                                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = "$aiName (Live Voice)",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = VelaColors.BullBright,
                                        )
                                        Text(
                                            text = aiLine,
                                            fontSize = 13.sp,
                                            color = if (vs.aiTranscript.isNotBlank()) VelaColors.TextPrimary else VelaColors.TextSecondary,
                                            lineHeight = 18.sp,
                                        )
                                    }
                                }
                            }
                        }

                        if (vs.status == VoiceLiveStatus.LISTENING || vs.status == VoiceLiveStatus.SPEAKING) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                quickPrompts.forEachIndexed { idx, promptText ->
                                    val shortLabel = when (idx) {
                                        0 -> strings.voiceChipSummary
                                        1 -> strings.voiceChipSmc
                                        else -> strings.voiceChipPortfolio
                                    }
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(VelaColors.SurfaceElevated)
                                            .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(12.dp))
                                            .clickable { onQuickPrompt(promptText) }
                                            .padding(horizontal = 8.dp, vertical = 7.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            text = shortLabel,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = VelaColors.TextPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(4.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(54.dp)
                                    .clip(CircleShape)
                                    .background(if (vs.muted) Color(0xFF332125) else VelaColors.SurfaceElevated)
                                    .border(1.dp, if (vs.muted) VelaColors.BearBright else VelaColors.BorderStrong, CircleShape)
                                    .clickable(onClick = onToggleMute),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = if (vs.muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                                    contentDescription = "Mute",
                                    tint = if (vs.muted) VelaColors.BearBright else VelaColors.TextPrimary,
                                    modifier = Modifier.size(24.dp),
                                )
                            }
                            Text(
                                if (vs.muted) strings.voiceUnmute else strings.voiceMute,
                                fontSize = 11.sp,
                                color = VelaColors.TextSecondary,
                            )
                        }

                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(64.dp)
                                    .clip(CircleShape)
                                    .background(VelaColors.BearRed)
                                    .clickable(onClick = onEndCall),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CallEnd,
                                    contentDescription = "End Call",
                                    tint = Color.White,
                                    modifier = Modifier.size(28.dp),
                                )
                            }
                            Text(
                                strings.voiceEndCall,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.BearBright,
                            )
                        }

                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(54.dp)
                                    .clip(CircleShape)
                                    .background(VelaColors.SurfaceElevated)
                                    .border(
                                        1.dp,
                                        if (vs.status == VoiceLiveStatus.SPEAKING) VelaColors.AccentCyan else VelaColors.BorderStrong,
                                        CircleShape,
                                    )
                                    .clickable(onClick = onInterrupt),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Stop,
                                    contentDescription = "Interrupt",
                                    tint = if (vs.status == VoiceLiveStatus.SPEAKING) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                    modifier = Modifier.size(24.dp),
                                )
                            }
                            Text(
                                strings.voiceInterrupt,
                                fontSize = 11.sp,
                                color = VelaColors.TextSecondary,
                            )
                        }
                    }
                }
            }
        }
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
private fun RiskGuardrailsDialog(
    current: RiskGuardrailsConfig,
    strings: Strings,
    lang: AppLang,
    equityUsd: Double,
    onSave: (RiskGuardrailsConfig) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    fun issueText(issue: GuardrailIssue, rangeLabel: String): String = when (issue) {
        GuardrailIssue.EMPTY_OR_NAN -> t5("กรุณากรอกตัวเลขที่ถูกต้อง", "Enter a valid number", "请输入有效数字", "Nhập số hợp lệ", "Masukkan angka valid")
        GuardrailIssue.OUT_OF_RANGE -> "${t5("ต้องอยู่ในช่วง", "Allowed range:", "允许范围:", "Phạm vi:", "Rentang:")} $rangeLabel"
        GuardrailIssue.HIGH_DAILY_LOSS_WARN -> t5("คำเตือน: ขาดทุนรายวัน > 6% ของพอร์ต", "Warning: daily loss exceeds 6% of equity", "警告：单日亏损超过净值 6%", "Cảnh báo: lỗ ngày > 6% vốn", "Peringatan: batas rugi harian > 6% ekuitas")
        GuardrailIssue.HIGH_RISK_PCT_WARN -> t5("คำเตือน: ความเสี่ยงต่อไม้ > 2%", "Warning: risk/trade exceeds 2%", "警告：单笔风险超过 2%", "Cảnh báo: rủi ro/lệnh > 2%", "Peringatan: risiko/trade > 2%")
    }

    var dailyText by remember { mutableStateOf(formatPrice(current.maxDailyLossUsd, 0).replace(",", "")) }
    var maxPosText by remember { mutableStateOf(formatPrice(current.maxPositionNotionalUsd, 0).replace(",", "")) }
    var riskPctText by remember { mutableStateOf(formatPrice(current.riskPerTradePct, 2).replace(",", "")) }
    var killArmed by remember { mutableStateOf(current.killSwitchArmed) }

    val validation = remember(dailyText, maxPosText, riskPctText, killArmed, equityUsd) {
        RiskGuardrailPresetsHelper.validateDraft(dailyText, maxPosText, riskPctText, killArmed, equityUsd)
    }
    val dirty = remember(current, dailyText, maxPosText, riskPctText, killArmed) {
        RiskGuardrailPresetsHelper.isDirty(current, dailyText, maxPosText, riskPctText, killArmed)
    }
    val activePresetId = remember(dailyText, maxPosText, riskPctText) {
        RiskGuardrailPresetsHelper.matchingPresetId(dailyText, maxPosText, riskPctText)
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()).padding(18.dp),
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
                        Text(strings.botRiskTitle, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (dirty) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(VelaColors.WarnAmber.copy(alpha = 0.16f))
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    t5("ยังไม่บันทึก", "Unsaved", "未保存", "Chưa lưu", "Belum disimpan"),
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.WarnAmber,
                                )
                            }
                        }
                    }
                    Icon(Icons.Rounded.Close, contentDescription = strings.alertsCancel, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                // Quick Risk Profile Presets
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    RiskGuardrailPresetsHelper.PRESETS.forEach { preset ->
                        val active = activePresetId == preset.id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                .border(0.7.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                .clickable {
                                    dailyText = formatPrice(preset.maxDailyLossUsd, 0).replace(",", "")
                                    maxPosText = formatPrice(preset.maxPositionNotionalUsd, 0).replace(",", "")
                                    riskPctText = formatPrice(preset.riskPerTradePct, 2).replace(",", "")
                                }
                                .padding(horizontal = 4.dp, vertical = 6.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = RiskGuardrailPresetsHelper.presetLabel(preset, lang),
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = dailyText,
                    onValueChange = { dailyText = it },
                    label = { Text(strings.botRiskDailyLoss, fontSize = 11.sp) },
                    isError = validation.dailyError != null,
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        errorBorderColor = VelaColors.BearBright,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                validation.dailyError?.let { Text(issueText(it, "$100–$50K"), fontSize = 10.sp, color = VelaColors.BearBright) }
                OutlinedTextField(
                    value = maxPosText,
                    onValueChange = { maxPosText = it },
                    label = { Text(strings.botRiskMaxPos, fontSize = 11.sp) },
                    isError = validation.maxPosError != null,
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        errorBorderColor = VelaColors.BearBright,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    RiskGuardrailPresetsHelper.QUICK_NOTIONALS.forEach { amt ->
                        val label = "$${(amt / 1_000.0).toInt()}K"
                        val active = maxPosText.trim().replace(",", "").toDoubleOrNull() == amt
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(0.6.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(6.dp))
                                .clickable { maxPosText = amt.toInt().toString() }
                                .padding(vertical = 3.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = if (active) VelaColors.AccentCyan else VelaColors.TextMuted)
                        }
                    }
                }
                validation.maxPosError?.let { Text(issueText(it, "$500–$100K"), fontSize = 10.sp, color = VelaColors.BearBright) }
                OutlinedTextField(
                    value = riskPctText,
                    onValueChange = { riskPctText = it },
                    label = { Text(strings.botRiskPerTrade, fontSize = 11.sp) },
                    isError = validation.riskPctError != null,
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        errorBorderColor = VelaColors.BearBright,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                validation.riskPctError?.let { Text(issueText(it, "0.1%–5.0%"), fontSize = 10.sp, color = VelaColors.BearBright) }
                validation.warning?.let { warn ->
                    Text(
                        text = issueText(warn, ""),
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Medium,
                        color = VelaColors.WarnAmber,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.WarnAmber.copy(alpha = 0.12f))
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(strings.botRiskKillSwitch, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (killArmed) VelaColors.BearBright else VelaColors.TextPrimary)
                    Switch(
                        checked = killArmed,
                        onCheckedChange = { killArmed = it },
                        colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = VelaColors.BearBright),
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (dirty) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.8.dp, VelaColors.BorderStrong, RoundedCornerShape(14.dp))
                                .clickable {
                                    dailyText = formatPrice(current.maxDailyLossUsd, 0).replace(",", "")
                                    maxPosText = formatPrice(current.maxPositionNotionalUsd, 0).replace(",", "")
                                    riskPctText = formatPrice(current.riskPerTradePct, 2).replace(",", "")
                                    killArmed = current.killSwitchArmed
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(t5("รีเซ็ต", "Reset", "重置", "Đặt lại", "Reset"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextSecondary)
                        }
                    }
                    Button(
                        enabled = validation.isValid,
                        onClick = {
                            val clean = validation.parsed?.let { QuantPaperEngine.sanitizeGuardrails(it) } ?: return@Button
                            onSave(clean)
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White, disabledContainerColor = VelaColors.SurfaceElevated),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(strings.alertsSaveBtn, fontWeight = FontWeight.Bold, color = if (validation.isValid) Color(0xFF0A0D12) else VelaColors.TextMuted)
                    }
                }
            }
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
private fun PromptTemplatesDialog(
    lang: AppLang,
    templates: List<String>,
    tpm: com.personalaibot.trading.model.TpmGovernorSnapshot = com.personalaibot.trading.model.TpmGovernorSnapshot(),
    onSave: (List<String>) -> Unit,
    onResetDefaults: () -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    var draft by remember { mutableStateOf("") }
    var errCode by remember { mutableStateOf<String?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(16.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5(
                            "เทมเพลตคำสั่งด่วน (${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES})",
                            "Prompt Templates (${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES})",
                            "快捷指令模板 (${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES})",
                            "Mẫu lệnh nhanh (${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES})",
                            "Template Prompt (${templates.size}/${PromptTemplatesHelper.MAX_TEMPLATES})",
                        ),
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    text = t5(
                        "ใช้ {sym} และ {tf} แทนสัญลักษณ์และไทม์เฟรมปัจจุบันอัตโนมัติ",
                        "Use {sym} and {tf} placeholders for active symbol & timeframe.",
                        "支持 {sym} 与 {tf} 自动替换为当前品种和周期。",
                        "Dùng {sym} và {tf} cho mã & khung thời gian hiện tại.",
                        "Gunakan {sym} dan {tf} untuk simbol & timeframe aktif.",
                    ),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
                OutlinedTextField(
                    value = draft,
                    onValueChange = {
                        draft = it
                        errCode = null
                    },
                    label = {
                        Text(
                            t5("เพิ่มพรอมต์ใหม่...", "New prompt template...", "新增模板...", "Thêm mẫu mới...", "Tambah template..."),
                            fontSize = 11.sp,
                        )
                    },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (draft.isNotBlank()) {
                    val draftCheck = remember(draft, tpm) { QuantPromptBudgetHelper.check(draft, tpm) }
                    val draftColor = when (draftCheck.tier) {
                        PromptBudgetFitTier.FIT -> VelaColors.BullBright
                        PromptBudgetFitTier.TIGHT -> VelaColors.WarnAmber
                        PromptBudgetFitTier.OVER -> VelaColors.BearBright
                    }
                    Text(
                        text = QuantPromptBudgetHelper.badgeText(draftCheck, lang),
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = draftColor,
                    )
                }
                errCode?.let { code ->
                    val errMsg = when (code) {
                        "EMPTY" -> t5("กรุณากรอกข้อความ", "Enter a prompt first.", "请输入内容。", "Vui lòng nhập nội dung.", "Masukkan teks terlebih dahulu.")
                        "DUPLICATE" -> t5("มีเทมเพลตนี้อยู่แล้ว", "Template already exists.", "模板已存在。", "Mẫu đã tồn tại.", "Template sudah ada.")
                        else -> t5("ครบสูงสุด 8 รายการแล้ว", "Maximum 8 templates reached.", "已达上限 8 条。", "Đã đạt tối đa 8 mẫu.", "Maksimal 8 template.")
                    }
                    Text(errMsg, fontSize = 10.5.sp, color = VelaColors.BearBright)
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                            .clickable {
                                onResetDefaults()
                                errCode = null
                            }
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = t5("คืนค่าเริ่มต้น", "Reset", "恢复默认", "Đặt lại", "Reset"),
                            fontSize = 11.5.sp,
                            color = VelaColors.TextSecondary,
                        )
                    }
                    Button(
                        onClick = {
                            val (next, err) = PromptTemplatesHelper.addTemplate(templates, draft)
                            if (err != null) {
                                errCode = err
                            } else {
                                onSave(next)
                                draft = ""
                                errCode = null
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = t5("เพิ่มเทมเพลต", "Add", "添加", "Thêm", "Tambah"),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF0A0D14),
                        )
                    }
                }
                if (templates.isNotEmpty()) {
                    HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        templates.forEachIndexed { idx, item ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(9.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(9.dp))
                                    .padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = item,
                                    fontSize = 11.sp,
                                    color = VelaColors.TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                                )
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = t5("ลบ", "Remove", "删除", "Xóa", "Hapus"),
                                    tint = VelaColors.BearBright,
                                    modifier = Modifier
                                        .size(16.dp)
                                        .clickable {
                                            onSave(PromptTemplatesHelper.removeTemplate(templates, idx))
                                        },
                                )
                            }
                        }
                    }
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

@Composable
private fun AutoBotConsistencyCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val gate = remember(trades) { AutoBotConsistencyHelper.evaluate(trades) }
    val statusColor = when (gate.status) {
        ConsistencyGateStatus.PASS -> VelaColors.BullBright
        ConsistencyGateStatus.WARN -> VelaColors.WarnAmber
        ConsistencyGateStatus.BREACH -> VelaColors.BearBright
        ConsistencyGateStatus.NO_PROFIT -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(
                width = if (gate.status == ConsistencyGateStatus.BREACH) 1.dp else 0.8.dp,
                color = if (gate.status == ConsistencyGateStatus.BREACH) VelaColors.BearBright.copy(alpha = 0.55f) else VelaColors.BorderSubtle,
                shape = RoundedCornerShape(16.dp),
            )
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            ) {
                Text(
                    text = AutoBotConsistencyHelper.titleLabel(lang),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(statusColor.copy(alpha = 0.16f))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = AutoBotConsistencyHelper.statusLabel(gate.status, lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = statusColor,
                        maxLines = 1,
                    )
                }
            }
            Text(
                text = "${AutoBotConsistencyHelper.formatSharePct(gate.bestDaySharePct)} / ${gate.targetSharePct.toInt()}%",
                fontSize = 10.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = statusColor,
                maxLines = 1,
            )
        }
        val peakInfo = gate.bestDayKey?.let { key ->
            "${key.takeLast(5)} (${AutoBotSessionHelper.formatSignedUsd(gate.bestDayPnlUsd)}) · "
        } ?: ""
        Text(
            text = "$peakInfo${AutoBotConsistencyHelper.footerHint(gate, lang)}",
            fontSize = 10.sp,
            color = VelaColors.TextSecondary,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AutoBotExtremesCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotExtremesHelper.summarize(trades) }
    val streakColor = when (summary.activeStreakKind) {
        StreakKind.WIN -> VelaColors.BullBright
        StreakKind.LOSS -> VelaColors.BearBright
        StreakKind.FLAT -> VelaColors.WarnAmber
        StreakKind.NONE -> VelaColors.TextMuted
    }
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
                text = AutoBotExtremesHelper.titleLabel(lang),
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
                    .background(streakColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotExtremesHelper.streakPillText(summary, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = streakColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.bestLabel(lang),
                value = summary.bestTrade?.let { AutoBotSessionHelper.formatSignedUsd(it.netPnlUsd) } ?: "—",
                sub = summary.bestTrade?.symbol?.take(8) ?: "",
                valueColor = VelaColors.BullBright,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.worstLabel(lang),
                value = summary.worstTrade?.let { AutoBotSessionHelper.formatSignedUsd(it.netPnlUsd) } ?: "—",
                sub = summary.worstTrade?.symbol?.take(8) ?: "",
                valueColor = VelaColors.BearBright,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.feesLabel(lang),
                value = if (summary.tradeCount > 0) AutoBotExtremesHelper.formatPctOneDecimal(summary.feeDragPct) else "—",
                sub = if (summary.tradeCount > 0) "max ${summary.maxWinStreak}W/${summary.maxLossStreak}L" else "",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotRecoveryCard(
    equity: Double,
    maxDrawdownUsd: Double,
    maxDrawdownPct: Double,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val rec = remember(equity, maxDrawdownUsd, maxDrawdownPct, trades) {
        AutoBotRecoveryHelper.evaluate(
            currentEquity = equity,
            maxDrawdownUsd = maxDrawdownUsd,
            maxDrawdownPct = maxDrawdownPct,
            recentClosedTrades = trades,
        )
    }
    val tierColor = when (rec.tier) {
        RecoveryTier.SAFE -> VelaColors.BullBright
        RecoveryTier.REBUILD -> VelaColors.WarnAmber
        RecoveryTier.CRITICAL -> VelaColors.BearBright
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, tierColor.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotRecoveryHelper.titleLabel(lang),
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
                    text = AutoBotRecoveryHelper.tierLabel(rec.tier, lang),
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
                label = AutoBotRecoveryHelper.maxDdLabel(lang),
                value = "-${OrderSpreadCostHelper.formatFixed(rec.drawdownPct, 1)}%",
                sub = "",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRecoveryHelper.needGainLabel(lang),
                value = "+${OrderSpreadCostHelper.formatFixed(rec.requiredReturnPct, 2)}%",
                sub = "DD/(1-DD)",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRecoveryHelper.reclaimLabel(lang),
                value = "$${OrderSpreadCostHelper.formatFixed(rec.profitToReclaimUsd, 0)}",
                sub = rec.avgWinTradesNeeded?.let { "${it}W avg" } ?: "",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotReasonStatsCard(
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
private fun AutoBotStreakCard(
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

@Composable
private fun AutoBotConcentrationCard(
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
private fun AutoBotPayoffCard(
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

@Composable
private fun AutoBotFeeDragCard(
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
private fun AutoBotSizingDriftCard(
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
private fun AutoBotRrRealizationCard(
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
private fun AutoBotExtremeMiniBox(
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
private fun AutoBotSymbolEdgeCard(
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
private fun AutoBotHoldEdgeCard(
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
private fun AutoBotDrawdownContribCard(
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

@Composable
private fun AutoBotReturnVolCard(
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
private fun AutoBotRegimeDriftCard(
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
private fun AutoBotPnlSkewCard(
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
private fun AutoBotCooldownGuardCard(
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
private fun AutoBotHourEdgeCard(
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

@Composable
private fun AutoBotSessionCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSessionHelper.summarize(trades) }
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
                text = AutoBotSessionHelper.cardTitle(lang),
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            if (summary.bestSession != null) {
                Text(
                    text = "${AutoBotSessionHelper.bestTag(lang)} · ${AutoBotSessionHelper.sessionLabel(summary.bestSession, lang)}",
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BullBright,
                    maxLines = 1,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotSessionHelper.emptyHint(lang),
                fontSize = 10.5.sp,
                color = VelaColors.TextSecondary,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                summary.buckets.forEach { b ->
                    val isBest = summary.bestSession == b.session
                    val isPos = b.trades > 0 && b.netPnlUsd > 1e-9
                    val isNeg = b.trades > 0 && b.netPnlUsd < -1e-9
                    val barFrac = if (summary.maxAbsPnlUsd > 0.0) {
                        (kotlin.math.abs(b.netPnlUsd) / summary.maxAbsPnlUsd).toFloat().coerceIn(0f, 1f)
                    } else 0f
                    val pnlColor = when {
                        isPos -> VelaColors.BullBright
                        isNeg -> VelaColors.BearBright
                        else -> VelaColors.TextMuted
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(
                                width = if (isBest) 1.dp else 0.7.dp,
                                color = if (isBest) VelaColors.BullBright.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                                shape = RoundedCornerShape(10.dp),
                            )
                            .padding(horizontal = 8.dp, vertical = 7.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = AutoBotSessionHelper.sessionLabel(b.session, lang),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = b.session.hoursLabel,
                                fontSize = 8.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextMuted,
                                maxLines = 1,
                            )
                        }
                        Text(
                            text = if (b.trades == 0) "—" else AutoBotSessionHelper.formatSignedUsd(b.netPnlUsd),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = pnlColor,
                            maxLines = 1,
                        )
                        Text(
                            text = if (b.trades == 0) {
                                "0"
                            } else {
                                val wr = b.winRatePct?.let { "${kotlin.math.round(it).toInt()}%" } ?: "—"
                                "${b.trades} · $wr · PF ${AutoBotSessionHelper.formatPf(b)}"
                            },
                            fontSize = 8.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(3.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(VelaColors.BorderSubtle),
                        ) {
                            if (b.trades > 0 && barFrac > 0f) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(barFrac)
                                        .height(3.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                        .background(if (isPos) VelaColors.BullBright else VelaColors.BearBright),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AutoBotPerformanceCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val perf = remember(trades) { AutoBotPerformanceHelper.summarize(trades) }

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
                text = t5(
                    "ผลงานตามฝั่ง & รูปแบบการปิดไม้",
                    "Direction Hit-Rate & Exit Mix",
                    "多空胜率与平仓构成",
                    "Tỷ lệ Long/Short & Thoát lệnh",
                    "Win-Rate Arah & Mix Exit",
                ),
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            Text(
                text = if (perf.totalClosed > 0) {
                    "${perf.totalClosed} ${t5("ไม้", "closed", "笔", "lệnh", "tutup")}"
                } else {
                    t5("ยังไม่มีประวัติ", "No trades yet", "暂无记录", "Chưa có lệnh", "Belum ada")
                },
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
        }

        if (perf.totalClosed == 0) {
            Text(
                text = t5(
                    "เมื่อปิดออเดอร์จำลองแล้ว จะสรุป Win Rate / PF แยก Long-Short และสัดส่วน TP/SL/Manual อัตโนมัติ",
                    "Close a paper trade to view Long vs Short win rate, PF & TP/SL/Manual mix.",
                    "平仓模拟单后将自动汇总多空胜率、盈亏比与止盈/止损/手动占比。",
                    "Đóng lệnh paper để xem tỷ lệ thắng Long/Short, PF và TP/SL/Manual.",
                    "Tutup posisi paper untuk melihat win-rate Long/Short, PF & mix TP/SL/Manual.",
                ),
                fontSize = 10.5.sp,
                color = VelaColors.TextSecondary,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                DirectionPerfTile(
                    label = t5("LONG (ขาขึ้น)", "LONG", "多头 LONG", "LONG", "LONG"),
                    stats = perf.longStats,
                    isBest = perf.bestDirection == "long",
                    accent = VelaColors.BullBright,
                    lang = lang,
                    modifier = Modifier.weight(1f),
                )
                DirectionPerfTile(
                    label = t5("SHORT (ขาลง)", "SHORT", "空头 SHORT", "SHORT", "SHORT"),
                    stats = perf.shortStats,
                    isBest = perf.bestDirection == "short",
                    accent = VelaColors.BearBright,
                    lang = lang,
                    modifier = Modifier.weight(1f),
                )
            }

            // TP / SL / Manual Exit Mix Bar
            val mix = perf.exitMix
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("สัดส่วนออกออเดอร์", "Exit Mix", "平仓占比", "Tỷ trọng thoát", "Mix Exit") +
                            " · TP ${mix.tpHits} · SL ${mix.slHits} · " +
                            t5("มือ", "MAN", "手动", "THỦ", "MAN") + " ${mix.manualCloses}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = "${t5("ฟี", "Fees", "费", "Phí", "Fee")} $${formatPrice(perf.totalFeesUsd, 2)}",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.WarnAmber,
                    )
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(5.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(VelaColors.BorderSubtle),
                ) {
                    if (mix.tpHits > 0) {
                        Box(modifier = Modifier.weight(mix.tpHits.toFloat()).height(5.dp).background(VelaColors.BullBright))
                    }
                    if (mix.slHits > 0) {
                        Box(modifier = Modifier.weight(mix.slHits.toFloat()).height(5.dp).background(VelaColors.BearBright))
                    }
                    if (mix.manualCloses > 0) {
                        Box(modifier = Modifier.weight(mix.manualCloses.toFloat()).height(5.dp).background(VelaColors.AccentCyan))
                    }
                }
            }
        }
    }
}

@Composable
private fun DirectionPerfTile(
    label: String,
    stats: DirectionPerfStats,
    isBest: Boolean,
    accent: Color,
    lang: AppLang,
    modifier: Modifier = Modifier,
) {
    val wrText = stats.winRatePct?.let { "${kotlin.math.round(it).toInt()}%" } ?: "—"
    val pfText = AutoBotPerformanceHelper.formatPf(stats)
    val avgRet = if (stats.trades > 0) AutoBotPerformanceHelper.formatSignedPct(stats.avgReturnPct) else "—"
    val pnlColor = when {
        stats.trades == 0 -> VelaColors.TextMuted
        stats.netPnlUsd > 0.0 -> VelaColors.BullBright
        stats.netPnlUsd < 0.0 -> VelaColors.BearBright
        else -> VelaColors.TextSecondary
    }
    val bestTag = when (lang) {
        AppLang.TH -> "เด่น"
        AppLang.EN -> "LEAD"
        AppLang.ZH -> "领先"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "UNGGUL"
    }

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.ObsidianBg)
            .border(
                width = if (isBest) 1.dp else 0.7.dp,
                color = if (isBest) accent.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                shape = RoundedCornerShape(10.dp),
            )
            .padding(horizontal = 9.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = label,
                fontSize = 9.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = accent,
                maxLines = 1,
            )
            if (isBest) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(accent.copy(alpha = 0.16f))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = bestTag,
                        fontSize = 8.sp,
                        fontWeight = FontWeight.Bold,
                        color = accent,
                    )
                }
            }
        }
        Text(
            text = "WR $wrText · PF $pfText",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = VelaColors.TextPrimary,
            maxLines = 1,
        )
        Text(
            text = "${stats.wins}W/${stats.losses}L · $avgRet",
            fontSize = 9.5.sp,
            fontFamily = FontFamily.Monospace,
            color = pnlColor,
            maxLines = 1,
        )
    }
}
