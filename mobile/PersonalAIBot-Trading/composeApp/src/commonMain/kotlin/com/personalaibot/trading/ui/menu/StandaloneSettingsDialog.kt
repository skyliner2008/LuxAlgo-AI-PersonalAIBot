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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors

/**
 * Extracted from [MenuDiagnosticsDialogs.kt] (Wave 94, Cycle 534) — zero caller/i18n drift.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StandaloneSettingsDialog(
    state: TradingUiState,
    strings: Strings,
    onSelectLang: (AppLang) -> Unit,
    onResetPortfolio: () -> Unit,
    onTestKey: (String, String, (Boolean, String) -> Unit) -> Unit,
    onSave: (String, Int, String) -> Unit,
    onDismiss: () -> Unit,
) {
    var liveModel by remember { mutableStateOf(state.liveSession.model) }
    var tpmCap by remember { mutableStateOf(state.liveSession.tpm.limitTpm.toString()) }
    var apiKey by remember { mutableStateOf("") }
    var testing by remember { mutableStateOf(false) }
    var testStatus by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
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
                    Text(strings.menuSettings, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // 5-Language App UI Selector
                Text(strings.settingsLanguage, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    AppLang.entries.forEach { l ->
                        val active = state.lang == l
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(11.dp))
                                .background(if (active) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(11.dp))
                                .clickable { onSelectLang(l) }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = l.displayWithFlag,
                                fontSize = 12.5.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                        }
                    }
                }

                // 100% Automatic Free-Tier Complexity Router (No manual model picker!)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        .padding(11.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = when (state.lang) {
                            AppLang.TH -> "โหมดจัดสรรโมเดลอัตโนมัติ (Auto Free-Tier Router)"
                            AppLang.ZH -> "自动免费层模型路由 (Auto Free-Tier Router)"
                            AppLang.VI -> "Định tuyến miễn phí tự động (Auto Free-Tier Router)"
                            AppLang.ID -> "Router Gratis Otomatis (Auto Free-Tier Router)"
                            AppLang.EN -> "Auto Free-Tier Smart Router"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                    Text(
                        text = when (state.lang) {
                            AppLang.TH ->
                                "• งานเร็ว/Pulse: 3.5/3.1-flash-lite (500/วัน) → 4-live (∞) → gemma-4 (14.4K/วัน)\n" +
                                    "• แชท/เรียลไทม์: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (ท้ายสุด)\n" +
                                    "• วิเคราะห์ลึก SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.ZH ->
                                "• 快速/Pulse: 3.5/3.1-flash-lite (500/天) → 4-live (∞) → gemma-4 (14.4K/天)\n" +
                                    "• 实时对话: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (兜底)\n" +
                                    "• 深度 SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.VI ->
                                "• Nhanh/Pulse: 3.5/3.1-flash-lite (500/ngày) → 4-live (∞) → gemma-4 (14.4K/ngày)\n" +
                                    "• Chat/Live: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (cuối)\n" +
                                    "• Phân tích sâu SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.ID ->
                                "• Cepat/Pulse: 3.5/3.1-flash-lite (500/hr) → 4-live (∞) → gemma-4 (14.4K/hr)\n" +
                                    "• Chat/Live: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (akhir)\n" +
                                    "• Analisis SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.EN ->
                                "• Fast/Pulse: 3.5/3.1-flash-lite (500/d) → 4-live (∞) → gemma-4 (14.4K/d)\n" +
                                    "• Live Chat: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (last)\n" +
                                    "• Deep SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                        },
                        fontSize = 10.sp,
                        lineHeight = 14.5.sp,
                        color = VelaColors.TextSecondary,
                    )
                }

                OutlinedTextField(
                    value = tpmCap,
                    onValueChange = { tpmCap = it },
                    label = { Text(strings.settingsTpmCap, fontSize = 11.sp) },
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
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    label = { Text(strings.settingsGeminiKey, fontSize = 11.sp) },
                    placeholder = {
                        Text(
                            if (state.liveSession.hasApiKey) "•••••••• (Key saved on device)" else "AIza...",
                            fontSize = 12.sp,
                            color = VelaColors.TextMuted,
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

                // 1-Tap API Key Connection Self-Test
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                        .clickable(enabled = !testing) {
                            testing = true
                            testStatus = null
                            onTestKey(liveModel, apiKey) { ok, msg ->
                                testing = false
                                testStatus = ok to msg
                            }
                        }
                        .padding(vertical = 9.dp, horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = when {
                            testing -> "Testing Gemini Live..."
                            else -> when (state.lang) {
                                AppLang.TH -> "ทดสอบเชื่อมต่อ Gemini Live API Key"
                                AppLang.ZH -> "测试 Gemini Live API Key 连接"
                                AppLang.VI -> "Kiểm tra kết nối Gemini Live API Key"
                                AppLang.ID -> "Uji Koneksi Gemini Live API Key"
                                AppLang.EN -> "Test Gemini Live API Key"
                            }
                        },
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.AccentCyan,
                    )
                }

                testStatus?.let { (ok, msg) ->
                    Text(
                        text = msg,
                        fontSize = 11.5.sp,
                        color = if (ok) VelaColors.BullBright else VelaColors.BearBright,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                Button(
                    onClick = { onSave(liveModel, tpmCap.toIntOrNull() ?: 65000, apiKey) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(strings.settingsSave, fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .clickable {
                            onResetPortfolio()
                            onDismiss()
                        }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(strings.settingsResetSim, fontSize = 12.5.sp, color = VelaColors.TextSecondary)
                }
            }
        }
    }
}
