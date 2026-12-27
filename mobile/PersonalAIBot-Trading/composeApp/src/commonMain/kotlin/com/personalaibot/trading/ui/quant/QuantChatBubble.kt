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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.QuantBudgetHelper
import com.personalaibot.trading.ui.screens.QuantBudgetTier
import com.personalaibot.trading.voice.VoiceAutoReadHelper

/**
 * Reusable Quant Chat bubble markdown formatter, composer card, budget meter strip,
 * persona/voice bar, and quick prompt pills extracted from `QuantChatViews.kt`.
 */
@Composable
internal fun QuantBudgetMeterStrip(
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
internal fun PersonaVoiceQuickBar(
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
internal fun QuickPromptPill(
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

@Composable
internal fun CleanChatComposerCard(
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
internal fun buildMarkdownAnnotatedString(raw: String): AnnotatedString = buildAnnotatedString {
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
