package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Face
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateStatus
import com.personalaibot.trading.theme.VelaColors
import kotlinx.coroutines.delay
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.components.IndicatorLibraryDialog
import com.personalaibot.trading.ui.menu.*
import com.personalaibot.trading.voice.GeminiLiveSpeechReader

/**
 * Screen 5: Standalone Menu (เมนู) — 100% On-Device (ZERO PC server settings!):
 *  - Profile card ("PersonalAIBot-Trading" + STANDALONE badge)
 *  - Paper Portfolio (with Close Position button) & Journal Edge Score / Prop Risk Gate
 *  - Glowing cyan "The LuxAlgo Library" card
 *  - On-Device Settings: Language (ไทย | EN), Direct Gemini Live Model (`gemini-live-1` / `gemini-4-live`),
 *    Direct GEMINI_API_KEY, Free-Tier 65,000 TPM Cap, Paper Reset, and Master Kill Switch!
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MenuScreen(
    state: TradingUiState,
    strings: Strings,
    openSettingsInitially: Boolean = false,
    openPersonaInitially: Boolean = false,
    onConsumedOpenPersona: () -> Unit = {},
    onSaveSettings: (liveModel: String, tpmCap: Int, apiKey: String) -> Unit,
    onTestGeminiKey: (liveModel: String, apiKeyInput: String, onResult: (Boolean, String) -> Unit) -> Unit = { _, _, _ -> },
    onSavePersona: (AiPersonaConfig) -> Unit = {},
    onPreviewPersonaVoice: (AiPersonaConfig) -> Unit = {},
    onSaveCoreIdentity: (userName: String, agentName: String, tradingStyle: String, riskRule: String) -> Unit = { _, _, _, _ -> },
    onArchiveFact: (String) -> Unit = {},
    onSearchMemory: (String) -> Unit = {},
    onDeleteFact: (Long) -> Unit = {},
    onDeleteGraphEdge: (Long) -> Unit = {},
    onDownloadOnnx: () -> Unit = {},
    onDeleteOnnx: () -> Unit = {},
    onReembedMemory: () -> Unit = {},
    onRunSleepCycle: () -> Unit = {},
    onResetPortfolio: () -> Unit,
    onClosePosition: (String) -> Unit,
    onSelectLang: (AppLang) -> Unit,
    onToggleKillSwitch: () -> Unit,
    onToggleIndicator: (String) -> Unit = {},
    onClearIndicators: () -> Unit = {},
    onPickPineFile: () -> Unit = {},
    onImportPineText: (fileName: String, source: String) -> Unit = { _, _ -> },
    onDeleteCustomPine: (String) -> Unit = {},
    onCheckAppUpdate: () -> Unit = {},
    onDownloadInstallUpdate: () -> Unit = {},
    onInstallDownloadedApk: () -> Unit = {},
    onOpenReleasesPage: () -> Unit = {},
    onOpenChart: () -> Unit = {},
    onOpenAlerts: () -> Unit,
) {
    var showSettingsDialog by remember(openSettingsInitially) { mutableStateOf(openSettingsInitially) }
    var showPersonaDialog by remember { mutableStateOf(openPersonaInitially) }
    LaunchedEffect(openPersonaInitially) {
        if (openPersonaInitially) {
            showPersonaDialog = true
            onConsumedOpenPersona()
        }
    }
    var showMemoryDialog by remember { mutableStateOf(false) }
    var showPortfolioDialog by remember { mutableStateOf(false) }
    var showJournalDialog by remember { mutableStateOf(false) }
    var showDiagnosticsDialog by remember { mutableStateOf(false) }
    var showUpdateDialog by remember { mutableStateOf(false) }
    var showLibraryDialog by remember { mutableStateOf(false) }
    var libraryInitialCategory by remember { mutableStateOf<IndicatorCategory?>(null) }
    val journalStatus = remember(state.journal) { MenuJournalSummaryHelper.summarize(state.journal) }
    val riskGuardSummary = remember(state.riskHud, state.killSwitchOn, state.riskGuardrails.maxDailyLossUsd) {
        MenuRiskGuardHelper.evaluate(state.riskHud, state.killSwitchOn, state.riskGuardrails.maxDailyLossUsd)
    }
    val sessionPulse = remember(state.watchlist) {
        MenuSessionPulseHelper.summarize(state.watchlist, com.personalaibot.trading.network.currentTimeMillis())
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ObsidianBg)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = strings.menuTitle,
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
            )
            // Quick 1-Tap Language Indicator Pill (opens 5-language picker inside Settings)
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(14.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(14.dp))
                    .clickable { showSettingsDialog = true }
                    .padding(horizontal = 11.dp, vertical = 6.dp),
            ) {
                Text(
                    text = state.lang.displayWithFlag,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextPrimary,
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 18.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Card 1: Standalone Profile + Portfolio + Journal
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(22.dp)),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { showSettingsDialog = true }
                            .padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(50.dp)
                                .clip(CircleShape)
                                .background(Color(0xFF0E131B))
                                .border(1.5.dp, Color(0xFFB7C5DF), CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("P", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                        }
                        Spacer(Modifier.width(14.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = strings.appName,
                                fontSize = 15.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = strings.menuStandaloneSub,
                                fontSize = 12.sp,
                                color = VelaColors.BullBright,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(12.dp))
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                        ) {
                            Text(strings.menuFreeBadge, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                        }
                    }

                    HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)

                    MenuNavRow(
                        icon = Icons.Outlined.AccountBalanceWallet,
                        title = strings.menuExecutionBroker,
                        subtitle = "Equity $${formatPrice(state.equity, 0)} · ${state.positions.size} Open",
                        onClick = { showPortfolioDialog = true },
                    )
                    HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
                    MenuNavRow(
                        icon = Icons.Outlined.Person,
                        title = strings.menuJournalRisk,
                        subtitle = "Edge Score: ${state.journal.edgeScore?.let { formatPrice(it, 1) } ?: "—"} · Daily DD $${formatPrice(state.riskHud.dailyHeadroom, 0)}",
                        onClick = { showJournalDialog = true },
                    )
                    MenuJournalStatusStrip(
                        status = journalStatus,
                        lang = state.lang,
                        onClick = { showJournalDialog = true },
                    )
                    MenuRiskGuardStrip(
                        summary = riskGuardSummary,
                        lang = state.lang,
                        onClick = { showJournalDialog = true },
                    )
                    val wlCoverage = remember(state.watchlist, state.alerts) {
                        MenuWatchlistCoverageHelper.summarize(state.watchlist, state.alerts)
                    }
                    val alertHygiene = remember(state.alerts) {
                        MenuAlertHygieneHelper.summarize(state.alerts)
                    }
                    MenuUnifiedStatusStrip(
                        pulse = sessionPulse,
                        wlCoverage = wlCoverage,
                        alertHygiene = alertHygiene,
                        lang = state.lang,
                    )
                }
            }

            // Section 2: LIBRARY — Glowing Cyan Card ("The LuxAlgo Library")
            item {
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
                            .clickable {
                                libraryInitialCategory = null
                                showLibraryDialog = true
                            }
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
                                        .clickable {
                                            libraryInitialCategory = cat
                                            showLibraryDialog = true
                                        }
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

            // Section 3: General Settings & Safety
            item {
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
                            onClick = { showPersonaDialog = true },
                        )
                        HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
                        MenuNavRow(
                            icon = Icons.Outlined.Settings,
                            title = strings.menuSettings,
                            subtitle = "${if (state.liveSession.hasApiKey) "Auto Free-Tier Router" else strings.localQuantBadge} · ${state.lang.displayWithFlag}",
                            onClick = { showSettingsDialog = true },
                        )
                        HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.6.dp, modifier = Modifier.padding(horizontal = 16.dp))
                        MenuNavRow(
                            icon = Icons.Outlined.Memory,
                            title = strings.menuMemoryTitle,
                            subtitle = "L2:${state.memoryStats.workingCount} · L3:${state.memoryStats.archivalCount} · Graph:${state.memoryStats.graphNodesCount} · ${if (state.onnxLoaded) "Gemma2 Q4 768d" else state.memoryStats.activeVectorSpace}",
                            onClick = { showMemoryDialog = true },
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
                                .clickable { showMemoryDialog = true }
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
                            onClick = { showDiagnosticsDialog = true },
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
                            onClick = {
                                showUpdateDialog = true
                                if (upd.status == AppUpdateStatus.IDLE || upd.status == AppUpdateStatus.ERROR) {
                                    onCheckAppUpdate()
                                }
                            },
                        )
                        if (updBadge != null || upd.status == AppUpdateStatus.DOWNLOADING) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { showUpdateDialog = true }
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

            // Master Kill Switch Direct Emergency Button
            item {
                Button(
                    onClick = onToggleKillSwitch,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (state.killSwitchOn) VelaColors.BullGreen else Color(0xFF3A161D),
                    ),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) {
                    Text(
                        text = if (state.killSwitchOn) strings.killSwitchDisarm else strings.killSwitchArm,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (state.killSwitchOn) Color.White else VelaColors.BearBright,
                    )
                }
            }
        }
    }

    if (showLibraryDialog) {
        IndicatorLibraryDialog(
            lang = state.lang,
            strings = strings,
            activeIndicatorIds = state.activeIndicatorIds,
            customPineScripts = state.customPineScripts,
            initialCategory = libraryInitialCategory,
            onToggleIndicator = onToggleIndicator,
            onClearAll = onClearIndicators,
            onPickPineFile = onPickPineFile,
            onImportPineText = onImportPineText,
            onDeleteCustomPine = onDeleteCustomPine,
            onOpenChart = {
                showLibraryDialog = false
                onOpenChart()
            },
            onDismiss = { showLibraryDialog = false },
        )
    }

    if (showSettingsDialog) {
        StandaloneSettingsDialog(
            state = state,
            strings = strings,
            onSelectLang = onSelectLang,
            onResetPortfolio = onResetPortfolio,
            onTestKey = onTestGeminiKey,
            onSave = { model, tpm, key ->
                showSettingsDialog = false
                onSaveSettings(model, tpm, key)
            },
            onDismiss = { showSettingsDialog = false },
        )
    }

    if (showPersonaDialog) {
        AiPersonaDialog(
            state = state,
            strings = strings,
            onPreviewVoice = onPreviewPersonaVoice,
            onSave = { persona ->
                showPersonaDialog = false
                onSavePersona(persona)
            },
            onDismiss = { showPersonaDialog = false },
        )
    }

    if (showMemoryDialog) {
        FiveLayerMemoryDialog(
            state = state,
            onSaveIdentity = onSaveCoreIdentity,
            onArchiveFact = onArchiveFact,
            onSearchMemory = onSearchMemory,
            onDeleteFact = onDeleteFact,
            onDeleteGraphEdge = onDeleteGraphEdge,
            onDownloadOnnx = onDownloadOnnx,
            onDeleteOnnx = onDeleteOnnx,
            onReembed = onReembedMemory,
            onRunSleepCycle = onRunSleepCycle,
            onDismiss = { showMemoryDialog = false },
        )
    }

    if (showPortfolioDialog) {
        PortfolioSnapshotDialog(
            state = state,
            onClosePosition = onClosePosition,
            onDismiss = { showPortfolioDialog = false },
        )
    }

    if (showJournalDialog) {
        JournalRiskDialog(state = state, strings = strings, onDismiss = { showJournalDialog = false })
    }

    if (showDiagnosticsDialog) {
        LocalDiagnosticsDialog(
            state = state,
            onDismiss = { showDiagnosticsDialog = false },
        )
    }

    if (showUpdateDialog) {
        AppUpdateDialog(
            state = state,
            onCheckNow = onCheckAppUpdate,
            onDownloadInstall = onDownloadInstallUpdate,
            onInstallAgain = onInstallDownloadedApk,
            onOpenReleasesPage = onOpenReleasesPage,
            onDismiss = { showUpdateDialog = false },
        )
    }
}
