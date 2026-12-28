package com.personalaibot.trading.ui.quant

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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ChevronRight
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.components.PersonalBotEmblem
import com.personalaibot.trading.ui.screens.*

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 1A: Clean Chat Hub (Hero + Clean Composer + 3 Clear Prompts + Real Recent Chat)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
internal fun QuantChatHubView(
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

// QuantBudgetMeterStrip, PersonaVoiceQuickBar & QuickPromptPill extracted to `ui/quant/QuantChatBubble.kt`.

// ─────────────────────────────────────────────────────────────────────────────
// Sub-tab 1B: Active Chat Conversation (← Back preserves chat, + starts new)
// ─────────────────────────────────────────────────────────────────────────────
@Composable
internal fun QuantActiveChatView(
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
            QuantActiveChatToolbar(
                state = state,
                strings = strings,
                filteredMessages = filteredMessages,
                searchQuery = searchQuery,
                onSearchQueryChange = { searchQuery = it },
                pinnedOnly = pinnedOnly,
                onTogglePinnedOnly = { pinnedOnly = !pinnedOnly },
                pinnedCount = pinnedCount,
                onCopyText = clipboard::setText,
                onTranscriptCopied = onTranscriptCopied,
            )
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
                QuantChatMessageBubble(
                    msg = msg,
                    state = state,
                    strings = strings,
                    isPinned = msg.id in state.pinnedChatMessageIds,
                    onTogglePinMessage = onTogglePinMessage,
                    onToggleReadMessage = onToggleReadMessage,
                )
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

// QuantActiveChatToolbar & QuantChatMessageBubble extracted to `ui/quant/QuantChatMessageList.kt`.
// CleanChatComposerCard & Markdown renderer extracted to `ui/quant/QuantChatBubble.kt`.
