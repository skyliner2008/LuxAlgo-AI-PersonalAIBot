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
fun LocalDiagnosticsDialog(
    state: TradingUiState,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val diag = remember(state) { MobileDiagnosticsHelper.summarize(state) }
    val overallColor = when (diag.overallSeverity) {
        DiagSeverity.OK -> VelaColors.BullBright
        DiagSeverity.WARN -> VelaColors.WarnAmber
        DiagSeverity.ALERT -> VelaColors.BearBright
    }
    val overallBadge = when (diag.overallSeverity) {
        DiagSeverity.OK -> t5("ปกติ", "HEALTHY", "健康", "ỔN ĐỊNH", "SEHAT")
        DiagSeverity.WARN -> t5("ตรวจสอบ", "CHECK", "留意", "KIỂM TRA", "CEK")
        DiagSeverity.ALERT -> t5("แจ้งเตือน", "ALERT", "警报", "CẢNH BÁO", "WASPADA")
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, overallColor.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = t5("สุขภาพระบบและพื้นที่จัดเก็บ", "System Health & Storage", "系统健康与存储", "Sức khỏe hệ thống", "Kesehatan Sistem"),
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(overallColor.copy(alpha = 0.16f))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = overallBadge,
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = overallColor,
                            )
                        }
                    }
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }

                // KPI Summary Pills
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    MemoryStatPill(
                        label = t5("เกณฑ์ผ่าน", "Checks", "通过项", "Đạt", "Lolos"),
                        value = "${diag.okChecks}/${diag.totalChecks}",
                        color = overallColor,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = "TPM",
                        value = "${diag.tpmUtilizationPct}%",
                        color = if (diag.tpmUtilizationPct >= 90) VelaColors.BearBright else if (diag.tpmUtilizationPct >= 75) VelaColors.WarnAmber else VelaColors.AccentCyan,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("ความจำ 5 ชั้น", "Memory", "记忆项", "Bộ nhớ", "Memori"),
                        value = "${diag.totalMemoryItems}",
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                }

                // TPM Progress Gauge
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = t5("โควตาโทเคนต่อนาที (TPM)", "TPM Sliding-Window Budget", "每分钟令牌预算 (TPM)", "Ngân sách TPM", "Anggaran TPM"),
                            fontSize = 11.sp,
                            color = VelaColors.TextSecondary,
                        )
                        Text(
                            text = "${diag.tpmUsed} / ${diag.tpmLimit}",
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                        )
                    }
                    LinearProgressIndicator(
                        progress = { (diag.tpmUtilizationPct / 100f).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                        color = if (diag.tpmUtilizationPct >= 90) VelaColors.BearBright else if (diag.tpmUtilizationPct >= 75) VelaColors.WarnAmber else VelaColors.AccentCyan,
                        trackColor = VelaColors.SurfaceElevated,
                    )
                }

                HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)

                // 6 Diagnostic Check Rows
                diag.items.forEach { row ->
                    val rowColor = when (row.severity) {
                        DiagSeverity.OK -> VelaColors.BullBright
                        DiagSeverity.WARN -> VelaColors.WarnAmber
                        DiagSeverity.ALERT -> VelaColors.BearBright
                    }
                    val rowTitle = when (row.id) {
                        "safety" -> t5("ด่านความปลอดภัย Kill Switch", "Safety Kill Switch", "安全急停开关", "Khóa an toàn", "Kill Switch")
                        "api" -> t5("คีย์ Gemini API (ซ่อนค่า)", "Gemini API Key (Masked)", "Gemini API 密钥 (脱敏)", "Khóa Gemini API (Ẩn)", "Kunci Gemini (Tersamar)")
                        "tpm" -> t5("การใช้งาน TPM Governor", "TPM Governor Load", "TPM 限流负载", "Tải TPM Governor", "Beban TPM Governor")
                        "onnx" -> t5("ตัวฝังเวกเตอร์ ONNX", "ONNX Vector Embedder", "ONNX 向量模型", "ONNX Nhúng vector", "Embedder ONNX")
                        "memory" -> t5("ฐานความจำ SQLite 5 ชั้น", "5-Layer Memory SQLite", "5层 SQLite 记忆库", "Bộ nhớ SQLite 5 lớp", "Memori SQLite 5 Lapis")
                        else -> t5("ข้อมูลบนเครื่อง", "On-Device Storage", "本地存储计数", "Lưu trữ trên máy", "Penyimpanan Lokal")
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(9.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(0.6.dp, rowColor.copy(alpha = 0.35f), RoundedCornerShape(9.dp))
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = rowTitle,
                            fontSize = 11.5.sp,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                        )
                        Text(
                            text = row.valueText,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = rowColor,
                        )
                    }
                }

                // Detailed Breakdown Chips
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    val chips = listOf(
                        "${t5("ปักหมุด", "Pinned", "置顶", "Ghim", "Semat")}: ${diag.pinnedWatchlistCount}/${diag.watchlistCount}",
                        "${t5("แจ้งเตือนยิงแล้ว", "Triggered", "已触发", "Đã khớp", "Terpicu")}: ${diag.triggeredAlertsCount}",
                        "${t5("สคริปต์ Pine", "Pine", "Pine 脚本", "Pine", "Pine")}: ${diag.customPineCount}",
                        "Embed: ${diag.embeddedCoveragePct}%",
                    )
                    chips.forEach { text ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(7.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                        ) {
                            Text(text, fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextSecondary)
                        }
                    }
                }

                // Local Storage & Preferences Footprint Audit
                val storageAudit = remember(state) { LocalStorageAuditHelper.summarize(state) }
                val storageTierColor = when (storageAudit.tier) {
                    StorageFootprintTier.LEAN -> VelaColors.BullBright
                    StorageFootprintTier.NORMAL -> VelaColors.AccentCyan
                    StorageFootprintTier.HEAVY -> VelaColors.WarnAmber
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.7.dp, storageTierColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = LocalStorageAuditHelper.headerLabel(state.lang),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = LocalStorageAuditHelper.formatBytes(storageAudit.estTotalBytes),
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            MenuJournalMiniPill(
                                text = LocalStorageAuditHelper.tierLabel(storageAudit.tier, state.lang),
                                textColor = storageTierColor,
                                borderColor = storageTierColor.copy(alpha = 0.5f),
                            )
                        }
                    }
                    storageAudit.rows.forEach { stRow ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = LocalStorageAuditHelper.rowLabel(stRow.id, state.lang),
                                fontSize = 10.sp,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = "${stRow.count} · ${LocalStorageAuditHelper.formatBytes(stRow.estBytes)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = if (stRow.id == storageAudit.heaviestId) storageTierColor else VelaColors.TextMuted,
                                maxLines = 1,
                            )
                        }
                    }
                }

                Button(
                    onClick = onDismiss,
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = t5("ปิด", "Close", "关闭", "Đóng", "Tutup"),
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0A0D14),
                    )
                }
            }
        }
    }
}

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

                // 5-Language App UI Selector (🇹🇭 ไทย · 🇺🇸 English · 🇨🇳 中文 · 🇻🇳 Tiếng Việt · 🇮🇩 Bahasa Indonesia)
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

