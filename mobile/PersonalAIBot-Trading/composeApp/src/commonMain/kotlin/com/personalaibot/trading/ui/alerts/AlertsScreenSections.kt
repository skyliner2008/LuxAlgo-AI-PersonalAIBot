package com.personalaibot.trading.ui.alerts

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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors

@Composable
fun AlertsHeaderBar(
    hasAlerts: Boolean,
    strings: Strings,
    onCopyAlerts: () -> Unit,
    onShareCsv: () -> Unit,
    onCreateClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = strings.alertsTitle,
            fontSize = 28.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.TextPrimary,
        )
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (hasAlerts) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                        .clickable(onClick = onCopyAlerts),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Rounded.ContentCopy,
                        contentDescription = strings.alertsExportCopy,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                        .clickable(onClick = onShareCsv),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Rounded.Share,
                        contentDescription = strings.alertsExportShare,
                        tint = VelaColors.AccentCyan,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(VelaColors.SurfaceElevated)
                    .border(1.dp, VelaColors.BorderSubtle, CircleShape)
                    .clickable(onClick = onCreateClick),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.Add, contentDescription = strings.alertsNewBtn, tint = VelaColors.TextPrimary)
            }
        }
    }
}

@Composable
fun AlertsCounterAndActionsRow(
    activeCount: Int,
    triggeredCount: Int,
    pausedCount: Int,
    limitTpmK: Int,
    pulseIntervalSec: Int,
    lang: AppLang,
    strings: Strings,
    onPauseAllActive: () -> Unit,
    onResumeAllPaused: () -> Unit,
    onClearTriggeredClick: () -> Unit,
    onCreateClick: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(
                text = "${strings.alertsTabActive}: $activeCount  ·  ${strings.alertsTabTriggered}: $triggeredCount",
                fontSize = 14.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.Medium,
                color = VelaColors.TextPrimary,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Gemini Live Free-Tier: ${limitTpmK}K TPM · Pulse ${pulseIntervalSec}s",
                fontSize = 12.sp,
                color = VelaColors.TextSecondary,
            )
            if (triggeredCount > 0 || activeCount > 0 || pausedCount > 0) {
                Spacer(Modifier.height(6.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (activeCount > 0) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.8.dp, VelaColors.WarnAmber.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                                .clickable(onClick = onPauseAllActive)
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                        ) {
                            Text(
                                text = when (lang) {
                                    AppLang.TH -> "พักทั้งหมด ($activeCount)"
                                    AppLang.EN -> "Pause All ($activeCount)"
                                    AppLang.ZH -> "全部暂停 ($activeCount)"
                                    AppLang.VI -> "Tạm dừng ($activeCount)"
                                    AppLang.ID -> "Jeda ($activeCount)"
                                },
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.WarnAmber,
                            )
                        }
                    } else if (pausedCount > 0) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.BullPillBg)
                                .border(0.8.dp, VelaColors.BullBright.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                                .clickable(onClick = onResumeAllPaused)
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                        ) {
                            Text(
                                text = when (lang) {
                                    AppLang.TH -> "เปิดทั้งหมด ($pausedCount)"
                                    AppLang.EN -> "Resume All ($pausedCount)"
                                    AppLang.ZH -> "全部恢复 ($pausedCount)"
                                    AppLang.VI -> "Bật lại ($pausedCount)"
                                    AppLang.ID -> "Lanjutkan ($pausedCount)"
                                },
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.BullBright,
                            )
                        }
                    }
                    if (triggeredCount > 0) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(14.dp))
                                .background(VelaColors.BearPillBg)
                                .border(0.8.dp, VelaColors.BearRed.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                                .clickable(onClick = onClearTriggeredClick)
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text(
                                text = "${strings.alertsClearTriggered} ($triggeredCount)",
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.BearBright,
                            )
                        }
                    }
                }
            }
        }
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(22.dp))
                .background(Color.White)
                .clickable(onClick = onCreateClick)
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            Text(
                text = strings.alertsNewBtn,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF0B0E12),
            )
        }
    }
}

@Composable
fun AlertsSearchEmptyCard(
    lang: AppLang,
    onClearSearch: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(14.dp))
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = when (lang) {
                AppLang.TH -> "ไม่พบแจ้งเตือนที่ตรงกับคำค้นหา"
                AppLang.EN -> "No alerts match this search."
                AppLang.ZH -> "未找到匹配的提醒。"
                AppLang.VI -> "Không tìm thấy cảnh báo phù hợp."
                AppLang.ID -> "Tidak ada alert yang cocok."
            },
            fontSize = 12.5.sp,
            color = VelaColors.TextSecondary,
        )
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                .clickable(onClick = onClearSearch)
                .padding(horizontal = 12.dp, vertical = 5.dp),
        ) {
            Text(
                text = when (lang) {
                    AppLang.TH -> "ล้างคำค้น"
                    AppLang.EN -> "Clear Search"
                    AppLang.ZH -> "清除搜索"
                    AppLang.VI -> "Xóa tìm kiếm"
                    AppLang.ID -> "Hapus Pencarian"
                },
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.AccentCyan,
            )
        }
    }
}
