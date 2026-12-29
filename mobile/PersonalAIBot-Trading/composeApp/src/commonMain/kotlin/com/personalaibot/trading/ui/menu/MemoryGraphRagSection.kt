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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.personalaibot.trading.ui.screens.*

/**
 * Memory dialog Layer 4 & 5 section: sleep-cycle audit, GraphRAG relation browser
 * and relation deletion. Extracted verbatim from [FiveLayerMemoryDialog] (zero visual drift).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun GraphRagSleepSection(
    state: TradingUiState,
    onRunSleepCycle: () -> Unit,
    onDeleteGraphEdge: (Long) -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    val stats = state.memoryStats
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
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
