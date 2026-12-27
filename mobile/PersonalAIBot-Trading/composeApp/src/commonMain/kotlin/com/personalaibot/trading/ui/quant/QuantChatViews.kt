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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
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
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.components.PersonalBotEmblem
import com.personalaibot.trading.voice.VoiceAutoReadHelper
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
