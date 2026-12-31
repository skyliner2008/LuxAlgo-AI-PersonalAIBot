package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import com.personalaibot.trading.memory.MemorySearchHit
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors

/**
 * Layer 3 Semantic / Keyword Recall search & archival fact curation section extracted from
 * `MemoryAndPersonaDialogs.kt` (Wave 130, Cycle 716) to keep both modules cleanly below 360 lines.
 */
@Composable
internal fun ArchivalMemoryCurationSection(
    state: TradingUiState,
    onSearchMemory: (String) -> Unit,
    onDeleteFact: (Long) -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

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
                MemorySearchHit(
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
}
