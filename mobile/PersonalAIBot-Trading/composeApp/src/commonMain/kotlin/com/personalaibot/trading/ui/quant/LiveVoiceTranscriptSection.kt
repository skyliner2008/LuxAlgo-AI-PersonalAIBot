package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.voice.VoiceLiveState
import com.personalaibot.trading.voice.VoiceLiveStatus

/**
 * Error retry banner, scrollable live transcript card, and quick-prompt chips extracted from
 * `LiveVoiceOverlayDialog.kt` (Wave 131, Cycle 721) to keep both modules cleanly below 360 lines.
 */
@Composable
internal fun LiveVoiceTranscriptSection(
    vs: VoiceLiveState,
    aiName: String,
    strings: Strings,
    quickPrompts: List<String>,
    onQuickPrompt: (String) -> Unit,
    onRetry: () -> Unit,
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
}
