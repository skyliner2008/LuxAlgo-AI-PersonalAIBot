package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Refresh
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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.ChartAlertOverlayHelper
import com.personalaibot.trading.ui.screens.AlertLadderHelper
import com.personalaibot.trading.ui.screens.AlertLadderLevel

/**
 * Chart quick-alert creation & S/R alert ladder dialog extracted from `ChartDialogs.kt`.
 */
@Composable
fun QuickAlertFromChartDialog(
    displaySymbol: String,
    currentPrice: Double,
    initialTargetPrice: Double,
    decimals: Int,
    lang: AppLang = AppLang.EN,
    strings: Strings,
    existingAlerts: List<PriceAlertItem> = emptyList(),
    onRearmAlert: (String) -> Unit = {},
    onDeleteAlert: (String) -> Unit = {},
    onCreate: (condition: String, targetPrice: Double, note: String) -> Unit,
    onCreateLadder: (levels: List<AlertLadderLevel>, skippedCount: Int) -> Unit = { _, _ -> },
    onDismiss: () -> Unit,
) {
    var condition by remember(initialTargetPrice, currentPrice) {
        mutableStateOf(ChartAlertOverlayHelper.suggestedCondition(initialTargetPrice, currentPrice))
    }
    var targetText by remember(initialTargetPrice) {
        mutableStateOf(formatPrice(initialTargetPrice, decimals).replace(",", ""))
    }
    var noteText by remember { mutableStateOf("") }
    val parsedTarget = targetText.trim().replace(",", "").toDoubleOrNull()
    val validTarget = parsedTarget != null && parsedTarget.isFinite() && parsedTarget > 0.0
    val ladderPlan = remember(displaySymbol, currentPrice, existingAlerts, decimals) {
        AlertLadderHelper.buildLadderPlan(
            symbol = displaySymbol,
            currentPrice = currentPrice,
            existingAlerts = existingAlerts,
            decimals = decimals,
        )
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.WarnAmber.copy(alpha = 0.55f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${strings.chartQuickAlertTitle} · $displaySymbol",
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Spacer(Modifier.height(10.dp))
                // Condition toggle (ABOVE / BELOW)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "ABOVE" to strings.chartAlertAbove,
                        "BELOW" to strings.chartAlertBelow,
                    ).forEach { (id, lbl) ->
                        val selected = condition == id
                        val accent = if (id == "ABOVE") VelaColors.WarnAmber else VelaColors.AccentCyan
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (selected) accent.copy(alpha = 0.22f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (selected) accent else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { condition = id }
                                .padding(vertical = 9.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = lbl,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (selected) accent else VelaColors.TextSecondary,
                            )
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                // One-tap percentage offset preset chips
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(-0.02 to "-2%", -0.005 to "-0.5%", 0.005 to "+0.5%", 0.02 to "+2%").forEach { (pct, label) ->
                        val px = currentPrice * (1.0 + pct)
                        val chipColor = if (pct >= 0.0) VelaColors.WarnAmber else VelaColors.AccentCyan
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.8.dp, chipColor.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                .clickable {
                                    targetText = formatPrice(px, decimals).replace(",", "")
                                    condition = if (pct >= 0.0) "ABOVE" else "BELOW"
                                }
                                .padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = chipColor)
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = targetText,
                    onValueChange = { targetText = it },
                    label = { Text(strings.alertsTargetPrice, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.WarnAmber,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = noteText,
                    onValueChange = { noteText = it },
                    label = { Text(strings.chartAlertNoteHint, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(14.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = onDismiss,
                        colors = ButtonDefaults.buttonColors(containerColor = VelaColors.SurfaceElevated),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(strings.alertsCancel, color = VelaColors.TextSecondary, fontWeight = FontWeight.SemiBold)
                    }
                    Button(
                        onClick = {
                            val target = parsedTarget ?: return@Button
                            val defaultNote = if (condition == "ABOVE") "$displaySymbol >= ${formatPrice(target, decimals)}" else "$displaySymbol <= ${formatPrice(target, decimals)}"
                            onCreate(condition, target, noteText.trim().ifEmpty { defaultNote })
                        },
                        enabled = validTarget,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (condition == "ABOVE") VelaColors.WarnAmber else VelaColors.AccentCyan,
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1.3f),
                    ) {
                        Text(strings.alertsCreate, color = Color(0xFF0A0D14), fontWeight = FontWeight.Bold)
                    }
                }
                Spacer(Modifier.height(12.dp))
                HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = when (lang) {
                            AppLang.TH -> "บันไดแนวรับ-ต้าน (-2% / -1% / +1% / +2%)"
                            AppLang.EN -> "S/R Alert Ladder (-2% / -1% / +1% / +2%)"
                            AppLang.ZH -> "支撑/阻力阶梯 (-2% / -1% / +1% / +2%)"
                            AppLang.VI -> "Bậc thang S/R (-2% / -1% / +1% / +2%)"
                            AppLang.ID -> "Tangga Alert S/R (-2% / -1% / +1% / +2%)"
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (ladderPlan.skippedCount > 0) {
                        Text(
                            text = when (lang) {
                                AppLang.TH -> "ซ้ำ ${ladderPlan.skippedCount}"
                                AppLang.EN -> "${ladderPlan.skippedCount} dup"
                                AppLang.ZH -> "重复 ${ladderPlan.skippedCount}"
                                AppLang.VI -> "trùng ${ladderPlan.skippedCount}"
                                AppLang.ID -> "dup ${ladderPlan.skippedCount}"
                            },
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.WarnAmber,
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
                if (ladderPlan.levelsToAdd.isNotEmpty()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        ladderPlan.levelsToAdd.forEach { lv ->
                            val chipColor = if (lv.condition == "ABOVE") VelaColors.WarnAmber else VelaColors.AccentCyan
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(7.dp))
                                    .background(chipColor.copy(alpha = 0.12f))
                                    .border(0.7.dp, chipColor.copy(alpha = 0.4f), RoundedCornerShape(7.dp))
                                    .padding(horizontal = 7.dp, vertical = 4.dp),
                            ) {
                                Text(
                                    text = "${lv.label} ${formatPrice(lv.targetPrice, decimals)}",
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = chipColor,
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(7.dp))
                }
                Button(
                    onClick = { onCreateLadder(ladderPlan.levelsToAdd, ladderPlan.skippedCount) },
                    enabled = ladderPlan.levelsToAdd.isNotEmpty(),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = VelaColors.BullPillBg,
                        disabledContainerColor = VelaColors.SurfaceElevated,
                    ),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = if (ladderPlan.levelsToAdd.isNotEmpty()) {
                            val n = ladderPlan.levelsToAdd.size
                            when (lang) {
                                AppLang.TH -> "+ เพิ่มบันได S/R ($n ระดับ)"
                                AppLang.EN -> "+ Add S/R Ladder ($n)"
                                AppLang.ZH -> "+ 添加 S/R 阶梯 ($n)"
                                AppLang.VI -> "+ Thêm bậc thang S/R ($n)"
                                AppLang.ID -> "+ Tambah Tangga S/R ($n)"
                            }
                        } else {
                            when (lang) {
                                AppLang.TH -> "มีระดับ S/R ครบแล้ว"
                                AppLang.EN -> "All S/R Levels Active"
                                AppLang.ZH -> "S/R 档位已全部启用"
                                AppLang.VI -> "Đã bật đủ mức S/R"
                                AppLang.ID -> "Semua Level S/R Aktif"
                            }
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (ladderPlan.levelsToAdd.isNotEmpty()) VelaColors.BullBright else VelaColors.TextMuted,
                    )
                }
                if (existingAlerts.isNotEmpty()) {
                    Spacer(Modifier.height(14.dp))
                    HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = "${strings.chartExistingAlerts} (${existingAlerts.size})",
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextSecondary,
                    )
                    Spacer(Modifier.height(6.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        existingAlerts.take(5).forEach { al ->
                            val alDec = if (al.targetPrice < 10.0) 5 else 2
                            val badgeColor = when {
                                al.triggered -> VelaColors.WarnAmber
                                !al.active -> VelaColors.TextMuted
                                al.condition.equals("ABOVE", ignoreCase = true) -> VelaColors.BullBright
                                else -> VelaColors.BearBright
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                    .padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = "${al.condition.uppercase()} ${formatPrice(al.targetPrice, alDec)}",
                                    fontSize = 11.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = badgeColor,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    if (al.triggered || !al.active) {
                                        Box(
                                            modifier = Modifier
                                                .size(26.dp)
                                                .clip(RoundedCornerShape(7.dp))
                                                .background(VelaColors.BullPillBg)
                                                .clickable { onRearmAlert(al.id) },
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Refresh,
                                                contentDescription = strings.alertsRearmBtn,
                                                tint = VelaColors.BullBright,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    }
                                    Box(
                                        modifier = Modifier
                                            .size(26.dp)
                                            .clip(RoundedCornerShape(7.dp))
                                            .background(VelaColors.BearPillBg)
                                            .clickable { onDeleteAlert(al.id) },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.DeleteOutline,
                                            contentDescription = strings.removeSymbol,
                                            tint = VelaColors.BearBright,
                                            modifier = Modifier.size(14.dp),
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
}
