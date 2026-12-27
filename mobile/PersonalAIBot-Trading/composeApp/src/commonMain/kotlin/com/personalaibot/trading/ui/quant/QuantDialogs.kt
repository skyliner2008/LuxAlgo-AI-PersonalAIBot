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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.state.QuantPaperEngine
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*


@Composable
internal fun GeminiLiveTpmDialog(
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
internal fun AgentHistoryDialog(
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
internal fun RiskGuardrailsDialog(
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
internal fun PromptTemplatesDialog(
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
