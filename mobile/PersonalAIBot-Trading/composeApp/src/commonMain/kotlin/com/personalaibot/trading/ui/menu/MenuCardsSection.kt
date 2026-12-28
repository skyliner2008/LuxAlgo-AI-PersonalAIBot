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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Face
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.MemoryHealthTier
import com.personalaibot.trading.ui.screens.MenuMemoryHealthHelper
import com.personalaibot.trading.ui.screens.MobileDiagnosticsHelper
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MenuLibraryCard(
    state: TradingUiState,
    strings: Strings,
    onOpenCategory: (IndicatorCategory?) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = strings.menuLibrarySection,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 1.2.sp,
            color = VelaColors.TextSecondary,
            modifier = Modifier.padding(horizontal = 4.dp),
        )
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0xFF10222C), Color(0xFF121822)),
                    ),
                )
                .border(1.4.dp, VelaColors.LibraryGlowBrush, RoundedCornerShape(22.dp))
                .clickable { onOpenCategory(null) }
                .padding(18.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFF223442)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.AutoStories, contentDescription = null, tint = Color(0xFFDCEBFF), modifier = Modifier.size(24.dp))
                }
                Spacer(Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(strings.menuLibraryTitle, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.AccentCyan.copy(alpha = 0.18f))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = "${IndicatorEngine.catalog.size + state.customPineScripts.size}",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.AccentCyan,
                            )
                        }
                    }
                    Spacer(Modifier.height(3.dp))
                    Text(
                        text = "${strings.menuLibraryDesc} · ${state.activeIndicatorIds.size} ON",
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = VelaColors.TextSecondary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.AccentCyan)
            }

            Spacer(Modifier.height(14.dp))

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf(
                    strings.menuChipTrend to IndicatorCategory.TREND,
                    strings.menuChipMomentum to IndicatorCategory.MOMENTUM,
                    strings.menuChipVolume to IndicatorCategory.VOLUME,
                    strings.menuChipSmc to IndicatorCategory.SMC,
                    ".pine" to IndicatorCategory.PINE,
                ).forEach { (chip, cat) ->
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(18.dp))
                            .background(if (cat == IndicatorCategory.PINE) Color(0xFF142A36) else Color(0xFF1E2630))
                            .border(
                                1.dp,
                                if (cat == IndicatorCategory.PINE) VelaColors.AccentCyan.copy(alpha = 0.55f) else Color(0xFF2B3543),
                                RoundedCornerShape(18.dp),
                            )
                            .clickable { onOpenCategory(cat) }
                            .padding(horizontal = 13.dp, vertical = 7.dp),
                    ) {
                        Text(
                            text = if (cat == IndicatorCategory.PINE) "+ .pine (${state.customPineScripts.size})" else chip,
                            fontSize = 13.sp,
                            color = if (cat == IndicatorCategory.PINE) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            fontWeight = if (cat == IndicatorCategory.PINE) FontWeight.SemiBold else FontWeight.Normal,
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun MenuGeneralSettingsCard(
    state: TradingUiState,
    strings: Strings,
    onOpenPersona: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenMemory: () -> Unit,
    onOpenAlerts: () -> Unit,
    onOpenDiagnostics: () -> Unit,
    onOpenUpdate: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = strings.menuGeneralSection,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
            color = VelaColors.TextSecondary,
            modifier = Modifier.padding(horizontal = 4.dp),
        )
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(VelaColors.SurfaceCard)
                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp)),
        ) {
            val p = state.aiPersona
            val pGender = when (p.gender) {
                "female" -> strings.personaGenderFemale
                "neutral" -> strings.personaGenderNeutral
                else -> strings.personaGenderMale
            }
            val pEnd = when (p.politeness) {
                "kha" -> strings.personaEndingKha
                "casual" -> strings.personaEndingCasual
                else -> strings.personaEndingKhrap
            }
            val pLang = if (p.aiLanguage == "auto") "${strings.personaAiLangAuto} (${state.lang.flag})" else AppLang.fromCode(p.aiLanguage).displayWithFlag
            MenuNavRow(
                icon = Icons.Outlined.Face,
                title = strings.menuPersonaTitle,
                subtitle = "${p.agentName} · 🔊 ${p.voiceName} · $pGender ($pEnd) · $pLang",
                onClick = onOpenPersona,
            )
            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
            MenuNavRow(
                icon = Icons.Outlined.Settings,
                title = strings.menuSettings,
                subtitle = "${if (state.liveSession.hasApiKey) "Auto Free-Tier Router" else strings.localQuantBadge} · ${state.lang.displayWithFlag}",
                onClick = onOpenSettings,
            )
            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
            MenuNavRow(
                icon = Icons.Outlined.Memory,
                title = strings.menuMemoryTitle,
                subtitle = "L2:${state.memoryStats.workingCount} · L3:${state.memoryStats.archivalCount} · Graph:${state.memoryStats.graphNodesCount} · ${if (state.onnxLoaded) "Gemma2 Q4 768d" else state.memoryStats.activeVectorSpace}",
                onClick = onOpenMemory,
            )
            val memHealth = remember(state.memoryStats, state.onnxLoaded) {
                MenuMemoryHealthHelper.evaluate(
                    stats = state.memoryStats,
                    onnxLoaded = state.onnxLoaded,
                    nowMs = currentTimeMillis(),
                )
            }
            val memColor = when (memHealth.tier) {
                MemoryHealthTier.READY -> VelaColors.BullBright
                MemoryHealthTier.PARTIAL -> VelaColors.WarnAmber
                MemoryHealthTier.OFFLINE -> VelaColors.WarnAmber
                MemoryHealthTier.EMPTY -> VelaColors.TextSecondary
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onOpenMemory)
                    .padding(start = 52.dp, end = 16.dp, bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(memColor.copy(alpha = 0.14f))
                        .border(0.6.dp, memColor.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = MenuMemoryHealthHelper.badgeText(memHealth.tier, state.lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = memColor,
                        maxLines = 1,
                    )
                }
                Text(
                    text = MenuMemoryHealthHelper.pillText(memHealth, state.lang),
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (memHealth.isSleepStale) VelaColors.WarnAmber else VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
            MenuNavRow(
                icon = Icons.Outlined.Notifications,
                title = strings.menuAlertsSafety,
                subtitle = if (state.killSwitchOn) "KILL SWITCH ACTIVE" else "On-Device Risk Gate Armed",
                onClick = onOpenAlerts,
            )
            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
            val diagPreview = remember(
                state.killSwitchOn,
                state.liveSession.hasApiKey,
                state.liveSession.tpm.usedTpm,
                state.liveSession.tpm.limitTpm,
                state.onnxLoaded,
                state.memoryStats,
                state.watchlist.size,
                state.alerts.size,
                state.positions.size,
            ) { MobileDiagnosticsHelper.summarize(state) }
            MenuNavRow(
                icon = Icons.Outlined.Info,
                title = when (state.lang) {
                    AppLang.TH -> "ตรวจสุขภาพระบบและพื้นที่จัดเก็บ"
                    AppLang.EN -> "System Health & Storage"
                    AppLang.ZH -> "系统健康与存储诊断"
                    AppLang.VI -> "Sức khỏe hệ thống & Lưu trữ"
                    AppLang.ID -> "Kesehatan Sistem & Penyimpanan"
                },
                subtitle = "${diagPreview.okChecks}/${diagPreview.totalChecks} OK · ${diagPreview.onnxLabel} · ${diagPreview.apiKeyMasked}",
                onClick = onOpenDiagnostics,
            )
            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
            val upd = state.appUpdate
            val updBadge = AppUpdateHelper.badgeLabel(upd, state.lang)
            val updBadgeColor = when (upd.status) {
                AppUpdateStatus.UPDATE_AVAILABLE, AppUpdateStatus.READY_TO_INSTALL -> VelaColors.AccentCyan
                AppUpdateStatus.UP_TO_DATE -> VelaColors.BullBright
                else -> VelaColors.TextSecondary
            }
            MenuNavRow(
                icon = Icons.Rounded.SystemUpdate,
                title = AppUpdateHelper.rowTitle(state.lang),
                subtitle = AppUpdateHelper.statusSubtitle(upd, state.lang),
                onClick = onOpenUpdate,
            )
            if (updBadge != null || upd.status == AppUpdateStatus.DOWNLOADING) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(onClick = onOpenUpdate)
                        .padding(start = 52.dp, end = 16.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (updBadge != null) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(updBadgeColor.copy(alpha = 0.16f))
                                .border(0.7.dp, updBadgeColor.copy(alpha = 0.55f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = updBadge,
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = updBadgeColor,
                                maxLines = 1,
                            )
                        }
                    }
                    Text(
                        text = if (upd.status == AppUpdateStatus.DOWNLOADING) {
                            "${AppUpdateHelper.formatBytes(upd.downloadedBytes)} / ${AppUpdateHelper.formatBytes(upd.totalBytes)}"
                        } else {
                            "GitHub: ${AppUpdateHelper.GITHUB_OWNER}/${AppUpdateHelper.GITHUB_REPO}"
                        },
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
