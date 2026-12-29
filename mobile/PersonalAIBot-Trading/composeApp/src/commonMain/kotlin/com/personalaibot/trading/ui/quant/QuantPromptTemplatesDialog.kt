package com.personalaibot.trading.ui.quant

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import com.personalaibot.trading.model.TpmGovernorSnapshot
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*

@Composable
internal fun PromptTemplatesDialog(
    lang: AppLang,
    templates: List<String>,
    tpm: TpmGovernorSnapshot = TpmGovernorSnapshot(),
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
