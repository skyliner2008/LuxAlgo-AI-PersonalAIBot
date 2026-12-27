package com.personalaibot.trading.ui.quant

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.voice.VoiceLiveStatus
import com.personalaibot.trading.ui.screens.*



@Composable
internal fun LiveVoiceOverlayDialog(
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