@OptIn(ExperimentalLayoutApi::class)
@Composable

fun PortfolioSnapshotDialog(
    state: TradingUiState,
    onClosePosition: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var sortMode by remember { mutableStateOf(PortfolioSortMode.PNL) }
    val metrics = remember(state.positions, state.equity) {
        PortfolioHelper.computeMetrics(state.positions, state.equity)
    }
    val equitySummary = remember(state.journal.recentClosedTrades, state.journal.netPnl) {
        PortfolioEquityHelper.summarize(
            closedTradesNewestFirst = state.journal.recentClosedTrades,
            initialCapital = 100_000.0,
            lifetimeNetPnl = state.journal.netPnl,
        )
    }
    val sortedPositions = remember(state.positions, sortMode) {
        PortfolioHelper.sortPositions(state.positions, sortMode)
    }
    val concColor = when {
        metrics.maxConcentrationPct >= 40.0 -> VelaColors.WarnAmber
        metrics.positionCount > 0 -> VelaColors.AccentCyan
        else -> VelaColors.TextMuted
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t5(
                            "พอร์ตจำลองบนเครื่อง",
                            "On-Device Paper Portfolio",
                            "本地模拟持仓组合",
                            "Danh mục giấy cục bộ",
                            "Portofolio Paper Lokal",
                        ),
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    "${t5("ทุน", "Equity", "净值", "Vốn", "Ekuitas")}: $${formatPrice(state.equity, 2)}",
                    fontSize = 15.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Text(
                    "${t5("กำไร/ขาดทุนค้าง", "Unrealized P&L", "浮动盈亏", "Lãi/Lỗ thả nổi", "P&L Mengambang")}: ${formatSignedMoney(state.unrealizedPnl)}",
                    fontSize = 12.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (state.unrealizedPnl >= 0) VelaColors.BullBright else VelaColors.BearBright,
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    MemoryStatPill(
                        label = t5("มูลค่าถือครอง", "Exposure", "敞口", "Giá trị", "Eksposur"),
                        value = "$${formatPrice(metrics.totalNotionalUsd, 0)}",
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("บวก/ลบ", "Win / Loss", "盈 / 亏", "Lãi / Lỗ", "Win / Loss"),
                        value = "${metrics.winningCount}/${metrics.losingCount}",
                        color = if (metrics.winningCount >= metrics.losingCount) VelaColors.BullBright else VelaColors.BearBright,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = metrics.topSymbol ?: t5("สูงสุด", "Top Wt", "最大占比", "Tỷ trọng", "Bobot"),
                        value = "${formatPrice(metrics.maxConcentrationPct, 0)}%",
                        color = concColor,
                        modifier = Modifier.weight(1f),
                    )
                }
                PortfolioEquitySparklineCard(
                    summary = equitySummary,
                    lang = state.lang,
                )
                HorizontalDivider(color = VelaColors.BorderSubtle)
                if (sortedPositions.isEmpty()) {
                    Text(
                        t5(
                            "ยังไม่มีไม้ที่เปิดอยู่ กดส่งคำสั่งได้จากแท็บกราฟ",
                            "No open positions. Place a trade from the Chart tab.",
                            "暂无持仓，请在图表页下单。",
                            "Chưa có vị thế mở. Đặt lệnh từ tab Biểu đồ.",
                            "Belum ada posisi terbuka. Buka order dari tab Grafik.",
                        ),
                        fontSize = 12.sp,
                        color = VelaColors.TextSecondary,
                    )
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            t5("เรียงตาม:", "Sort:", "排序:", "Sắp xếp:", "Urut:"),
                            fontSize = 10.sp,
                            color = VelaColors.TextMuted,
                        )
                        listOf(
                            PortfolioSortMode.PNL to "P&L",
                            PortfolioSortMode.SIZE to t5("ขนาด", "Size", "规模", "Cỡ", "Ukuran"),
                            PortfolioSortMode.SYMBOL to t5("ชื่อ", "Symbol", "代码", "Mã", "Simbol"),
                        ).forEach { (mode, lbl) ->
                            val active = sortMode == mode
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                    .border(0.7.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                    .clickable { sortMode = mode }
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Text(
                                    lbl,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                )
                            }
                        }
                    }
                    sortedPositions.forEach { pos ->
                        val notional = PortfolioHelper.positionNotional(pos)
                        val pxDec = if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 50.0) 2
                        else if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 5.0) 3
                        else 5
                        val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        val pctSign = if (pos.unrealizedPnlPct >= 0.0) "+" else ""
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    "${pos.side.uppercase()} ${pos.symbol} · $${formatPrice(notional, 0)}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    "${formatSignedMoney(pos.unrealizedPnl)} ($pctSign${formatPrice(pos.unrealizedPnlPct, 2)}%)",
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = pnlColor,
                                )
                                if (pos.averageEntryPrice > 0.0) {
                                    Text(
                                        "${formatPrice(pos.averageEntryPrice, pxDec)} → ${formatPrice(if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice, pxDec)}",
                                        fontSize = 9.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextMuted,
                                    )
                                }
                            }
                            if (pos.id.isNotBlank()) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(VelaColors.BearPillBg)
                                        .border(0.6.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                                        .clickable { onClosePosition(pos.id) }
                                        .padding(horizontal = 10.dp, vertical = 5.dp),
                                ) {
                                    Text(
                                        t5("ปิด", "Close", "平仓", "Đóng", "Tutup"),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = VelaColors.BearBright,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun JournalRiskDialog(state: TradingUiState, strings: Strings, onDismiss: () -> Unit) {
    val j = state.journal
    val winRateText = j.winRate?.let { "${formatPrice(it * 100.0, 1)}%" } ?: "—"
    val pfText = j.profitFactor?.let { formatPrice(it, 2) } ?: "—"
    val edgeText = j.edgeScore?.let { formatPrice(it, 1) } ?: "—"
    val netColor = if (j.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    var selectedSymbolFilter by remember { mutableStateOf<String?>(null) }

    val curve = remember(j.recentClosedTrades, j.netPnl) {
        JournalEquityHelper.buildEquityCurve(
            tradesNewestFirst = j.recentClosedTrades,
            initialCapital = 100_000.0,
            currentNetPnl = j.netPnl,
        )
    }
    val symbolRows = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeSymbolBreakdown(j.recentClosedTrades)
    }
    val detailSummary = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeDetailSummary(j.recentClosedTrades)
    }
    val maxAbsSymPnl = remember(symbolRows) {
        symbolRows.maxOfOrNull { kotlin.math.abs(it.netPnl) }?.coerceAtLeast(1.0) ?: 1.0
    }
    val visibleTrades = remember(j.recentClosedTrades, selectedSymbolFilter) {
        JournalAnalyticsHelper.filterTradesBySymbol(j.recentClosedTrades, selectedSymbolFilter)
    }

    LaunchedEffect(copied) {
        if (copied) {
            delay(2_000L)
            copied = false
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 600.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        strings.menuJournalRisk,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text("Rule: ${state.riskHud.ruleName}", fontSize = 12.sp, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text("Edge Score", fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(edgeText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.WarnAmber)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalWinRate, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(winRateText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.TextPrimary)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalProfitFactor, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(pfText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.AccentCyan)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalMaxDd, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(
                            "-$${formatPrice(j.maxDrawdownUsd, 0)} (${formatPrice(j.maxDrawdownPct, 2)}%)",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                            maxLines = 1,
                        )
                    }
                }
                Text(
                    "Daily DD: $${formatPrice(state.riskHud.dailyHeadroom, 0)} · Max DD: $${formatPrice(state.riskHud.maxHeadroom, 0)}",
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                )
                MiniEquityCurveCard(
                    curve = curve,
                    title = strings.journalEquityCurveTitle,
                    emptyLabel = strings.journalEmptyHistory,
                )
                if (j.recentClosedTrades.isNotEmpty()) {
                    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
                        AppLang.TH -> th
                        AppLang.EN -> en
                        AppLang.ZH -> zh
                        AppLang.VI -> vi
                        AppLang.ID -> id
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MemoryStatPill(
                            label = t5("คาดหวัง/ไม้", "Expectancy", "单笔期望", "Kỳ vọng", "Ekspektasi"),
                            value = formatSignedMoney(detailSummary.expectancyUsd),
                            color = if (detailSummary.expectancyUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยกำไร", "Avg Win", "均盈", "TB lãi", "Avg Profit"),
                            value = "+$${formatPrice(detailSummary.avgWinUsd, 0)}",
                            color = VelaColors.BullBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยขาดทุน", "Avg Loss", "均亏", "TB lỗ", "Avg Rugi"),
                            value = "-$${formatPrice(detailSummary.avgLossUsd, 0)}",
                            color = VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Text(
                        text = "TP ${detailSummary.tpHits} · SL ${detailSummary.slHits} · MAN ${detailSummary.manualExits}  ·  ${t5("ค่าธรรมเนียม", "Fees", "手续费", "Phí", "Biaya")} $${formatPrice(detailSummary.totalFeesUsd, 2)}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                    if (symbolRows.isNotEmpty()) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${t5("แยกตามสัญลักษณ์", "By Symbol", "按品种统计", "Theo mã", "Per Simbol")} (${symbolRows.size})",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.AccentCyan,
                            )
                            if (selectedSymbolFilter != null) {
                                Text(
                                    text = "${t5("ล้าง", "Clear", "清除", "Xóa", "Reset")} ($selectedSymbolFilter)",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = VelaColors.WarnAmber,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { selectedSymbolFilter = null }
                                        .padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            symbolRows.forEach { row ->
                                val isActive = selectedSymbolFilter == row.symbol
                                val barFrac = (kotlin.math.abs(row.netPnl) / maxAbsSymPnl).toFloat().coerceIn(0.05f, 1f)
                                val rowColor = if (row.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                                val pfLabel = when {
                                    row.profitFactorInfinite -> "∞"
                                    row.profitFactor != null -> formatPrice(row.profitFactor, 2)
                                    else -> "—"
                                }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (isActive) VelaColors.AccentCyan.copy(alpha = 0.1f) else VelaColors.SurfaceElevated)
                                        .border(
                                            0.7.dp,
                                            if (isActive) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                            RoundedCornerShape(8.dp),
                                        )
                                        .clickable { selectedSymbolFilter = if (isActive) null else row.symbol }
                                        .padding(horizontal = 9.dp, vertical = 6.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = "${row.symbol}  ·  ${row.trades} (${row.wins}/${row.losses}/${row.breakevens})",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.TextPrimary,
                                        )
                                        Text(
                                            text = formatSignedMoney(row.netPnl),
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = rowColor,
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .weight(1f)
                                                .height(4.dp)
                                                .clip(RoundedCornerShape(2.dp))
                                                .background(VelaColors.SurfaceCard),
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth(barFrac)
                                                    .height(4.dp)
                                                    .clip(RoundedCornerShape(2.dp))
                                                    .background(rowColor),
                                            )
                                        }
                                        Spacer(Modifier.width(8.dp))
                                        Text(
                                            text = "WR ${formatPrice(row.winRatePct, 0)}% · PF $pfLabel",
                                            fontSize = 9.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.TextMuted,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Closed: ${j.closedTrades} / ${j.totalTrades}", fontSize = 12.sp, color = VelaColors.TextPrimary)
                    Text(
                        formatSignedMoney(j.netPnl),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = netColor,
                    )
                }
                HorizontalDivider(color = VelaColors.BorderSubtle)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${strings.journalHistoryTitle} (${visibleTrades.size})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val copyBg = if (copied) VelaColors.BullBright.copy(alpha = 0.2f) else VelaColors.SurfaceElevated
                        val copyTint = if (copied) VelaColors.BullBright else VelaColors.TextSecondary
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(copyBg)
                                .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    clipboard.setText(AnnotatedString(text))
                                    copied = true
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                contentDescription = strings.journalCopyLedger,
                                tint = copyTint,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                if (copied) strings.journalCopied else strings.journalCopyLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = copyTint,
                                maxLines = 1,
                            )
                        }
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    val launched = PlatformShare.shareText(strings.menuJournalRisk, text)
                                    if (!launched) {
                                        clipboard.setText(AnnotatedString(text))
                                        copied = true
                                    }
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                Icons.Rounded.Share,
                                contentDescription = strings.journalShareLedger,
                                tint = VelaColors.AccentCyan,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                strings.journalShareLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.AccentCyan,
                                maxLines = 1,
                            )
                        }
                    }
                }
                if (visibleTrades.isEmpty()) {
                    Text(
                        strings.journalEmptyHistory,
                        fontSize = 11.5.sp,
                        color = VelaColors.TextMuted,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                } else {
                    visibleTrades.forEach { tr ->
                        val isLong = !tr.side.equals("short", ignoreCase = true)
                        val sideColor = if (isLong) VelaColors.BullBright else VelaColors.BearBright
                        val pnlColor = if (tr.netPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        val reasonColor = when {
                            tr.closeReason.contains("TP", ignoreCase = true) -> VelaColors.BullBright
                            tr.closeReason.contains("SL", ignoreCase = true) -> VelaColors.BearBright
                            else -> VelaColors.TextSecondary
                        }
                        val pctSign = if (tr.returnPct >= 0.0) "+" else ""
                        val pxDec = if (tr.exitPrice >= 50.0) 2 else if (tr.exitPrice >= 5.0) 3 else 5
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        if (isLong) "LONG" else "SHORT",
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = sideColor,
                                    )
                                    Text(
                                        tr.symbol,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = VelaColors.TextPrimary,
                                    )
                                    Text(
                                        tr.closeReason,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = reasonColor,
                                    )
                                }
                                Text(
                                    "${formatSignedMoney(tr.netPnlUsd)} ($pctSign${formatPrice(tr.returnPct, 2)}%)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = pnlColor,
                                )
                            }
                            Text(
                                "${formatPrice(tr.entryPrice, pxDec)} → ${formatPrice(tr.exitPrice, pxDec)}  ·  Fee $${formatPrice(tr.feesUsd, 2)}",
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextMuted,
                            )
                        }
                    }
                }
            }
        }
    }
}

