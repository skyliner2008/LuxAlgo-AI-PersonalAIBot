package com.personalaibot.trading.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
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
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorPlacement
import com.personalaibot.trading.theme.VelaColors

private fun indicatorT5(
    lang: AppLang,
    th: String,
    en: String,
    zh: String,
    vi: String,
    id: String,
): String = when (lang) {
    AppLang.TH -> th
    AppLang.EN -> en
    AppLang.ZH -> zh
    AppLang.VI -> vi
    AppLang.ID -> id
}

/**
 * Pure row & paste-dialog composables extracted from `IndicatorLibraryDialog.kt`
 * (Wave 71, Cycle 417) so `IndicatorLibraryDialog.kt` drops comfortably `< 680` lines
 * with zero visual or behavioral changes.
 */
@Composable
internal fun IndicatorCatalogRow(
    ind: IndicatorDefinition,
    lang: AppLang,
    isActive: Boolean,
    isFav: Boolean,
    showRemovePill: Boolean,
    turnOffLabel: String,
    onToggleIndicator: (String) -> Unit,
    onToggleFavorite: (String) -> Unit,
    onDeleteCustomPine: (String) -> Unit,
) {
    val accent = Color(ind.accentHex)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(if (isActive) Color(0xFF112028) else VelaColors.SurfaceCard)
            .border(
                1.dp,
                if (isActive) accent.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                RoundedCornerShape(16.dp),
            )
            .clickable { onToggleIndicator(ind.id) }
            .padding(horizontal = 13.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .clip(CircleShape)
                .background(accent),
        )
        Spacer(Modifier.width(10.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = ind.name,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(
                            when {
                                ind.isCustomPine -> Color(0x28F59E0B)
                                ind.placement == IndicatorPlacement.OVERLAY -> Color(0x2200D69F)
                                else -> Color(0x22A78BFA)
                            },
                        )
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = when {
                            ind.isCustomPine -> "PINE"
                            ind.placement == IndicatorPlacement.OVERLAY -> "Overlay"
                            else -> "Sub-Pane"
                        },
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = when {
                            ind.isCustomPine -> Color(0xFFFBBF24)
                            ind.placement == IndicatorPlacement.OVERLAY -> VelaColors.BullBright
                            else -> Color(0xFFC4B5FD)
                        },
                    )
                }
            }
            Spacer(Modifier.height(3.dp))
            Text(
                text = ind.descriptionFor(lang),
                fontSize = 11.5.sp,
                lineHeight = 15.5.sp,
                color = VelaColors.TextSecondary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Spacer(Modifier.width(8.dp))

        Box(
            modifier = Modifier
                .size(30.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(if (isFav) Color(0x26F59E0B) else VelaColors.SurfaceElevated)
                .clickable { onToggleFavorite(ind.id) },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = if (isFav) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                contentDescription = if (isFav) {
                    indicatorT5(lang, "เลิกปักหมุด", "Unpin favorite", "取消收藏", "Bỏ ghim", "Hapus favorit")
                } else {
                    indicatorT5(lang, "ปักหมุดโปรด", "Pin favorite", "收藏", "Ghim yêu thích", "Sematkan favorit")
                },
                tint = if (isFav) Color(0xFFFBBF24) else VelaColors.TextMuted,
                modifier = Modifier.size(16.dp),
            )
        }

        Spacer(Modifier.width(6.dp))

        if (ind.isCustomPine) {
            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0x22FF5252))
                    .clickable { onDeleteCustomPine(ind.id) },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.DeleteOutline, contentDescription = null, tint = VelaColors.BearBright, modifier = Modifier.size(16.dp))
            }
            Spacer(Modifier.width(6.dp))
        }

        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(
                    when {
                        showRemovePill -> Color(0x28FF5252)
                        isActive -> accent.copy(alpha = 0.22f)
                        else -> VelaColors.SurfaceElevated
                    },
                )
                .border(
                    1.dp,
                    when {
                        showRemovePill -> VelaColors.BearBright.copy(alpha = 0.75f)
                        isActive -> accent
                        else -> VelaColors.BorderStrong
                    },
                    RoundedCornerShape(10.dp),
                )
                .padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                Icon(
                    imageVector = when {
                        showRemovePill -> Icons.Rounded.Close
                        isActive -> Icons.Rounded.Check
                        else -> Icons.Rounded.Add
                    },
                    contentDescription = null,
                    tint = when {
                        showRemovePill -> VelaColors.BearBright
                        isActive -> accent
                        else -> VelaColors.TextPrimary
                    },
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    text = when {
                        showRemovePill -> turnOffLabel
                        isActive -> indicatorT5(lang, "เปิดอยู่", "ON", "已启用", "BẬT", "AKTIF")
                        else -> indicatorT5(lang, "เพิ่ม", "Add", "添加", "Thêm", "Tambah")
                    },
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = when {
                        showRemovePill -> VelaColors.BearBright
                        isActive -> accent
                        else -> VelaColors.TextPrimary
                    },
                )
            }
        }
    }
}

@Composable
internal fun PastePineCodeDialog(
    lang: AppLang,
    onImport: (fileName: String, source: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var nameInput by remember { mutableStateOf("custom-indicator.pine") }
    var codeInput by remember {
        mutableStateOf(
            """//@version=6
indicator("My Custom EMA + RSI", overlay=true)
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
r = ta.rsi(close, 14)
plot(fast, color=color.aqua)
plot(slow, color=color.orange)""",
        )
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            border = BorderStroke(1.dp, VelaColors.BorderStrong),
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
                        text = indicatorT5(
                            lang,
                            "วางโค้ด Pine Script (v5 / v6)",
                            "Paste Pine Script (v5 / v6)",
                            "粘贴 Pine Script (v5 / v6)",
                            "Dán Pine Script (v5 / v6)",
                            "Tempel Pine Script (v5 / v6)",
                        ),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier
                            .size(20.dp)
                            .clickable(onClick = onDismiss),
                    )
                }

                OutlinedTextField(
                    value = nameInput,
                    onValueChange = { nameInput = it },
                    singleLine = true,
                    label = {
                        Text(
                            indicatorT5(lang, "ชื่อไฟล์ (.pine)", "Filename (.pine)", "文件名 (.pine)", "Tên tệp (.pine)", "Nama file (.pine)"),
                            fontSize = 11.sp,
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                )

                OutlinedTextField(
                    value = codeInput,
                    onValueChange = { codeInput = it },
                    minLines = 7,
                    maxLines = 12,
                    textStyle = TextStyle(
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                    ),
                )

                Button(
                    onClick = { onImport(nameInput.trim().ifBlank { "custom.pine" }, codeInput) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = VelaColors.AccentCyan,
                        contentColor = Color(0xFF061016),
                    ),
                ) {
                    Text(
                        text = indicatorT5(
                            lang,
                            "นำเข้าและเพิ่มลงกราฟทันที",
                            "Import & Add to Chart",
                            "导入并添加到图表",
                            "Nhập & thêm vào biểu đồ",
                            "Impor & Tambah ke Grafik",
                        ),
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}
