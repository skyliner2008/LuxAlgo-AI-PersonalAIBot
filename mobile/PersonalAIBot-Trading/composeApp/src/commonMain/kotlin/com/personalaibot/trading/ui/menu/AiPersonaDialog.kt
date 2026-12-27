package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*
import com.personalaibot.trading.voice.GeminiLiveSpeechReader


@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AiPersonaDialog(
    state: TradingUiState,
    strings: Strings,
    onPreviewVoice: (AiPersonaConfig) -> Unit,
    onSave: (AiPersonaConfig) -> Unit,
    onDismiss: () -> Unit,
) {
    val initP = state.aiPersona
    var agentName by remember(initP) { mutableStateOf(initP.agentName) }
    var userName by remember(initP) { mutableStateOf(initP.userName) }
    var voiceName by remember(initP) { mutableStateOf(initP.voiceName) }
    var gender by remember(initP) { mutableStateOf(initP.gender) }
    var politeness by remember(initP) { mutableStateOf(initP.politeness) }
    var aiLanguage by remember(initP) { mutableStateOf(initP.aiLanguage) }
    var tradingStyle by remember(initP) { mutableStateOf(initP.tradingStyle) }
    var riskRule by remember(initP) { mutableStateOf(initP.riskRule) }

    val draftPersona = AiPersonaConfig(
        agentName = agentName.trim().ifBlank { "PersonalAIBot" },
        userName = userName.trim(),
        voiceName = voiceName,
        gender = gender,
        politeness = politeness,
        aiLanguage = aiLanguage,
        tradingStyle = tradingStyle.trim().ifBlank { "SMC / ICT 15m" },
        riskRule = riskRule.trim().ifBlank { "Max 1% risk/trade" },
    )
    val isPreviewing = state.speakingMessageId == GeminiLiveSpeechReader.PREVIEW_MSG_ID
    val isThUi = state.lang == AppLang.TH

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(22.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = strings.personaDialogTitle,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // 1. AI Name + User Name
                OutlinedTextField(
                    value = agentName,
                    onValueChange = { agentName = it },
                    label = { Text(strings.personaAiName, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = userName,
                    onValueChange = { userName = it },
                    label = { Text(strings.personaUserName, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                // 2. AI Gender Persona (Male / Female / Neutral)
                Text(strings.personaGenderTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "male" to strings.personaGenderMale,
                        "female" to strings.personaGenderFemale,
                        "neutral" to strings.personaGenderNeutral,
                    ).forEach { (id, label) ->
                        val active = gender == id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable {
                                    gender = id
                                    // Smart default pairing while still allowing full manual override below!
                                    if (id == "female" && politeness == "khrap") politeness = "kha"
                                    if (id == "male" && politeness == "kha") politeness = "khrap"
                                    if (id == "female" && voiceName in setOf("Charon", "Puck", "Orus", "Fenrir")) voiceName = "Kore"
                                    if (id == "male" && voiceName in setOf("Kore", "Aoede", "Zephyr", "Leda", "Sulafat")) voiceName = "Charon"
                                }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, fontSize = 12.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary)
                        }
                    }
                }

                // 3. Politeness / Thai Ending (ครับ / ค่ะ / กันเอง)
                Text(strings.personaEndingTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "khrap" to strings.personaEndingKhrap,
                        "kha" to strings.personaEndingKha,
                        "casual" to strings.personaEndingCasual,
                    ).forEach { (id, label) ->
                        val active = politeness == id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.BullBright else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { politeness = id }
                                .padding(horizontal = 4.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.BullBright else VelaColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                // 4. AI Reply & Voice Language (Auto follow UI / TH / EN / ZH / VI / ID)
                Text(strings.personaAiLangTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    val langOptions = listOf("auto" to "🌐 ${strings.personaAiLangAuto}") +
                        AppLang.entries.map { it.code to it.displayWithFlag }
                    langOptions.forEach { (code, label) ->
                        val active = aiLanguage.equals(code, ignoreCase = true)
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { aiLanguage = code }
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.5.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                        }
                    }
                }

                // 5. Gemini Live AI Voice Picker + Live Preview Button!
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.personaVoiceTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (isPreviewing) VelaColors.BearRed.copy(alpha = 0.2f) else VelaColors.AccentCyan.copy(alpha = 0.16f))
                            .border(1.dp, if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                            .clickable { onPreviewVoice(draftPersona) }
                            .padding(horizontal = 9.dp, vertical = 5.dp),
                    ) {
                        Icon(
                            imageVector = if (isPreviewing) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp,
                            contentDescription = "Preview Voice",
                            tint = if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = if (isPreviewing) strings.personaStopPreview else strings.personaPreviewVoice,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan,
                        )
                    }
                }

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GeminiVoiceCatalog.presets.forEach { preset ->
                        val active = voiceName.equals(preset.id, ignoreCase = true)
                        val gIcon = when (preset.gender) {
                            "female" -> "♀"
                            "male" -> "♂"
                            else -> "◎"
                        }
                        Column(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { voiceName = preset.id }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = "$gIcon ${preset.id}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                            Text(
                                text = if (isThUi) preset.styleTh else preset.styleEn,
                                fontSize = 9.5.sp,
                                color = VelaColors.TextMuted,
                            )
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // 6. Trading Style & Risk Rule (synced to Layer 1 Core Memory)
                OutlinedTextField(
                    value = tradingStyle,
                    onValueChange = { tradingStyle = it },
                    label = { Text(strings.personaTradingStyle, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = riskRule,
                    onValueChange = { riskRule = it },
                    label = { Text(strings.personaRiskRule, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                Button(
                    onClick = { onSave(draftPersona) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                ) {
                    Text(strings.personaSaveBtn, fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)

@Composable
fun MemoryStatPill(
    label: String,
    value: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
            .padding(horizontal = 6.dp, vertical = 5.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(
            text = value,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = color,
            maxLines = 1,
        )
        Text(
            text = label,
            fontSize = 8.5.sp,
            color = VelaColors.TextMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