private val EquityBaselineDash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
private val EquityLineStroke = Stroke(width = 2.4f, cap = StrokeCap.Round, join = StrokeJoin.Round)

@Composable
fun PortfolioEquitySparklineCard(
    summary: PortfolioEquitySummary,
    lang: AppLang,
) {
    val lineColor = if (summary.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val statusColor = when (summary.status) {
        PortfolioRecoveryStatus.AT_PEAK -> VelaColors.BullBright
        PortfolioRecoveryStatus.RECOVERING -> VelaColors.WarnAmber
        PortfolioRecoveryStatus.UNDERWATER -> VelaColors.BearBright
        PortfolioRecoveryStatus.NO_TRADES -> VelaColors.TextMuted
    }
    val title = when (lang) {
        AppLang.TH -> "กราฟพอร์ต & ดรอว์ดาวน์"
        AppLang.EN -> "Equity & Drawdown"
        AppLang.ZH -> "净值曲线与回撤"
        AppLang.VI -> "Vốn & Sụt giảm"
        AppLang.ID -> "Ekuitas & Drawdown"
    }
    val eqPath = remember { Path() }
    val ddPath = remember { Path() }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = title,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(5.dp))
                    .background(statusColor.copy(alpha = 0.14f))
                    .padding(horizontal = 5.dp, vertical = 1.dp),
            ) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(summary.status, lang),
                    fontSize = 8.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = statusColor,
                    maxLines = 1,
                )
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            contentAlignment = Alignment.Center,
        ) {
            if (summary.normalizedPoints.size < 2) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.NO_TRADES, lang),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            } else {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val w = size.width
                    val h = size.height
                    val padX = 3f
                    val eqTop = 4f
                    val eqBottom = h * 0.70f
                    val eqH = (eqBottom - eqTop).coerceAtLeast(1f)
                    val ddTop = h * 0.74f
                    val ddH = (h - ddTop - 2f).coerceAtLeast(1f)
                    val usableW = (w - padX * 2f).coerceAtLeast(1f)
                    val pts = summary.normalizedPoints
                    val dds = summary.drawdownSeries
                    val stepX = usableW / (pts.size - 1).toFloat()

                    // Upper equity sparkline
                    eqPath.reset()
                    var peakIdx = 0
                    var peakNorm = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = eqTop + eqH * (1f - pts[i])
                        if (i == 0) eqPath.moveTo(x, y) else eqPath.lineTo(x, y)
                        if (pts[i] >= peakNorm) {
                            peakNorm = pts[i]
                            peakIdx = i
                        }
                    }
                    drawPath(
                        path = eqPath,
                        color = lineColor,
                        style = Stroke(width = 2.2f, cap = StrokeCap.Round, join = StrokeJoin.Round),
                    )
                    drawCircle(
                        color = VelaColors.WarnAmber,
                        radius = 3f,
                        center = Offset(padX + peakIdx * stepX, eqTop + eqH * (1f - peakNorm)),
                    )
                    drawCircle(
                        color = lineColor,
                        radius = 3.5f,
                        center = Offset(padX + (pts.size - 1) * stepX, eqTop + eqH * (1f - pts.last())),
                    )

                    // Lower underwater drawdown ribbon
                    if (summary.maxDrawdownUsd > 1e-6 && dds.size >= 2) {
                        ddPath.reset()
                        ddPath.moveTo(padX, ddTop)
                        for (i in dds.indices) {
                            val x = padX + i * stepX
                            val y = ddTop + ddH * dds[i]
                            ddPath.lineTo(x, y)
                        }
                        ddPath.lineTo(padX + (dds.size - 1) * stepX, ddTop)
                        ddPath.close()
                        drawPath(path = ddPath, color = VelaColors.BearBright.copy(alpha = 0.28f))
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Max DD -$${formatPrice(summary.maxDrawdownUsd, 0)} (${formatPrice(summary.maxDrawdownPct, 1)}%)",
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = if (summary.maxDrawdownUsd > 1e-6) VelaColors.BearBright else VelaColors.TextMuted,
            )
            if (summary.recoveryNeededPct > 0.01) {
                val pctStr = formatPrice(summary.recoveryNeededPct, 1)
                val recLabel = when (lang) {
                    AppLang.TH -> "+$pctStr% คืนพีค"
                    AppLang.EN -> "+$pctStr% to peak"
                    AppLang.ZH -> "+$pctStr% 回高"
                    AppLang.VI -> "+$pctStr% về đỉnh"
                    AppLang.ID -> "+$pctStr% ke puncak"
                }
                Text(
                    text = recLabel,
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.WarnAmber,
                )
            } else {
                Text(
                    text = "${summary.tradeCount}T",
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
    }
}

