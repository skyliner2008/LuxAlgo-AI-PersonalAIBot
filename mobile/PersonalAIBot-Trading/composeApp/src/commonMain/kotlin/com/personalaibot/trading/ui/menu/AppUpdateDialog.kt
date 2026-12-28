package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus

/**
 * Extracted from `MenuDiagnosticsDialogs.kt` (Wave 69, Cycle 408) so both
 * `MenuDiagnosticsDialogs.kt` and `AppUpdateDialog.kt` stay comfortably `< 720` lines.
 */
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
