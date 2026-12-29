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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors

/**
 * Reusable Quant Chat bubble markdown formatter, composer card, and quick prompt pills.
 * Header budget meter & persona/voice bar extracted to `QuantChatHeaderBars.kt` (Cycle 551).
 */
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
