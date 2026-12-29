package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Search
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
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*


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

                GraphRagSleepSection(
                    state = state,
                    onRunSleepCycle = onRunSleepCycle,
                    onDeleteGraphEdge = onDeleteGraphEdge,
                )
            }
        }
    }
}

