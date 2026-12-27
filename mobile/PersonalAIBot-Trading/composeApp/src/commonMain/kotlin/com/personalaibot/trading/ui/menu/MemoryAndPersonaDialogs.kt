package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Face
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.*
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus
import com.personalaibot.trading.voice.GeminiLiveSpeechReader
import kotlinx.coroutines.delay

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
fun FiveLayerMemoryDialog(
    state: TradingUiState,
    onSaveIdentity: (String, String, String, String) -> Unit,
    onArchiveFact: (String) -> Unit,
    onSearchMemory: (String) -> Unit,
    onDeleteFact: (Long) -> Unit,
    onDeleteGraphEdge: (Long) -> Unit,
    onDownloadOnnx: () -> Unit,
    onDeleteOnnx: () -> Unit,
    onReembed: () -> Unit,
    onRunSleepCycle: () -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    val stats = state.memoryStats
    var userName by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["user_name"] ?: "") }
    var agentName by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["agent_name"] ?: "PersonalAIBot") }
    var tradingStyle by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["trading_style"] ?: "SMC / ICT 15m") }
    var riskRule by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["risk_rule"] ?: "Max 1% risk/trade") }
    var customFact by remember { mutableStateOf("") }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t5("สมองความจำ 5 ชั้น (5-Layer Memory)", "5-Layer Memory Engine", "5 层记忆引擎 (5-Layer Memory)", "Bộ nhớ 5 lớp (5-Layer Memory)", "Mesin Memori 5 Lapis (5-Layer Memory)"),
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // Live 5-Layer Counters
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        "L1 Core: ${stats.coreCount} · L2 SQLite Working: ${stats.workingCount}",
                        fontSize = 11.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.AccentCyan,
                    )
                    Text(
                        "L3 Archival: ${stats.archivalCount} (Embedded: ${stats.embeddedCount}) · Space: ${stats.activeVectorSpace}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        "L4 GraphRAG: ${stats.graphNodesCount} nodes / ${stats.graphEdgesCount} edges · L5 Sleep: ${stats.totalSleepCycles}x",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                    )
                }

                // Layer 3: LocalOnnx (EmbeddingGemma 2 text q4, ~205 MB offline, 768d)
                Text(
                    "Layer 3 · LocalOnnx (EmbeddingGemma 2 Q4 · ~205MB · 768d)",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                Text(
                    text = state.onnxStatus,
                    fontSize = 11.sp,
                    color = if (state.onnxLoaded) VelaColors.BullBright else VelaColors.TextSecondary,
                )
                if (state.onnxDownloadProgress in 0f..0.999f) {
                    LinearProgressIndicator(
                        progress = { state.onnxDownloadProgress },
                        color = VelaColors.AccentCyan,
                        trackColor = VelaColors.SurfaceElevated,
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = onDownloadOnnx,
                        enabled = state.onnxDownloadProgress !in 0f..0.999f,
                        colors = ButtonDefaults.buttonColors(containerColor = if (state.onnxLoaded) VelaColors.BullGreen else VelaColors.AccentCyan),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = when {
                                state.onnxDownloadProgress in 0f..0.999f -> "${(state.onnxDownloadProgress * 100).toInt()}%"
                                state.onnxLoaded -> t5("✓ พร้อมใช้งานออฟไลน์", "✓ Offline Ready", "✓ 离线就绪", "✓ Sẵn sàng ngoại tuyến", "✓ Siap Offline")
                                else -> t5("ดาวน์โหลด (~205 MB)", "Download (~205 MB)", "下载 (~205 MB)", "Tải xuống (~205 MB)", "Unduh (~205 MB)")
                            },
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF041416),
                            maxLines = 1,
                        )
                    }
                    if (state.onnxLoaded) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color(0xFF3A161D))
                                .clickable(onClick = onDeleteOnnx)
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            Text(t5("ลบ", "Del", "删除", "Xóa", "Hapus"), fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.BearBright)
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(10.dp))
                            .clickable(onClick = onReembed)
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(t5("Re-Embed Vector", "Re-Embed Vectors", "重建向量", "Tạo lại Vector", "Re-Embed Vektor"), fontSize = 11.5.sp, color = VelaColors.TextPrimary)
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                            .clickable(enabled = !state.sleepCycleRunning, onClick = onRunSleepCycle)
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            if (state.sleepCycleRunning) "Running..." else t5("รัน Sleep Cycle (L5)", "Run Sleep Cycle (L5)", "运行 Sleep Cycle (L5)", "Chạy Sleep Cycle (L5)", "Jalankan Sleep Cycle (L5)"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // Layer 1: Protected Core Identity (Settings-only — never overwritten by heuristics!)
                Text(
                    t5("Layer 1 · Core Identity (แก้ไขผ่านตั้งค่าเท่านั้น กันทับ)", "Layer 1 · Core Identity (Protected)", "Layer 1 · 核心身份 (受保护)", "Layer 1 · Danh tính cốt lõi (Được bảo vệ)", "Layer 1 · Identitas Inti (Dilindungi)"),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                OutlinedTextField(
                    value = userName,
                    onValueChange = { userName = it },
                    label = { Text(t5("ชื่อผู้ใช้ / เทรดเดอร์", "Trader Name", "交易员名称", "Tên nhà giao dịch", "Nama Trader"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = tradingStyle,
                    onValueChange = { tradingStyle = it },
                    label = { Text(t5("สไตล์เทรด (เช่น SMC 15m, Swing)", "Trading Style", "交易风格", "Phong cách giao dịch", "Gaya Trading"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = riskRule,
                    onValueChange = { riskRule = it },
                    label = { Text(t5("กฎคุมความเสี่ยง (เช่น Max 1%/ไม้)", "Risk Rule", "风控规则", "Quy tắc rủi ro", "Aturan Risiko"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = { onSaveIdentity(userName, agentName, tradingStyle, riskRule) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(t5("บันทึก Core Identity", "Save Core Identity", "保存核心身份", "Lưu danh tính cốt lõi", "Simpan Identitas Inti"), fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }

                // Quick add long-term trading lesson to Layer 3 Archival Memory
                OutlinedTextField(
                    value = customFact,
                    onValueChange = { customFact = it },
                    label = { Text(t5("เพิ่มบทเรียน/กฎเทรดลงความจำระยะยาว (L3)", "Add Long-Term Rule to Archival (L3)", "添加长期规则至档案库 (L3)", "Thêm quy tắc dài hạn vào lưu trữ (L3)", "Tambah Aturan Jangka Panjang ke Arsip (L3)"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (customFact.isNotBlank()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.BullPillBg)
                            .border(1.dp, VelaColors.BullGreen, RoundedCornerShape(10.dp))
                            .clickable {
                                onArchiveFact(customFact)
                                customFact = ""
                            }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(t5("+ บันทึกเข้า Archival (768d)", "+ Save to Archival (768d)", "+ 保存至档案库 (768d)", "+ Lưu vào kho lưu trữ (768d)", "+ Simpan ke Arsip (768d)"), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.BullBright)
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // Layer 3 Semantic / Keyword Recall Test & Fact Curation
                Text(
                    t5(
                        "ค้นหา & จัดการความจำระยะยาว (L3 Curation)",
                        "Search & Curate Archival Facts (L3)",
                        "检索与整理长期记忆 (L3)",
                        "Tìm kiếm & quản lý ký ức dài hạn (L3)",
                        "Cari & Kurasi Memori Arsip (L3)",
                    ),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = state.memorySearchQuery,
                        onValueChange = { onSearchMemory(it) },
                        placeholder = {
                            Text(
                                t5("พิมพ์คำค้น เช่น XAUUSD, SMC, risk...", "Test recall query (e.g. SMC, XAUUSD)...", "输入关键词测试召回...", "Nhập từ khóa tìm ký ức...", "Cari memori (mis. SMC, XAUUSD)..."),
                                fontSize = 11.sp,
                                color = VelaColors.TextMuted,
                            )
                        },
                        leadingIcon = {
                            Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                        },
                        trailingIcon = {
                            if (state.memorySearchQuery.isNotEmpty()) {
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = null,
                                    tint = VelaColors.TextSecondary,
                                    modifier = Modifier.size(16.dp).clickable { onSearchMemory("") },
                                )
                            }
                        },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.AccentCyan,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                        ),
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                            .border(0.8.dp, VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                            .clickable { onSearchMemory(state.memorySearchQuery) }
                            .padding(horizontal = 10.dp, vertical = 14.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            t5("ค้นหา", "Recall", "召回", "Tìm", "Cari"),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }

                val isQueryMode = state.memorySearchQuery.trim().isNotEmpty()
                val shownFacts = remember(isQueryMode, state.memorySearchResults, state.archivalFactsPreview) {
                    if (isQueryMode) {
                        state.memorySearchResults
                    } else {
                        state.archivalFactsPreview.take(12).map { row ->
                            com.personalaibot.trading.memory.MemorySearchHit(
                                id = row.id,
                                content = row.content,
                                score = row.importance.toFloat(),
                                sourceRole = row.sourceRole,
                                vectorSpace = row.embeddingModel,
                                semantic = false,
                            )
                        }
                    }
                }

                if (state.memorySearching) {
                    Text(
                        t5("กำลังค้นหาเวกเตอร์ 768d...", "Running semantic recall...", "正在检索向量...", "Đang truy hồi ngữ nghĩa...", "Menjalankan pencarian semantik..."),
                        fontSize = 11.sp,
                        color = VelaColors.AccentCyan,
                    )
                } else if (shownFacts.isEmpty()) {
                    Text(
                        text = if (isQueryMode) {
                            t5("ไม่พบความจำที่ตรงกับคำค้น", "No matching archival facts found", "未找到匹配的记忆条目", "Không tìm thấy mục ký ức phù hợp", "Tidak ada fakta arsip yang cocok")
                        } else {
                            t5("ยังไม่มีบทเรียนใน Archival Memory", "No archival facts stored yet", "档案库暂无记录", "Chưa có ký ức lưu trữ nào", "Belum ada fakta arsip tersimpan")
                        },
                        fontSize = 11.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        shownFacts.forEach { hit ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.7.dp, if (hit.semantic) VelaColors.BullBright.copy(alpha = 0.45f) else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 6.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text(
                                        text = hit.content,
                                        fontSize = 11.sp,
                                        color = VelaColors.TextPrimary,
                                        maxLines = 3,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        val badgeLabel = when {
                                            hit.semantic -> "SEM ${(hit.score * 100).toInt()}%"
                                            isQueryMode -> "KW ${(hit.score * 100).toInt()}%"
                                            hit.vectorSpace != null -> "768d"
                                            else -> "TEXT"
                                        }
                                        val badgeColor = if (hit.semantic) VelaColors.BullBright else VelaColors.AccentCyan
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(4.dp))
                                                .background(badgeColor.copy(alpha = 0.14f))
                                                .padding(horizontal = 5.dp, vertical = 1.dp),
                                        ) {
                                            Text(badgeLabel, fontSize = 8.5.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = badgeColor)
                                        }
                                        Text(
                                            text = "#${hit.id} · ${hit.sourceRole}",
                                            fontSize = 9.sp,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.TextMuted,
                                        )
                                    }
                                }
                                Icon(
                                    imageVector = Icons.Rounded.DeleteOutline,
                                    contentDescription = t5("ลบ", "Delete", "删除", "Xóa", "Hapus"),
                                    tint = VelaColors.BearBright,
                                    modifier = Modifier
                                        .size(20.dp)
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { onDeleteFact(hit.id) }
                                        .padding(1.dp),
                                )
                            }
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // Layer 4 & 5: Sleep Cycle Insights & GraphRAG Relations Browser
                val sleepSummary = remember(stats) {
                    com.personalaibot.trading.memory.MemoryGraphBrowserHelper.summarizeSleepCycle(stats)
                }
                val neverText = t5("ยังไม่เคย", "never", "从未", "chưa", "belum")
                val lastSleepLabel = remember(stats.lastSleepCycleAt, neverText) {
                    com.personalaibot.trading.memory.MemoryGraphBrowserHelper.formatLastSleepAge(
                        lastSleepAtMs = stats.lastSleepCycleAt,
                        nowMs = com.personalaibot.trading.network.currentTimeMillis(),
                        neverLabel = neverText,
                    )
                }
                val avgEdgesLabel = remember(sleepSummary.avgEdgesPerNode) {
                    com.personalaibot.trading.memory.MemoryGraphBrowserHelper.formatOneDecimal(sleepSummary.avgEdgesPerNode)
                }
                var graphQuery by remember { mutableStateOf("") }
                val filteredEdges = remember(state.graphEdgesPreview, graphQuery) {
                    com.personalaibot.trading.memory.MemoryGraphBrowserHelper.filterEdges(state.graphEdgesPreview, graphQuery)
                }

                Text(
                    t5(
                        "Layer 4 & 5: GraphRAG & Sleep Cycle",
                        "Layer 4 & 5: GraphRAG & Sleep Cycle",
                        "Layer 4 & 5: 知识图谱与睡眠巩固",
                        "Layer 4 & 5: GraphRAG & Sleep Cycle",
                        "Layer 4 & 5: GraphRAG & Sleep Cycle",
                    ),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.AccentCyan,
                )

                val memAudit = remember(stats) {
                    com.personalaibot.trading.memory.MemoryBackupAuditHelper.audit(
                        stats = stats,
                        nowMs = com.personalaibot.trading.network.currentTimeMillis(),
                    )
                }
                val auditAccent = when (memAudit.recommendedAction) {
                    com.personalaibot.trading.memory.MemorySleepAction.HEALTHY -> VelaColors.BullBright
                    com.personalaibot.trading.memory.MemorySleepAction.RUN_SLEEP_SOON -> VelaColors.WarnAmber
                    com.personalaibot.trading.memory.MemorySleepAction.SLEEP_RECOMMENDED -> VelaColors.BearBright
                    com.personalaibot.trading.memory.MemorySleepAction.INITIALIZE_MEMORY -> VelaColors.TextMuted
                }
                val auditLabel = when (memAudit.recommendedAction) {
                    com.personalaibot.trading.memory.MemorySleepAction.HEALTHY -> t5(
                        "สุขภาพดี · ครบถ้วน", "Healthy · Synced", "健康 · 已同步", "Tốt · Đồng bộ", "Sehat · Sinkron",
                    )
                    com.personalaibot.trading.memory.MemorySleepAction.RUN_SLEEP_SOON -> t5(
                        "แนะนำรัน Sleep เร็วๆ นี้", "Run Sleep soon", "建议尽快运行 Sleep", "Nên chạy Sleep sớm", "Jalankan Sleep segera",
                    )
                    com.personalaibot.trading.memory.MemorySleepAction.SLEEP_RECOMMENDED -> t5(
                        "ควรรัน Sleep Cycle ทันที", "Sleep recommended now", "建议立即运行 Sleep", "Khuyến nghị chạy Sleep", "Disarankan jalankan Sleep",
                    )
                    com.personalaibot.trading.memory.MemorySleepAction.INITIALIZE_MEMORY -> t5(
                        "ยังไม่มีข้อมูลความจำ", "Memory empty", "记忆为空", "Bộ nhớ trống", "Memori kosong",
                    )
                }
                val canTapSleep = !state.sleepCycleRunning && (
                    memAudit.recommendedAction == com.personalaibot.trading.memory.MemorySleepAction.RUN_SLEEP_SOON ||
                        memAudit.recommendedAction == com.personalaibot.trading.memory.MemorySleepAction.SLEEP_RECOMMENDED
                    )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(auditAccent.copy(alpha = 0.12f))
                        .border(0.8.dp, auditAccent.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                        .clickable(enabled = canTapSleep, onClick = onRunSleepCycle)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = auditLabel,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = auditAccent,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f).padding(end = 6.dp),
                    )
                    Text(
                        text = "${memAudit.totalItems} · ${memAudit.unembeddedCount} unemb · ~${memAudit.estimatedDbKb}KB",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    MemoryStatPill(
                        label = t5("รอบ Sleep", "Cycles", "睡眠轮次", "Chu kỳ", "Siklus"),
                        value = "${sleepSummary.totalCycles}",
                        color = if (sleepSummary.hasSlept) VelaColors.BullBright else VelaColors.TextMuted,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("ล่าสุด", "Last Sleep", "上次", "Gần nhất", "Terakhir"),
                        value = lastSleepLabel,
                        color = if (stats.lastSleepCycleAt > 0L) VelaColors.AccentCyan else VelaColors.TextMuted,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("เวกเตอร์", "Embedded", "向量覆盖", "Vector", "Tertanam"),
                        value = "${sleepSummary.embeddedCoveragePct}%",
                        color = if (sleepSummary.embeddedCoveragePct >= 80) VelaColors.BullBright else VelaColors.Gold,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("เส้น/โหนด", "E/Node", "边/节点", "Cạnh/Nút", "Sisi/Simpul"),
                        value = avgEdgesLabel,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                }

                OutlinedTextField(
                    value = graphQuery,
                    onValueChange = { graphQuery = it },
                    placeholder = {
                        Text(
                            t5(
                                "กรองกราฟ เช่น XAUUSD, FVG, risk...",
                                "Filter graph (e.g. XAUUSD, FVG, risk)...",
                                "筛选图谱关系 (如 XAUUSD, risk)...",
                                "Lọc đồ thị (vd XAUUSD, FVG)...",
                                "Filter grafik (mis. XAUUSD, FVG)...",
                            ),
                            fontSize = 11.sp,
                            color = VelaColors.TextMuted,
                        )
                    },
                    leadingIcon = {
                        Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                    },
                    trailingIcon = {
                        if (graphQuery.isNotEmpty()) {
                            Icon(
                                Icons.Rounded.Close,
                                contentDescription = t5("ล้างคำค้น", "Clear filter", "清除筛选", "Xóa bộ lọc", "Hapus filter"),
                                tint = VelaColors.TextSecondary,
                                modifier = Modifier.size(16.dp).clickable { graphQuery = "" },
                            )
                        }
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

                if (filteredEdges.isEmpty()) {
                    Text(
                        text = if (state.graphEdgesPreview.isEmpty()) {
                            t5(
                                "ยังไม่มีความสัมพันธ์ GraphRAG — กด Sleep Cycle เพื่อให้ AI สกัดโหนดและเส้นความสัมพันธ์",
                                "No GraphRAG relations yet — run Sleep Cycle to extract entity triples.",
                                "暂无知识图谱关系 — 运行睡眠巩固以提取实体三元组。",
                                "Chưa có quan hệ GraphRAG — chạy Sleep Cycle để trích xuất bộ ba thực thể.",
                                "Belum ada relasi GraphRAG — jalankan Sleep Cycle untuk mengekstrak triple entitas.",
                            )
                        } else {
                            t5(
                                "ไม่พบความสัมพันธ์ที่ตรงกับ \"$graphQuery\"",
                                "No relations match \"$graphQuery\"",
                                "未找到匹配 \"$graphQuery\" 的关系",
                                "Không có quan hệ khớp \"$graphQuery\"",
                                "Tidak ada relasi cocok \"$graphQuery\"",
                            )
                        },
                        fontSize = 10.5.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        filteredEdges.take(20).forEach { edge ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                    .padding(horizontal = 9.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                        verticalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        Text(
                                            text = edge.sourceName,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.TextPrimary,
                                        )
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(4.dp))
                                                .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                                .padding(horizontal = 5.dp, vertical = 1.dp),
                                        ) {
                                            Text(
                                                text = edge.relation,
                                                fontSize = 8.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                fontFamily = FontFamily.Monospace,
                                                color = VelaColors.AccentCyan,
                                            )
                                        }
                                        Text(
                                            text = edge.targetName,
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.TextPrimary,
                                        )
                                    }
                                    Text(
                                        text = "#${edge.id} · w ${com.personalaibot.trading.memory.MemoryGraphBrowserHelper.formatOneDecimal(edge.weight)}",
                                        fontSize = 9.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextMuted,
                                    )
                                }
                                Icon(
                                    imageVector = Icons.Rounded.DeleteOutline,
                                    contentDescription = t5("ลบความสัมพันธ์", "Delete relation", "删除关系", "Xóa quan hệ", "Hapus relasi"),
                                    tint = VelaColors.BearBright,
                                    modifier = Modifier
                                        .size(20.dp)
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { onDeleteGraphEdge(edge.id) }
                                        .padding(1.dp),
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