@Composable
fun MiniEquityCurveCard(
    curve: EquityCurveModel,
    title: String,
    emptyLabel: String,
) {
    val lineColor = if (curve.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val linePath = remember { Path() }
    val fillPath = remember { Path() }
    val fillBrush = remember(lineColor) {
        Brush.verticalGradient(
            listOf(lineColor.copy(alpha = 0.28f), lineColor.copy(alpha = 0.02f)),
        )
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                title,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                "${formatSignedMoney(curve.deltaUsd)} · ${curve.tradeCount}T",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(84.dp),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height
                val padX = 4f
                val padY = 8f
                val usableW = (w - padX * 2f).coerceAtLeast(1f)
                val usableH = (h - padY * 2f).coerceAtLeast(1f)

                val rawRange = curve.maxVal - curve.minVal
                val yFor: (Double) -> Float = { v ->
                    if (rawRange <= 1e-6) {
                        h / 2f
                    } else {
                        val norm = ((v - curve.minVal) / rawRange).toFloat().coerceIn(0f, 1f)
                        padY + usableH * (1f - norm)
                    }
                }

                val baseY = yFor(curve.startEquity)
                drawLine(
                    color = Color(0x5594A3B8),
                    start = Offset(padX, baseY),
                    end = Offset(w - padX, baseY),
                    strokeWidth = 1.2f,
                    pathEffect = EquityBaselineDash,
                )

                val pts = curve.points
                if (pts.size >= 2) {
                    val stepX = usableW / (pts.size - 1).toFloat()
                    linePath.reset()
                    fillPath.reset()

                    var peakIdx = 0
                    var peakVal = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = yFor(pts[i])
                        if (i == 0) {
                            linePath.moveTo(x, y)
                            fillPath.moveTo(x, baseY)
                            fillPath.lineTo(x, y)
                        } else {
                            linePath.lineTo(x, y)
                            fillPath.lineTo(x, y)
                        }
                        if (pts[i] >= peakVal) {
                            peakVal = pts[i]
                            peakIdx = i
                        }
                    }
                    val lastX = padX + (pts.size - 1) * stepX
                    val lastY = yFor(pts.last())
                    fillPath.lineTo(lastX, baseY)
                    fillPath.close()

                    drawPath(path = fillPath, brush = fillBrush)
                    drawPath(path = linePath, color = lineColor, style = EquityLineStroke)

                    if (peakIdx in 1 until pts.lastIndex && peakVal > curve.startEquity) {
                        val px = padX + peakIdx * stepX
                        val py = yFor(peakVal)
                        drawCircle(color = VelaColors.WarnAmber, radius = 3.5f, center = Offset(px, py))
                    }
                    drawCircle(color = lineColor, radius = 4.2f, center = Offset(lastX, lastY))
                }
            }

            if (curve.tradeCount == 0) {
                Text(
                    emptyLabel,
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                "$${formatPrice(curve.startEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
            Text(
                "Peak $${formatPrice(curve.peakEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.WarnAmber.copy(alpha = 0.85f),
            )
            Text(
                "$${formatPrice(curve.endEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }
    }
}

@Composable
fun AppUpdateDialog(
    state: TradingUiState,
    onCheckNow: () -> Unit,
    onDownloadInstall: () -> Unit,
    onInstallAgain: () -> Unit,
    onOpenReleasesPage: () -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val upd = state.appUpdate
    val rel = upd.latestRelease
    val statusColor = when (upd.status) {
        AppUpdateStatus.UPDATE_AVAILABLE, AppUpdateStatus.READY_TO_INSTALL -> VelaColors.AccentCyan
        AppUpdateStatus.UP_TO_DATE -> VelaColors.BullBright
        AppUpdateStatus.ERROR -> VelaColors.BearBright
        else -> VelaColors.TextSecondary
    }

    Dialog(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(Color(0xFF131720))
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp))
                .padding(18.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.SystemUpdate,
                        contentDescription = null,
                        tint = VelaColors.AccentCyan,
                        modifier = Modifier.size(20.dp),
                    )
                    Text(
                        text = AppUpdateHelper.rowTitle(state.lang),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                }
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(Color(0xFF1E2530))
                        .clickable { onDismiss() },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(16.dp))
                }
            }

            // Current vs Latest version summary box
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color(0xFF0E1219))
                    .border(1.dp, statusColor.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("เวอร์ชันที่ติดตั้งอยู่", "Installed Version", "当前版本", "Phiên bản hiện tại", "Versi Terpasang"),
                        fontSize = 11.5.sp,
                        color = VelaColors.TextSecondary,
                    )
                    Text(
                        text = "v${AppUpdateHelper.normalizeVersion(upd.currentVersion)} (Build ${upd.currentVersionCode})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextPrimary,
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("เวอร์ชันล่าสุดบน GitHub", "Latest GitHub Release", "GitHub 最新版本", "Bản mới nhất trên GitHub", "Rilis GitHub Terbaru"),
                        fontSize = 11.5.sp,
                        color = VelaColors.TextSecondary,
                    )
                    Text(
                        text = rel?.tagName ?: "—",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = statusColor,
                    )
                }
                if (rel?.apkName != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "APK",
                            fontSize = 11.sp,
                            color = VelaColors.TextSecondary,
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "${rel.apkName} (${AppUpdateHelper.formatBytes(rel.apkSizeBytes)})",
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                    }
                }
                Text(
                    text = AppUpdateHelper.statusSubtitle(upd, state.lang),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = statusColor,
                )
            }

            if (upd.status == AppUpdateStatus.CHECKING) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(4.dp)),
                    color = VelaColors.AccentCyan,
                    trackColor = Color(0xFF1F2733),
                )
            }

            if (upd.status == AppUpdateStatus.DOWNLOADING) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    LinearProgressIndicator(
                        progress = { upd.downloadProgress.coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                        color = VelaColors.AccentCyan,
                        trackColor = Color(0xFF1F2733),
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "${AppUpdateHelper.formatBytes(upd.downloadedBytes)} / ${AppUpdateHelper.formatBytes(upd.totalBytes)}",
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextSecondary,
                        )
                        Text(
                            text = "${(upd.downloadProgress.coerceIn(0f, 1f) * 100f).toInt()}%",
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }
            }

            if (!upd.errorMessage.isNullOrBlank() && upd.status == AppUpdateStatus.ERROR) {
                Text(
                    text = upd.errorMessage,
                    fontSize = 11.sp,
                    color = VelaColors.BearBright,
                )
            }

            if (rel != null && rel.releaseNotes.isNotBlank()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 180.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(0xFF0C1016))
                        .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                        .padding(10.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = t5("รายละเอียดเวอร์ชันนี้", "Release Notes", "更新日志", "Ghi chú phát hành", "Catatan Rilis"),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                    Text(
                        text = rel.releaseNotes,
                        fontSize = 11.5.sp,
                        lineHeight = 16.sp,
                        color = VelaColors.TextPrimary,
                    )
                }
            }

            // Primary action: Download & Install APK (disabled when already on same/newer version)
            if (AppUpdateHelper.canInstallDownloadedUpdate(upd)) {
                Button(
                    onClick = onInstallAgain,
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                ) {
                    Icon(Icons.Rounded.SystemUpdate, contentDescription = null, tint = Color(0xFF041317), modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = t5("ติดตั้ง APK ที่ดาวน์โหลดแล้ว", "Install Downloaded APK", "安装已下载的 APK", "Cài đặt APK đã tải", "Pasang APK Terunduh"),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF041317),
                    )
                }
            } else if (rel?.apkDownloadUrl != null && upd.status != AppUpdateStatus.DOWNLOADING) {
                val canDownload = AppUpdateHelper.canDownloadUpdate(upd)
                Button(
                    onClick = onDownloadInstall,
                    enabled = canDownload,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = VelaColors.AccentCyan,
                        contentColor = Color(0xFF041317),
                        disabledContainerColor = Color(0xFF171D26),
                        disabledContentColor = VelaColors.TextMuted,
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().height(44.dp),
                ) {
                    Icon(
                        imageVector = if (canDownload) Icons.Rounded.Download else Icons.Rounded.Check,
                        contentDescription = null,
                        tint = if (canDownload) Color(0xFF041317) else VelaColors.TextMuted,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (canDownload) {
                            t5("ดาวน์โหลดและติดตั้ง ${rel.tagName}", "Download & Install ${rel.tagName}", "下载并安装 ${rel.tagName}", "Tải & Cài đặt ${rel.tagName}", "Unduh & Pasang ${rel.tagName}")
                        } else {
                            t5("เป็นเวอร์ชันล่าสุดแล้ว (${rel.tagName})", "Already Up to Date (${rel.tagName})", "已是最新版本 (${rel.tagName})", "Đã là bản mới nhất (${rel.tagName})", "Sudah Versi Terbaru (${rel.tagName})")
                        },
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (canDownload) Color(0xFF041317) else VelaColors.TextMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Button(
                    onClick = onCheckNow,
                    enabled = upd.status != AppUpdateStatus.CHECKING && upd.status != AppUpdateStatus.DOWNLOADING,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A222D)),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f).height(40.dp),
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(
                        text = t5("ตรวจอัปเดต", "Check Now", "检查更新", "Kiểm tra", "Periksa"),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Button(
                    onClick = onOpenReleasesPage,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1A222D)),
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f).height(40.dp),
                ) {
                    Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(
                        text = "GitHub",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
