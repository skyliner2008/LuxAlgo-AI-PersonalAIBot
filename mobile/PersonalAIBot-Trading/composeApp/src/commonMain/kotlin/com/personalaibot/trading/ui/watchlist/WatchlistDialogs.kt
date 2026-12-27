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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*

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


@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SymbolSearchDialog(
    strings: Strings,
    searching: Boolean,
    results: List<TradingViewSearchResult>,
    existingSymbols: Set<String>,
    onQueryChange: (String) -> Unit,
    onToggleAdd: (TradingViewSearchResult) -> Unit,
    onOpen: (TradingViewSearchResult) -> Unit,
    onAddCustom: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.searchTitle, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.size(20.dp).clickable(onClick = onDismiss),
                    )
                }
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = query,
                    onValueChange = {
                        query = it
                        onQueryChange(it)
                    },
                    placeholder = { Text(strings.searchPlaceholder, fontSize = 12.sp, color = VelaColors.TextMuted) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.AccentCyan) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                // Direct Custom Add pill whenever user types a ticker
                if (query.trim().length >= 2) {
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                            .clickable {
                                onAddCustom(query.trim())
                                query = ""
                            }
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "+ ${query.trim().uppercase()} (${strings.addCustomTicker})",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.AccentCyan,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Icon(Icons.Rounded.Add, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                    }
                }

                Spacer(Modifier.height(10.dp))
                val quickSuggestions = remember(existingSymbols) {
                    WatchlistOrderHelper.availableQuickAddSuggestions(existingSymbols)
                }
                if (!searching && query.isBlank() && results.isEmpty() && quickSuggestions.isNotEmpty()) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = strings.wlQuickAddTitle,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextMuted,
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            quickSuggestions.forEach { sym ->
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(VelaColors.SurfaceElevated)
                                        .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                        .clickable { onAddCustom(sym) }
                                        .padding(horizontal = 9.dp, vertical = 5.dp),
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(12.dp))
                                    Text(
                                        text = sym.substringAfter(':'),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextPrimary,
                                    )
                                }
                            }
                        }
                    }
                }
                if (searching) {
                    Text("Searching TradingView & Binance live...", fontSize = 12.sp, color = VelaColors.AccentCyan)
                } else {
                    LazyColumn(modifier = Modifier.height(270.dp)) {
                        items(results, key = { it.symbol }) { res ->
                            val isAdded = res.symbol.uppercase() in existingSymbols
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpen(res) }
                                    .padding(vertical = 9.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text(res.symbol, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        text = res.description.ifEmpty { res.exchange } + if (res.close > 0.0) " · ${formatPrice(res.close)}" else "",
                                        fontSize = 11.sp,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                // Dedicated Add / Remove Toggle Button on EVERY search result!
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(if (isAdded) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                        .border(1.dp, if (isAdded) VelaColors.BullBright else VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                                        .clickable { onToggleAdd(res) }
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    if (isAdded) {
                                        Icon(Icons.Rounded.Check, contentDescription = null, tint = VelaColors.BullBright, modifier = Modifier.size(13.dp))
                                    }
                                    Text(
                                        text = if (isAdded) strings.addedSymbol else strings.addSymbol,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (isAdded) VelaColors.BullBright else VelaColors.AccentCyan,
                                    )
                                }
                            }
                            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.5.dp)
                        }
                    }
                }
            }
        }
    }
}
