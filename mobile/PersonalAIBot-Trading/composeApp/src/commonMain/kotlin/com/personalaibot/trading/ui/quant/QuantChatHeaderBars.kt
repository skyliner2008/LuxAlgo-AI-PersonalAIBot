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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.SmartToy
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.QuantBudgetHelper
import com.personalaibot.trading.ui.screens.QuantBudgetTier
import com.personalaibot.trading.voice.VoiceAutoReadHelper

/**
 * Quant Chat header budget meter & persona/voice quick bar
 * extracted from `QuantChatBubble.kt` (Wave 97, Cycle 551).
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
