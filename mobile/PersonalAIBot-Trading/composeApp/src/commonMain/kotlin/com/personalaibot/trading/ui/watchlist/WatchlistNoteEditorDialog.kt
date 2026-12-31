package com.personalaibot.trading.ui.watchlist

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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.WatchlistNotesHelper
import com.personalaibot.trading.ui.screens.WatchlistSymbolNote

/**
 * Watchlist per-symbol tag & quick-note editor dialog
 * extracted from `WatchlistDialogs.kt` (Cycle 821).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WatchlistNoteEditorDialog(
    item: WatchlistItem,
    lang: AppLang,
    initial: WatchlistSymbolNote,
    onSave: (tags: List<String>, note: String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var tags by remember(initial) { mutableStateOf(initial.tags) }
    var noteText by remember(initial) { mutableStateOf(initial.note) }
    var customTag by remember { mutableStateOf("") }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(18.dp)),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${item.displayTitle} · ${WatchlistNotesHelper.editNoteCd(lang)}",
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    text = t5(
                        "แท็กแผนเทรด (สูงสุด 4)",
                        "Setup tags (max 4)",
                        "策略标签（最多 4 个）",
                        "Thẻ chiến lược (tối đa 4)",
                        "Tag setup (maks 4)",
                    ),
                    fontSize = 11.sp,
                    color = VelaColors.TextMuted,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    WatchlistNotesHelper.PRESET_TAGS.forEach { preset ->
                        val active = tags.any { it.equals(preset, ignoreCase = true) }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.22f) else VelaColors.SurfaceElevated)
                                .border(
                                    0.8.dp,
                                    if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                    RoundedCornerShape(8.dp),
                                )
                                .clickable { tags = WatchlistNotesHelper.toggleTag(tags, preset) }
                                .padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = "#$preset",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                            )
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = customTag,
                        onValueChange = { if (it.length <= WatchlistNotesHelper.MAX_TAG_LEN) customTag = it },
                        singleLine = true,
                        placeholder = {
                            Text(
                                t5("เพิ่มแท็กเอง...", "Custom tag...", "自定义标签...", "Thẻ tùy chỉnh...", "Tag kustom..."),
                                fontSize = 12.sp,
                                color = VelaColors.TextMuted,
                            )
                        },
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
                            .background(VelaColors.AccentCyan.copy(alpha = 0.18f))
                            .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                            .clickable {
                                val next = WatchlistNotesHelper.toggleTag(tags, customTag)
                                tags = next
                                customTag = ""
                            }
                            .padding(horizontal = 12.dp, vertical = 14.dp),
                    ) {
                        Text(
                            text = t5("เพิ่ม", "Add", "添加", "Thêm", "Tambah"),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }
                OutlinedTextField(
                    value = noteText,
                    onValueChange = { if (it.length <= WatchlistNotesHelper.MAX_NOTE_LEN) noteText = it },
                    label = {
                        Text(
                            t5("โน้ตสั้น (${noteText.length}/120)", "Quick note (${noteText.length}/120)", "备注 (${noteText.length}/120)", "Ghi chú (${noteText.length}/120)", "Catatan (${noteText.length}/120)"),
                            fontSize = 11.5.sp,
                        )
                    },
                    maxLines = 3,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.WarnAmber,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("ล้าง", "Clear", "清空", "Xóa", "Hapus"),
                        fontSize = 12.sp,
                        color = VelaColors.BearBright,
                        modifier = Modifier
                            .clickable {
                                tags = emptyList()
                                noteText = ""
                            }
                            .padding(vertical = 6.dp, horizontal = 4.dp),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable(onClick = onDismiss)
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = t5("ยกเลิก", "Cancel", "取消", "Hủy", "Batal"),
                                fontSize = 12.sp,
                                color = VelaColors.TextSecondary,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.BullBright)
                                .clickable { onSave(tags, noteText) }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = t5("บันทึก", "Save", "保存", "Lưu", "Simpan"),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF04130B),
                            )
                        }
                    }
                }
            }
        }
    }
}
