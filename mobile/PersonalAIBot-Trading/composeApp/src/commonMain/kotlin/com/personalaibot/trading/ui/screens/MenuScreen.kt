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
                    if (sessionPulse.total > 0) {
                        MenuSessionPulseStrip(
                            pulse = sessionPulse,
                            lang = state.lang,
                        )
                    }
                    val wlCoverage = remember(state.watchlist, state.alerts) {
                        MenuWatchlistCoverageHelper.summarize(state.watchlist, state.alerts)
                    }
                    if (wlCoverage.totalSymbols > 0) {
                        val covColor = when (wlCoverage.tier) {
                            WatchlistCoverageTier.SYNCED -> VelaColors.BullBright
                            WatchlistCoverageTier.DEGRADED -> VelaColors.BearBright
                            WatchlistCoverageTier.PARTIAL -> VelaColors.WarnAmber
                            WatchlistCoverageTier.EMPTY -> VelaColors.TextSecondary
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, covColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = MenuWatchlistCoverageHelper.pillText(wlCoverage, state.lang),
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Spacer(Modifier.width(8.dp))
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(covColor.copy(alpha = 0.14f))
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = MenuWatchlistCoverageHelper.badgeText(wlCoverage.tier, state.lang),
                                    fontSize = 8.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = covColor,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                    val alertHygiene = remember(state.alerts) {
                        MenuAlertHygieneHelper.summarize(state.alerts)
                    }
                    if (alertHygiene.totalAlerts > 0) {
                        val hygColor = when (alertHygiene.tier) {
                            AlertHygieneTier.CLEAN -> VelaColors.BullBright
                            AlertHygieneTier.CLUTTERED -> VelaColors.BearBright
                            AlertHygieneTier.NEEDS_NOTES -> VelaColors.WarnAmber
                            AlertHygieneTier.EMPTY -> VelaColors.TextSecondary
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, hygColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = MenuAlertHygieneHelper.pillText(alertHygiene, state.lang),
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Spacer(Modifier.width(8.dp))
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(hygColor.copy(alpha = 0.14f))
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = MenuAlertHygieneHelper.badgeText(alertHygiene.tier, state.lang),
                                    fontSize = 8.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = hygColor,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LocalDiagnosticsDialog(
    state: TradingUiState,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val diag = remember(state) { MobileDiagnosticsHelper.summarize(state) }
    val overallColor = when (diag.overallSeverity) {
        DiagSeverity.OK -> VelaColors.BullBright
        DiagSeverity.WARN -> VelaColors.WarnAmber
        DiagSeverity.ALERT -> VelaColors.BearBright
    }
    val overallBadge = when (diag.overallSeverity) {
        DiagSeverity.OK -> t5("ปกติ", "HEALTHY", "健康", "ỔN ĐỊNH", "SEHAT")
        DiagSeverity.WARN -> t5("ตรวจสอบ", "CHECK", "留意", "KIỂM TRA", "CEK")
        DiagSeverity.ALERT -> t5("แจ้งเตือน", "ALERT", "警报", "CẢNH BÁO", "WASPADA")
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, overallColor.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = t5("สุขภาพระบบและพื้นที่จัดเก็บ", "System Health & Storage", "系统健康与存储", "Sức khỏe hệ thống", "Kesehatan Sistem"),
                            fontSize = 14.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(overallColor.copy(alpha = 0.16f))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = overallBadge,
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = overallColor,
                            )
                        }
                    }
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }

                // KPI Summary Pills
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    MemoryStatPill(
                        label = t5("เกณฑ์ผ่าน", "Checks", "通过项", "Đạt", "Lolos"),
                        value = "${diag.okChecks}/${diag.totalChecks}",
                        color = overallColor,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = "TPM",
                        value = "${diag.tpmUtilizationPct}%",
                        color = if (diag.tpmUtilizationPct >= 90) VelaColors.BearBright else if (diag.tpmUtilizationPct >= 75) VelaColors.WarnAmber else VelaColors.AccentCyan,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("ความจำ 5 ชั้น", "Memory", "记忆项", "Bộ nhớ", "Memori"),
                        value = "${diag.totalMemoryItems}",
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                }

                // TPM Progress Gauge
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = t5("โควตาโทเคนต่อนาที (TPM)", "TPM Sliding-Window Budget", "每分钟令牌预算 (TPM)", "Ngân sách TPM", "Anggaran TPM"),
                            fontSize = 11.sp,
                            color = VelaColors.TextSecondary,
                        )
                        Text(
                            text = "${diag.tpmUsed} / ${diag.tpmLimit}",
                            fontSize = 10.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                        )
                    }
                    LinearProgressIndicator(
                        progress = { (diag.tpmUtilizationPct / 100f).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                        color = if (diag.tpmUtilizationPct >= 90) VelaColors.BearBright else if (diag.tpmUtilizationPct >= 75) VelaColors.WarnAmber else VelaColors.AccentCyan,
                        trackColor = VelaColors.SurfaceElevated,
                    )
                }

                HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)

                // 6 Diagnostic Check Rows
                diag.items.forEach { row ->
                    val rowColor = when (row.severity) {
                        DiagSeverity.OK -> VelaColors.BullBright
                        DiagSeverity.WARN -> VelaColors.WarnAmber
                        DiagSeverity.ALERT -> VelaColors.BearBright
                    }
                    val rowTitle = when (row.id) {
                        "safety" -> t5("ด่านความปลอดภัย Kill Switch", "Safety Kill Switch", "安全急停开关", "Khóa an toàn", "Kill Switch")
                        "api" -> t5("คีย์ Gemini API (ซ่อนค่า)", "Gemini API Key (Masked)", "Gemini API 密钥 (脱敏)", "Khóa Gemini API (Ẩn)", "Kunci Gemini (Tersamar)")
                        "tpm" -> t5("การใช้งาน TPM Governor", "TPM Governor Load", "TPM 限流负载", "Tải TPM Governor", "Beban TPM Governor")
                        "onnx" -> t5("ตัวฝังเวกเตอร์ ONNX", "ONNX Vector Embedder", "ONNX 向量模型", "ONNX Nhúng vector", "Embedder ONNX")
                        "memory" -> t5("ฐานความจำ SQLite 5 ชั้น", "5-Layer Memory SQLite", "5层 SQLite 记忆库", "Bộ nhớ SQLite 5 lớp", "Memori SQLite 5 Lapis")
                        else -> t5("ข้อมูลบนเครื่อง", "On-Device Storage", "本地存储计数", "Lưu trữ trên máy", "Penyimpanan Lokal")
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(9.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(0.6.dp, rowColor.copy(alpha = 0.35f), RoundedCornerShape(9.dp))
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = rowTitle,
                            fontSize = 11.5.sp,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                        )
                        Text(
                            text = row.valueText,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = rowColor,
                        )
                    }
                }

                // Detailed Breakdown Chips
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    val chips = listOf(
                        "${t5("ปักหมุด", "Pinned", "置顶", "Ghim", "Semat")}: ${diag.pinnedWatchlistCount}/${diag.watchlistCount}",
                        "${t5("แจ้งเตือนยิงแล้ว", "Triggered", "已触发", "Đã khớp", "Terpicu")}: ${diag.triggeredAlertsCount}",
                        "${t5("สคริปต์ Pine", "Pine", "Pine 脚本", "Pine", "Pine")}: ${diag.customPineCount}",
                        "Embed: ${diag.embeddedCoveragePct}%",
                    )
                    chips.forEach { text ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(7.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(7.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                        ) {
                            Text(text, fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextSecondary)
                        }
                    }
                }

                // Local Storage & Preferences Footprint Audit
                val storageAudit = remember(state) { LocalStorageAuditHelper.summarize(state) }
                val storageTierColor = when (storageAudit.tier) {
                    StorageFootprintTier.LEAN -> VelaColors.BullBright
                    StorageFootprintTier.NORMAL -> VelaColors.AccentCyan
                    StorageFootprintTier.HEAVY -> VelaColors.WarnAmber
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.7.dp, storageTierColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = LocalStorageAuditHelper.headerLabel(state.lang),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = LocalStorageAuditHelper.formatBytes(storageAudit.estTotalBytes),
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            MenuJournalMiniPill(
                                text = LocalStorageAuditHelper.tierLabel(storageAudit.tier, state.lang),
                                textColor = storageTierColor,
                                borderColor = storageTierColor.copy(alpha = 0.5f),
                            )
                        }
                    }
                    storageAudit.rows.forEach { stRow ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = LocalStorageAuditHelper.rowLabel(stRow.id, state.lang),
                                fontSize = 10.sp,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = "${stRow.count} · ${LocalStorageAuditHelper.formatBytes(stRow.estBytes)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = if (stRow.id == storageAudit.heaviestId) storageTierColor else VelaColors.TextMuted,
                                maxLines = 1,
                            )
                        }
                    }
                }

                Button(
                    onClick = onDismiss,
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = t5("ปิด", "Close", "关闭", "Đóng", "Tutup"),
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0A0D14),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MenuJournalStatusStrip(
    status: MenuJournalStatus,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val wrColor = when {
        status.winRatePct == null -> VelaColors.TextMuted
        status.winRatePct >= 50.0 -> VelaColors.BullBright
        status.winRatePct < 45.0 -> VelaColors.BearBright
        else -> VelaColors.WarnAmber
    }
    val consistencyColor = when (status.consistency.status) {
        ConsistencyGateStatus.PASS -> VelaColors.BullBright
        ConsistencyGateStatus.WARN -> VelaColors.WarnAmber
        ConsistencyGateStatus.BREACH -> VelaColors.BearBright
        ConsistencyGateStatus.NO_PROFIT -> VelaColors.TextMuted
    }
    val bestDirText = MenuJournalSummaryHelper.bestDirectionLabel(status.bestDirection, lang)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.tradesLabel(status.closedTrades, lang),
                textColor = VelaColors.TextPrimary,
                borderColor = VelaColors.BorderSubtle,
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.winRateLabel(status.winRatePct),
                textColor = wrColor,
                borderColor = wrColor.copy(alpha = 0.35f),
            )
            MenuJournalMiniPill(
                text = MenuJournalSummaryHelper.consistencyPillText(status.consistency, lang),
                textColor = consistencyColor,
                borderColor = consistencyColor.copy(alpha = 0.4f),
            )
            if (bestDirText != null) {
                MenuJournalMiniPill(
                    text = bestDirText,
                    textColor = VelaColors.AccentCyan,
                    borderColor = VelaColors.AccentCyan.copy(alpha = 0.35f),
                )
            }
        }
        if (
            status.consistency.status == ConsistencyGateStatus.WARN ||
            status.consistency.status == ConsistencyGateStatus.BREACH
        ) {
            Text(
                text = AutoBotConsistencyHelper.footerHint(status.consistency, lang),
                fontSize = 11.sp,
                color = consistencyColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun MenuJournalMiniPill(
    text: String,
    textColor: Color,
    borderColor: Color,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.8.dp, borderColor, RoundedCornerShape(10.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Text(
            text = text,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = textColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun MenuRiskGuardStrip(
    summary: MenuRiskGuardSummary,
    lang: AppLang,
    onClick: () -> Unit,
) {
    val tierColor = when (summary.tier) {
        MenuRiskTier.SAFE -> VelaColors.BullBright
        MenuRiskTier.CAUTION -> VelaColors.WarnAmber
        MenuRiskTier.CRITICAL, MenuRiskTier.LOCKED -> VelaColors.BearBright
    }
    val killColor = if (summary.killSwitchOn) VelaColors.BearBright else VelaColors.AccentCyan
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 16.dp, bottom = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.tierLabel(summary.tier, lang),
            textColor = tierColor,
            borderColor = tierColor.copy(alpha = 0.45f),
        )
        MenuJournalMiniPill(
            text = MenuRiskGuardHelper.killBadgeLabel(summary.killSwitchOn, lang),
            textColor = killColor,
            borderColor = killColor.copy(alpha = 0.4f),
        )
        Spacer(Modifier.weight(1f))
        Text(
            text = MenuRiskGuardHelper.bufferLabel(summary, lang),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Monospace,
            color = tierColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun MenuSessionPulseStrip(
    pulse: MenuSessionPulse,
    lang: AppLang,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = MenuSessionPulseHelper.headerLabel(lang),
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            color = VelaColors.TextMuted,
            maxLines = 1,
        )
        Spacer(Modifier.weight(1f))
        MenuJournalMiniPill(
            text = MenuSessionPulseHelper.openPillLabel(pulse.openCount, lang),
            textColor = if (pulse.hasOpen) VelaColors.BullBright else VelaColors.TextMuted,
            borderColor = (if (pulse.hasOpen) VelaColors.BullBright else VelaColors.BorderSubtle).copy(alpha = 0.45f),
        )
        if (pulse.extendedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.extendedPillLabel(pulse.extendedCount, lang),
                textColor = VelaColors.WarnAmber,
                borderColor = VelaColors.WarnAmber.copy(alpha = 0.45f),
            )
        }
        if (pulse.closedCount > 0) {
            MenuJournalMiniPill(
                text = MenuSessionPulseHelper.closedPillLabel(pulse.closedCount, lang),
                textColor = VelaColors.TextSecondary,
                borderColor = VelaColors.BorderStrong,
            )
        }
    }
}

@Composable
private fun MenuNavRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = VelaColors.TextPrimary, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
            Text(subtitle, fontSize = 11.5.sp, color = VelaColors.TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.TextSecondary)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StandaloneSettingsDialog(
    state: TradingUiState,
    strings: Strings,
    onSelectLang: (AppLang) -> Unit,
    onResetPortfolio: () -> Unit,
    onTestKey: (String, String, (Boolean, String) -> Unit) -> Unit,
    onSave: (String, Int, String) -> Unit,
    onDismiss: () -> Unit,
) {
    var liveModel by remember { mutableStateOf(state.liveSession.model) }
    var tpmCap by remember { mutableStateOf(state.liveSession.tpm.limitTpm.toString()) }
    var apiKey by remember { mutableStateOf("") }
    var testing by remember { mutableStateOf(false) }
    var testStatus by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.menuSettings, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // 5-Language App UI Selector (🇹🇭 ไทย · 🇺🇸 English · 🇨🇳 中文 · 🇻🇳 Tiếng Việt · 🇮🇩 Bahasa Indonesia)
                Text(strings.settingsLanguage, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    AppLang.entries.forEach { l ->
                        val active = state.lang == l
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(11.dp))
                                .background(if (active) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(11.dp))
                                .clickable { onSelectLang(l) }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = l.displayWithFlag,
                                fontSize = 12.5.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                        }
                    }
                }

                // 100% Automatic Free-Tier Complexity Router (No manual model picker!)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        .padding(11.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = when (state.lang) {
                            AppLang.TH -> "โหมดจัดสรรโมเดลอัตโนมัติ (Auto Free-Tier Router)"
                            AppLang.ZH -> "自动免费层模型路由 (Auto Free-Tier Router)"
                            AppLang.VI -> "Định tuyến miễn phí tự động (Auto Free-Tier Router)"
                            AppLang.ID -> "Router Gratis Otomatis (Auto Free-Tier Router)"
                            AppLang.EN -> "Auto Free-Tier Smart Router"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                    Text(
                        text = when (state.lang) {
                            AppLang.TH ->
                                "• งานเร็ว/Pulse: 3.5/3.1-flash-lite (500/วัน) → 4-live (∞) → gemma-4 (14.4K/วัน)\n" +
                                    "• แชท/เรียลไทม์: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (ท้ายสุด)\n" +
                                    "• วิเคราะห์ลึก SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.ZH ->
                                "• 快速/Pulse: 3.5/3.1-flash-lite (500/天) → 4-live (∞) → gemma-4 (14.4K/天)\n" +
                                    "• 实时对话: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (兜底)\n" +
                                    "• 深度 SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.VI ->
                                "• Nhanh/Pulse: 3.5/3.1-flash-lite (500/ngày) → 4-live (∞) → gemma-4 (14.4K/ngày)\n" +
                                    "• Chat/Live: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (cuối)\n" +
                                    "• Phân tích sâu SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.ID ->
                                "• Cepat/Pulse: 3.5/3.1-flash-lite (500/hr) → 4-live (∞) → gemma-4 (14.4K/hr)\n" +
                                    "• Chat/Live: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (akhir)\n" +
                                    "• Analisis SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                            AppLang.EN ->
                                "• Fast/Pulse: 3.5/3.1-flash-lite (500/d) → 4-live (∞) → gemma-4 (14.4K/d)\n" +
                                    "• Live Chat: gemini-4-live (∞) → flash-lite → gemma-4 → helium → live-1 (last)\n" +
                                    "• Deep SMC/360°: helium → 4-hydrogen → flash-lite → 4-live → gemma-4 → live-1"
                        },
                        fontSize = 10.sp,
                        lineHeight = 14.5.sp,
                        color = VelaColors.TextSecondary,
                    )
                }

                OutlinedTextField(
                    value = tpmCap,
                    onValueChange = { tpmCap = it },
                    label = { Text(strings.settingsTpmCap, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = apiKey,
                    onValueChange = { apiKey = it },
                    label = { Text(strings.settingsGeminiKey, fontSize = 11.sp) },
                    placeholder = {
                        Text(
                            if (state.liveSession.hasApiKey) "•••••••• (Key saved on device)" else "AIza...",
                            fontSize = 12.sp,
                            color = VelaColors.TextMuted,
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

                // 1-Tap API Key Connection Self-Test
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                        .clickable(enabled = !testing) {
                            testing = true
                            testStatus = null
                            onTestKey(liveModel, apiKey) { ok, msg ->
                                testing = false
                                testStatus = ok to msg
                            }
                        }
                        .padding(vertical = 9.dp, horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = when {
                            testing -> "Testing Gemini Live..."
                            else -> when (state.lang) {
                                AppLang.TH -> "ทดสอบเชื่อมต่อ Gemini Live API Key"
                                AppLang.ZH -> "测试 Gemini Live API Key 连接"
                                AppLang.VI -> "Kiểm tra kết nối Gemini Live API Key"
                                AppLang.ID -> "Uji Koneksi Gemini Live API Key"
                                AppLang.EN -> "Test Gemini Live API Key"
                            }
                        },
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.AccentCyan,
                    )
                }

                testStatus?.let { (ok, msg) ->
                    Text(
                        text = msg,
                        fontSize = 11.5.sp,
                        color = if (ok) VelaColors.BullBright else VelaColors.BearBright,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                Button(
                    onClick = { onSave(liveModel, tpmCap.toIntOrNull() ?: 65000, apiKey) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(strings.settingsSave, fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .clickable {
                            onResetPortfolio()
                            onDismiss()
                        }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(strings.settingsResetSim, fontSize = 12.5.sp, color = VelaColors.TextSecondary)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AiPersonaDialog(
    state: TradingUiState,
    strings: Strings,
    onPreviewVoice: (AiPersonaConfig) -> Unit,
    onSave: (AiPersonaConfig) -> Unit,
    onDismiss: () -> Unit,
) {
    val initP = state.aiPersona
    var agentName by remember(initP) { mutableStateOf(initP.agentName) }
    var userName by remember(initP) { mutableStateOf(initP.userName) }
    var voiceName by remember(initP) { mutableStateOf(initP.voiceName) }
    var gender by remember(initP) { mutableStateOf(initP.gender) }
    var politeness by remember(initP) { mutableStateOf(initP.politeness) }
    var aiLanguage by remember(initP) { mutableStateOf(initP.aiLanguage) }
    var tradingStyle by remember(initP) { mutableStateOf(initP.tradingStyle) }
    var riskRule by remember(initP) { mutableStateOf(initP.riskRule) }

    val draftPersona = AiPersonaConfig(
        agentName = agentName.trim().ifBlank { "PersonalAIBot" },
        userName = userName.trim(),
        voiceName = voiceName,
        gender = gender,
        politeness = politeness,
        aiLanguage = aiLanguage,
        tradingStyle = tradingStyle.trim().ifBlank { "SMC / ICT 15m" },
        riskRule = riskRule.trim().ifBlank { "Max 1% risk/trade" },
    )
    val isPreviewing = state.speakingMessageId == GeminiLiveSpeechReader.PREVIEW_MSG_ID
    val isThUi = state.lang == AppLang.TH

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(22.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = strings.personaDialogTitle,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // 1. AI Name + User Name
                OutlinedTextField(
                    value = agentName,
                    onValueChange = { agentName = it },
                    label = { Text(strings.personaAiName, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = userName,
                    onValueChange = { userName = it },
                    label = { Text(strings.personaUserName, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                // 2. AI Gender Persona (Male / Female / Neutral)
                Text(strings.personaGenderTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "male" to strings.personaGenderMale,
                        "female" to strings.personaGenderFemale,
                        "neutral" to strings.personaGenderNeutral,
                    ).forEach { (id, label) ->
                        val active = gender == id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable {
                                    gender = id
                                    // Smart default pairing while still allowing full manual override below!
                                    if (id == "female" && politeness == "khrap") politeness = "kha"
                                    if (id == "male" && politeness == "kha") politeness = "khrap"
                                    if (id == "female" && voiceName in setOf("Charon", "Puck", "Orus", "Fenrir")) voiceName = "Kore"
                                    if (id == "male" && voiceName in setOf("Kore", "Aoede", "Zephyr", "Leda", "Sulafat")) voiceName = "Charon"
                                }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, fontSize = 12.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary)
                        }
                    }
                }

                // 3. Politeness / Thai Ending (ครับ / ค่ะ / กันเอง)
                Text(strings.personaEndingTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf(
                        "khrap" to strings.personaEndingKhrap,
                        "kha" to strings.personaEndingKha,
                        "casual" to strings.personaEndingCasual,
                    ).forEach { (id, label) ->
                        val active = politeness == id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.BullBright else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { politeness = id }
                                .padding(horizontal = 4.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.BullBright else VelaColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                // 4. AI Reply & Voice Language (Auto follow UI / TH / EN / ZH / VI / ID)
                Text(strings.personaAiLangTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    val langOptions = listOf("auto" to "🌐 ${strings.personaAiLangAuto}") +
                        AppLang.entries.map { it.code to it.displayWithFlag }
                    langOptions.forEach { (code, label) ->
                        val active = aiLanguage.equals(code, ignoreCase = true)
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { aiLanguage = code }
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.5.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                        }
                    }
                }

                // 5. Gemini Live AI Voice Picker + Live Preview Button!
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.personaVoiceTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.AccentCyan)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (isPreviewing) VelaColors.BearRed.copy(alpha = 0.2f) else VelaColors.AccentCyan.copy(alpha = 0.16f))
                            .border(1.dp, if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                            .clickable { onPreviewVoice(draftPersona) }
                            .padding(horizontal = 9.dp, vertical = 5.dp),
                    ) {
                        Icon(
                            imageVector = if (isPreviewing) Icons.Rounded.Stop else Icons.AutoMirrored.Rounded.VolumeUp,
                            contentDescription = "Preview Voice",
                            tint = if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = if (isPreviewing) strings.personaStopPreview else strings.personaPreviewVoice,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isPreviewing) VelaColors.BearBright else VelaColors.AccentCyan,
                        )
                    }
                }

                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    GeminiVoiceCatalog.presets.forEach { preset ->
                        val active = voiceName.equals(preset.id, ignoreCase = true)
                        val gIcon = when (preset.gender) {
                            "female" -> "♀"
                            "male" -> "♂"
                            else -> "◎"
                        }
                        Column(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.16f) else VelaColors.SurfaceElevated)
                                .border(1.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { voiceName = preset.id }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = "$gIcon ${preset.id}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                            Text(
                                text = if (isThUi) preset.styleTh else preset.styleEn,
                                fontSize = 9.5.sp,
                                color = VelaColors.TextMuted,
                            )
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // 6. Trading Style & Risk Rule (synced to Layer 1 Core Memory)
                OutlinedTextField(
                    value = tradingStyle,
                    onValueChange = { tradingStyle = it },
                    label = { Text(strings.personaTradingStyle, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = riskRule,
                    onValueChange = { riskRule = it },
                    label = { Text(strings.personaRiskRule, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                Button(
                    onClick = { onSave(draftPersona) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().height(46.dp),
                ) {
                    Text(strings.personaSaveBtn, fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FiveLayerMemoryDialog(
    state: TradingUiState,
    onSaveIdentity: (String, String, String, String) -> Unit,
    onArchiveFact: (String) -> Unit,
    onSearchMemory: (String) -> Unit,
    onDeleteFact: (Long) -> Unit,
    onDeleteGraphEdge: (Long) -> Unit,
    onDownloadOnnx: () -> Unit,
    onDeleteOnnx: () -> Unit,
    onReembed: () -> Unit,
    onRunSleepCycle: () -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    val stats = state.memoryStats
    var userName by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["user_name"] ?: "") }
    var agentName by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["agent_name"] ?: "PersonalAIBot") }
    var tradingStyle by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["trading_style"] ?: "SMC / ICT 15m") }
    var riskRule by remember(state.coreIdentity) { mutableStateOf(state.coreIdentity["risk_rule"] ?: "Max 1% risk/trade") }
    var customFact by remember { mutableStateOf("") }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t5("สมองความจำ 5 ชั้น (5-Layer Memory)", "5-Layer Memory Engine", "5 层记忆引擎 (5-Layer Memory)", "Bộ nhớ 5 lớp (5-Layer Memory)", "Mesin Memori 5 Lapis (5-Layer Memory)"),
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // Live 5-Layer Counters
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        "L1 Core: ${stats.coreCount} · L2 SQLite Working: ${stats.workingCount}",
                        fontSize = 11.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.AccentCyan,
                    )
                    Text(
                        "L3 Archival: ${stats.archivalCount} (Embedded: ${stats.embeddedCount}) · Space: ${stats.activeVectorSpace}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        "L4 GraphRAG: ${stats.graphNodesCount} nodes / ${stats.graphEdgesCount} edges · L5 Sleep: ${stats.totalSleepCycles}x",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                    )
                }

                // Layer 3: LocalOnnx (EmbeddingGemma 2 text q4, ~205 MB offline, 768d)
                Text(
                    "Layer 3 · LocalOnnx (EmbeddingGemma 2 Q4 · ~205MB · 768d)",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                Text(
                    text = state.onnxStatus,
                    fontSize = 11.sp,
                    color = if (state.onnxLoaded) VelaColors.BullBright else VelaColors.TextSecondary,
                )
                if (state.onnxDownloadProgress in 0f..0.999f) {
                    LinearProgressIndicator(
                        progress = { state.onnxDownloadProgress },
                        color = VelaColors.AccentCyan,
                        trackColor = VelaColors.SurfaceElevated,
                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = onDownloadOnnx,
                        enabled = state.onnxDownloadProgress !in 0f..0.999f,
                        colors = ButtonDefaults.buttonColors(containerColor = if (state.onnxLoaded) VelaColors.BullGreen else VelaColors.AccentCyan),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = when {
                                state.onnxDownloadProgress in 0f..0.999f -> "${(state.onnxDownloadProgress * 100).toInt()}%"
                                state.onnxLoaded -> t5("✓ พร้อมใช้งานออฟไลน์", "✓ Offline Ready", "✓ 离线就绪", "✓ Sẵn sàng ngoại tuyến", "✓ Siap Offline")
                                else -> t5("ดาวน์โหลด (~205 MB)", "Download (~205 MB)", "下载 (~205 MB)", "Tải xuống (~205 MB)", "Unduh (~205 MB)")
                            },
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF041416),
                            maxLines = 1,
                        )
                    }
                    if (state.onnxLoaded) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color(0xFF3A161D))
                                .clickable(onClick = onDeleteOnnx)
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            Text(t5("ลบ", "Del", "删除", "Xóa", "Hapus"), fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.BearBright)
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(10.dp))
                            .clickable(onClick = onReembed)
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(t5("Re-Embed Vector", "Re-Embed Vectors", "重建向量", "Tạo lại Vector", "Re-Embed Vektor"), fontSize = 11.5.sp, color = VelaColors.TextPrimary)
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                            .clickable(enabled = !state.sleepCycleRunning, onClick = onRunSleepCycle)
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            if (state.sleepCycleRunning) "Running..." else t5("รัน Sleep Cycle (L5)", "Run Sleep Cycle (L5)", "运行 Sleep Cycle (L5)", "Chạy Sleep Cycle (L5)", "Jalankan Sleep Cycle (L5)"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // Layer 1: Protected Core Identity (Settings-only — never overwritten by heuristics!)
                Text(
                    t5("Layer 1 · Core Identity (แก้ไขผ่านตั้งค่าเท่านั้น กันทับ)", "Layer 1 · Core Identity (Protected)", "Layer 1 · 核心身份 (受保护)", "Layer 1 · Danh tính cốt lõi (Được bảo vệ)", "Layer 1 · Identitas Inti (Dilindungi)"),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                OutlinedTextField(
                    value = userName,
                    onValueChange = { userName = it },
                    label = { Text(t5("ชื่อผู้ใช้ / เทรดเดอร์", "Trader Name", "交易员名称", "Tên nhà giao dịch", "Nama Trader"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = tradingStyle,
                    onValueChange = { tradingStyle = it },
                    label = { Text(t5("สไตล์เทรด (เช่น SMC 15m, Swing)", "Trading Style", "交易风格", "Phong cách giao dịch", "Gaya Trading"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = riskRule,
                    onValueChange = { riskRule = it },
                    label = { Text(t5("กฎคุมความเสี่ยง (เช่น Max 1%/ไม้)", "Risk Rule", "风控规则", "Quy tắc rủi ro", "Aturan Risiko"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = { onSaveIdentity(userName, agentName, tradingStyle, riskRule) },
                    colors = ButtonDefaults.buttonColors(containerColor = VelaColors.AccentCyan),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(t5("บันทึก Core Identity", "Save Core Identity", "保存核心身份", "Lưu danh tính cốt lõi", "Simpan Identitas Inti"), fontWeight = FontWeight.Bold, color = Color(0xFF041416))
                }

                // Quick add long-term trading lesson to Layer 3 Archival Memory
                OutlinedTextField(
                    value = customFact,
                    onValueChange = { customFact = it },
                    label = { Text(t5("เพิ่มบทเรียน/กฎเทรดลงความจำระยะยาว (L3)", "Add Long-Term Rule to Archival (L3)", "添加长期规则至档案库 (L3)", "Thêm quy tắc dài hạn vào lưu trữ (L3)", "Tambah Aturan Jangka Panjang ke Arsip (L3)"), fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = VelaColors.AccentCyan, unfocusedBorderColor = VelaColors.BorderSubtle, focusedTextColor = VelaColors.TextPrimary, unfocusedTextColor = VelaColors.TextPrimary),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (customFact.isNotBlank()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.BullPillBg)
                            .border(1.dp, VelaColors.BullGreen, RoundedCornerShape(10.dp))
                            .clickable {
                                onArchiveFact(customFact)
                                customFact = ""
                            }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(t5("+ บันทึกเข้า Archival (768d)", "+ Save to Archival (768d)", "+ 保存至档案库 (768d)", "+ Lưu vào kho lưu trữ (768d)", "+ Simpan ke Arsip (768d)"), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.BullBright)
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

                // Layer 3 Semantic / Keyword Recall Test & Fact Curation
                Text(
                    t5(
                        "ค้นหา & จัดการความจำระยะยาว (L3 Curation)",
                        "Search & Curate Archival Facts (L3)",
                        "检索与整理长期记忆 (L3)",
                        "Tìm kiếm & quản lý ký ức dài hạn (L3)",
                        "Cari & Kurasi Memori Arsip (L3)",
                    ),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = state.memorySearchQuery,
                        onValueChange = { onSearchMemory(it) },
                        placeholder = {
                            Text(
                                t5("พิมพ์คำค้น เช่น XAUUSD, SMC, risk...", "Test recall query (e.g. SMC, XAUUSD)...", "输入关键词测试召回...", "Nhập từ khóa tìm ký ức...", "Cari memori (mis. SMC, XAUUSD)..."),
                                fontSize = 11.sp,
                                color = VelaColors.TextMuted,
                            )
                        },
                        leadingIcon = {
                            Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                        },
                        trailingIcon = {
                            if (state.memorySearchQuery.isNotEmpty()) {
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = null,
                                    tint = VelaColors.TextSecondary,
                                    modifier = Modifier.size(16.dp).clickable { onSearchMemory("") },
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
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                            .border(0.8.dp, VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                            .clickable { onSearchMemory(state.memorySearchQuery) }
                            .padding(horizontal = 10.dp, vertical = 14.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            t5("ค้นหา", "Recall", "召回", "Tìm", "Cari"),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }

                val isQueryMode = state.memorySearchQuery.trim().isNotEmpty()
                val shownFacts = remember(isQueryMode, state.memorySearchResults, state.archivalFactsPreview) {
                    if (isQueryMode) {
                        state.memorySearchResults
                    } else {
                        state.archivalFactsPreview.take(12).map { row ->
                            com.personalaibot.trading.memory.MemorySearchHit(
                                id = row.id,
                                content = row.content,
                                score = row.importance.toFloat(),
                                sourceRole = row.sourceRole,
                                vectorSpace = row.embeddingModel,
                                semantic = false,
                            )
                        }
                    }
                }

                if (state.memorySearching) {
                    Text(
                        t5("กำลังค้นหาเวกเตอร์ 768d...", "Running semantic recall...", "正在检索向量...", "Đang truy hồi ngữ nghĩa...", "Menjalankan pencarian semantik..."),
                        fontSize = 11.sp,
                        color = VelaColors.AccentCyan,
                    )
                } else if (shownFacts.isEmpty()) {
                    Text(
                        text = if (isQueryMode) {
                            t5("ไม่พบความจำที่ตรงกับคำค้น", "No matching archival facts found", "未找到匹配的记忆条目", "Không tìm thấy mục ký ức phù hợp", "Tidak ada fakta arsip yang cocok")
                        } else {
                            t5("ยังไม่มีบทเรียนใน Archival Memory", "No archival facts stored yet", "档案库暂无记录", "Chưa có ký ức lưu trữ nào", "Belum ada fakta arsip tersimpan")
                        },
                        fontSize = 11.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        shownFacts.forEach { hit ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .border(0.7.dp, if (hit.semantic) VelaColors.BullBright.copy(alpha = 0.45f) else VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 6.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text(
                                        text = hit.content,
                                        fontSize = 11.sp,
                                        color = VelaColors.TextPrimary,
                                        maxLines = 3,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        val badgeLabel = when {
                                            hit.semantic -> "SEM ${(hit.score * 100).toInt()}%"
                                            isQueryMode -> "KW ${(hit.score * 100).toInt()}%"
                                            hit.vectorSpace != null -> "768d"
                                            else -> "TEXT"
                                        }
                                        val badgeColor = if (hit.semantic) VelaColors.BullBright else VelaColors.AccentCyan
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(4.dp))
                                                .background(badgeColor.copy(alpha = 0.14f))
                                                .padding(horizontal = 5.dp, vertical = 1.dp),
                                        ) {
                                            Text(badgeLabel, fontSize = 8.5.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = badgeColor)
                                        }
                                        Text(
                                            text = "#${hit.id} · ${hit.sourceRole}",
                                            fontSize = 9.sp,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.TextMuted,
                                        )
                                    }
                                }
                                Icon(
                                    imageVector = Icons.Rounded.DeleteOutline,
                                    contentDescription = t5("ลบ", "Delete", "删除", "Xóa", "Hapus"),
                                    tint = VelaColors.BearBright,
                                    modifier = Modifier
                                        .size(20.dp)
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { onDeleteFact(hit.id) }
                                        .padding(1.dp),
                                )
                            }
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)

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
    }
}

@Composable
private fun MemoryStatPill(
    label: String,
    value: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
            .padding(horizontal = 6.dp, vertical = 5.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(
            text = value,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = color,
            maxLines = 1,
        )
        Text(
            text = label,
            fontSize = 8.5.sp,
            color = VelaColors.TextMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun PortfolioSnapshotDialog(
    state: TradingUiState,
    onClosePosition: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var sortMode by remember { mutableStateOf(PortfolioSortMode.PNL) }
    val metrics = remember(state.positions, state.equity) {
        PortfolioHelper.computeMetrics(state.positions, state.equity)
    }
    val equitySummary = remember(state.journal.recentClosedTrades, state.journal.netPnl) {
        PortfolioEquityHelper.summarize(
            closedTradesNewestFirst = state.journal.recentClosedTrades,
            initialCapital = 100_000.0,
            lifetimeNetPnl = state.journal.netPnl,
        )
    }
    val sortedPositions = remember(state.positions, sortMode) {
        PortfolioHelper.sortPositions(state.positions, sortMode)
    }
    val concColor = when {
        metrics.maxConcentrationPct >= 40.0 -> VelaColors.WarnAmber
        metrics.positionCount > 0 -> VelaColors.AccentCyan
        else -> VelaColors.TextMuted
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t5(
                            "พอร์ตจำลองบนเครื่อง",
                            "On-Device Paper Portfolio",
                            "本地模拟持仓组合",
                            "Danh mục giấy cục bộ",
                            "Portofolio Paper Lokal",
                        ),
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    "${t5("ทุน", "Equity", "净值", "Vốn", "Ekuitas")}: $${formatPrice(state.equity, 2)}",
                    fontSize = 15.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Text(
                    "${t5("กำไร/ขาดทุนค้าง", "Unrealized P&L", "浮动盈亏", "Lãi/Lỗ thả nổi", "P&L Mengambang")}: ${formatSignedMoney(state.unrealizedPnl)}",
                    fontSize = 12.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (state.unrealizedPnl >= 0) VelaColors.BullBright else VelaColors.BearBright,
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    MemoryStatPill(
                        label = t5("มูลค่าถือครอง", "Exposure", "敞口", "Giá trị", "Eksposur"),
                        value = "$${formatPrice(metrics.totalNotionalUsd, 0)}",
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("บวก/ลบ", "Win / Loss", "盈 / 亏", "Lãi / Lỗ", "Win / Loss"),
                        value = "${metrics.winningCount}/${metrics.losingCount}",
                        color = if (metrics.winningCount >= metrics.losingCount) VelaColors.BullBright else VelaColors.BearBright,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = metrics.topSymbol ?: t5("สูงสุด", "Top Wt", "最大占比", "Tỷ trọng", "Bobot"),
                        value = "${formatPrice(metrics.maxConcentrationPct, 0)}%",
                        color = concColor,
                        modifier = Modifier.weight(1f),
                    )
                }
                PortfolioEquitySparklineCard(
                    summary = equitySummary,
                    lang = state.lang,
                )
                HorizontalDivider(color = VelaColors.BorderSubtle)
                if (sortedPositions.isEmpty()) {
                    Text(
                        t5(
                            "ยังไม่มีไม้ที่เปิดอยู่ กดส่งคำสั่งได้จากแท็บกราฟ",
                            "No open positions. Place a trade from the Chart tab.",
                            "暂无持仓，请在图表页下单。",
                            "Chưa có vị thế mở. Đặt lệnh từ tab Biểu đồ.",
                            "Belum ada posisi terbuka. Buka order dari tab Grafik.",
                        ),
                        fontSize = 12.sp,
                        color = VelaColors.TextSecondary,
                    )
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            t5("เรียงตาม:", "Sort:", "排序:", "Sắp xếp:", "Urut:"),
                            fontSize = 10.sp,
                            color = VelaColors.TextMuted,
                        )
                        listOf(
                            PortfolioSortMode.PNL to "P&L",
                            PortfolioSortMode.SIZE to t5("ขนาด", "Size", "规模", "Cỡ", "Ukuran"),
                            PortfolioSortMode.SYMBOL to t5("ชื่อ", "Symbol", "代码", "Mã", "Simbol"),
                        ).forEach { (mode, lbl) ->
                            val active = sortMode == mode
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                    .border(0.7.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                    .clickable { sortMode = mode }
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Text(
                                    lbl,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                )
                            }
                        }
                    }
                    sortedPositions.forEach { pos ->
                        val notional = PortfolioHelper.positionNotional(pos)
                        val pxDec = if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 50.0) 2
                        else if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 5.0) 3
                        else 5
                        val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        val pctSign = if (pos.unrealizedPnlPct >= 0.0) "+" else ""
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    "${pos.side.uppercase()} ${pos.symbol} · $${formatPrice(notional, 0)}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    "${formatSignedMoney(pos.unrealizedPnl)} ($pctSign${formatPrice(pos.unrealizedPnlPct, 2)}%)",
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = pnlColor,
                                )
                                if (pos.averageEntryPrice > 0.0) {
                                    Text(
                                        "${formatPrice(pos.averageEntryPrice, pxDec)} → ${formatPrice(if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice, pxDec)}",
                                        fontSize = 9.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextMuted,
                                    )
                                }
                            }
                            if (pos.id.isNotBlank()) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(VelaColors.BearPillBg)
                                        .border(0.6.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                                        .clickable { onClosePosition(pos.id) }
                                        .padding(horizontal = 10.dp, vertical = 5.dp),
                                ) {
                                    Text(
                                        t5("ปิด", "Close", "平仓", "Đóng", "Tutup"),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = VelaColors.BearBright,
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

@Composable
private fun JournalRiskDialog(state: TradingUiState, strings: Strings, onDismiss: () -> Unit) {
    val j = state.journal
    val winRateText = j.winRate?.let { "${formatPrice(it * 100.0, 1)}%" } ?: "—"
    val pfText = j.profitFactor?.let { formatPrice(it, 2) } ?: "—"
    val edgeText = j.edgeScore?.let { formatPrice(it, 1) } ?: "—"
    val netColor = if (j.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    var selectedSymbolFilter by remember { mutableStateOf<String?>(null) }

    val curve = remember(j.recentClosedTrades, j.netPnl) {
        JournalEquityHelper.buildEquityCurve(
            tradesNewestFirst = j.recentClosedTrades,
            initialCapital = 100_000.0,
            currentNetPnl = j.netPnl,
        )
    }
    val symbolRows = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeSymbolBreakdown(j.recentClosedTrades)
    }
    val detailSummary = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeDetailSummary(j.recentClosedTrades)
    }
    val maxAbsSymPnl = remember(symbolRows) {
        symbolRows.maxOfOrNull { kotlin.math.abs(it.netPnl) }?.coerceAtLeast(1.0) ?: 1.0
    }
    val visibleTrades = remember(j.recentClosedTrades, selectedSymbolFilter) {
        JournalAnalyticsHelper.filterTradesBySymbol(j.recentClosedTrades, selectedSymbolFilter)
    }

    LaunchedEffect(copied) {
        if (copied) {
            delay(2_000L)
            copied = false
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 600.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        strings.menuJournalRisk,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text("Rule: ${state.riskHud.ruleName}", fontSize = 12.sp, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text("Edge Score", fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(edgeText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.WarnAmber)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalWinRate, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(winRateText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.TextPrimary)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalProfitFactor, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(pfText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.AccentCyan)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalMaxDd, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(
                            "-$${formatPrice(j.maxDrawdownUsd, 0)} (${formatPrice(j.maxDrawdownPct, 2)}%)",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                            maxLines = 1,
                        )
                    }
                }
                Text(
                    "Daily DD: $${formatPrice(state.riskHud.dailyHeadroom, 0)} · Max DD: $${formatPrice(state.riskHud.maxHeadroom, 0)}",
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                )
                MiniEquityCurveCard(
                    curve = curve,
                    title = strings.journalEquityCurveTitle,
                    emptyLabel = strings.journalEmptyHistory,
                )
                if (j.recentClosedTrades.isNotEmpty()) {
                    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
                        AppLang.TH -> th
                        AppLang.EN -> en
                        AppLang.ZH -> zh
                        AppLang.VI -> vi
                        AppLang.ID -> id
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MemoryStatPill(
                            label = t5("คาดหวัง/ไม้", "Expectancy", "单笔期望", "Kỳ vọng", "Ekspektasi"),
                            value = formatSignedMoney(detailSummary.expectancyUsd),
                            color = if (detailSummary.expectancyUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยกำไร", "Avg Win", "均盈", "TB lãi", "Avg Profit"),
                            value = "+$${formatPrice(detailSummary.avgWinUsd, 0)}",
                            color = VelaColors.BullBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยขาดทุน", "Avg Loss", "均亏", "TB lỗ", "Avg Rugi"),
                            value = "-$${formatPrice(detailSummary.avgLossUsd, 0)}",
                            color = VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Text(
                        text = "TP ${detailSummary.tpHits} · SL ${detailSummary.slHits} · MAN ${detailSummary.manualExits}  ·  ${t5("ค่าธรรมเนียม", "Fees", "手续费", "Phí", "Biaya")} $${formatPrice(detailSummary.totalFeesUsd, 2)}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                    if (symbolRows.isNotEmpty()) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${t5("แยกตามสัญลักษณ์", "By Symbol", "按品种统计", "Theo mã", "Per Simbol")} (${symbolRows.size})",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.AccentCyan,
                            )
                            if (selectedSymbolFilter != null) {
                                Text(
                                    text = "${t5("ล้าง", "Clear", "清除", "Xóa", "Reset")} ($selectedSymbolFilter)",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = VelaColors.WarnAmber,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { selectedSymbolFilter = null }
                                        .padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            symbolRows.forEach { row ->
                                val isActive = selectedSymbolFilter == row.symbol
                                val barFrac = (kotlin.math.abs(row.netPnl) / maxAbsSymPnl).toFloat().coerceIn(0.05f, 1f)
                                val rowColor = if (row.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                                val pfLabel = when {
                                    row.profitFactorInfinite -> "∞"
                                    row.profitFactor != null -> formatPrice(row.profitFactor, 2)
                                    else -> "—"
                                }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (isActive) VelaColors.AccentCyan.copy(alpha = 0.1f) else VelaColors.SurfaceElevated)
                                        .border(
                                            0.7.dp,
                                            if (isActive) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                            RoundedCornerShape(8.dp),
                                        )
                                        .clickable { selectedSymbolFilter = if (isActive) null else row.symbol }
                                        .padding(horizontal = 9.dp, vertical = 6.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = "${row.symbol}  ·  ${row.trades} (${row.wins}/${row.losses}/${row.breakevens})",
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = VelaColors.TextPrimary,
                                        )
                                        Text(
                                            text = formatSignedMoney(row.netPnl),
                                            fontSize = 10.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                            color = rowColor,
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .weight(1f)
                                                .height(4.dp)
                                                .clip(RoundedCornerShape(2.dp))
                                                .background(VelaColors.SurfaceCard),
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth(barFrac)
                                                    .height(4.dp)
                                                    .clip(RoundedCornerShape(2.dp))
                                                    .background(rowColor),
                                            )
                                        }
                                        Spacer(Modifier.width(8.dp))
                                        Text(
                                            text = "WR ${formatPrice(row.winRatePct, 0)}% · PF $pfLabel",
                                            fontSize = 9.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.TextMuted,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Closed: ${j.closedTrades} / ${j.totalTrades}", fontSize = 12.sp, color = VelaColors.TextPrimary)
                    Text(
                        formatSignedMoney(j.netPnl),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = netColor,
                    )
                }
                HorizontalDivider(color = VelaColors.BorderSubtle)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${strings.journalHistoryTitle} (${visibleTrades.size})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val copyBg = if (copied) VelaColors.BullBright.copy(alpha = 0.2f) else VelaColors.SurfaceElevated
                        val copyTint = if (copied) VelaColors.BullBright else VelaColors.TextSecondary
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(copyBg)
                                .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    clipboard.setText(AnnotatedString(text))
                                    copied = true
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                contentDescription = strings.journalCopyLedger,
                                tint = copyTint,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                if (copied) strings.journalCopied else strings.journalCopyLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = copyTint,
                                maxLines = 1,
                            )
                        }
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    val launched = PlatformShare.shareText(strings.menuJournalRisk, text)
                                    if (!launched) {
                                        clipboard.setText(AnnotatedString(text))
                                        copied = true
                                    }
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                Icons.Rounded.Share,
                                contentDescription = strings.journalShareLedger,
                                tint = VelaColors.AccentCyan,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                strings.journalShareLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.AccentCyan,
                                maxLines = 1,
                            )
                        }
                    }
                }
                if (visibleTrades.isEmpty()) {
                    Text(
                        strings.journalEmptyHistory,
                        fontSize = 11.5.sp,
                        color = VelaColors.TextMuted,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                } else {
                    visibleTrades.forEach { tr ->
                        val isLong = !tr.side.equals("short", ignoreCase = true)
                        val sideColor = if (isLong) VelaColors.BullBright else VelaColors.BearBright
                        val pnlColor = if (tr.netPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        val reasonColor = when {
                            tr.closeReason.contains("TP", ignoreCase = true) -> VelaColors.BullBright
                            tr.closeReason.contains("SL", ignoreCase = true) -> VelaColors.BearBright
                            else -> VelaColors.TextSecondary
                        }
                        val pctSign = if (tr.returnPct >= 0.0) "+" else ""
                        val pxDec = if (tr.exitPrice >= 50.0) 2 else if (tr.exitPrice >= 5.0) 3 else 5
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        if (isLong) "LONG" else "SHORT",
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = sideColor,
                                    )
                                    Text(
                                        tr.symbol,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = VelaColors.TextPrimary,
                                    )
                                    Text(
                                        tr.closeReason,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = reasonColor,
                                    )
                                }
                                Text(
                                    "${formatSignedMoney(tr.netPnlUsd)} ($pctSign${formatPrice(tr.returnPct, 2)}%)",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = pnlColor,
                                )
                            }
                            Text(
                                "${formatPrice(tr.entryPrice, pxDec)} → ${formatPrice(tr.exitPrice, pxDec)}  ·  Fee $${formatPrice(tr.feesUsd, 2)}",
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextMuted,
                            )
                        }
                    }
                }
            }
        }
    }
}

private val EquityBaselineDash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
private val EquityLineStroke = Stroke(width = 2.4f, cap = StrokeCap.Round, join = StrokeJoin.Round)

@Composable
private fun PortfolioEquitySparklineCard(
    summary: PortfolioEquitySummary,
    lang: AppLang,
) {
    val lineColor = if (summary.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val statusColor = when (summary.status) {
        PortfolioRecoveryStatus.AT_PEAK -> VelaColors.BullBright
        PortfolioRecoveryStatus.RECOVERING -> VelaColors.WarnAmber
        PortfolioRecoveryStatus.UNDERWATER -> VelaColors.BearBright
        PortfolioRecoveryStatus.NO_TRADES -> VelaColors.TextMuted
    }
    val title = when (lang) {
        AppLang.TH -> "กราฟพอร์ต & ดรอว์ดาวน์"
        AppLang.EN -> "Equity & Drawdown"
        AppLang.ZH -> "净值曲线与回撤"
        AppLang.VI -> "Vốn & Sụt giảm"
        AppLang.ID -> "Ekuitas & Drawdown"
    }
    val eqPath = remember { Path() }
    val ddPath = remember { Path() }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = title,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(5.dp))
                    .background(statusColor.copy(alpha = 0.14f))
                    .padding(horizontal = 5.dp, vertical = 1.dp),
            ) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(summary.status, lang),
                    fontSize = 8.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = statusColor,
                    maxLines = 1,
                )
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            contentAlignment = Alignment.Center,
        ) {
            if (summary.normalizedPoints.size < 2) {
                Text(
                    text = PortfolioEquityHelper.statusLabel(PortfolioRecoveryStatus.NO_TRADES, lang),
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            } else {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val w = size.width
                    val h = size.height
                    val padX = 3f
                    val eqTop = 4f
                    val eqBottom = h * 0.70f
                    val eqH = (eqBottom - eqTop).coerceAtLeast(1f)
                    val ddTop = h * 0.74f
                    val ddH = (h - ddTop - 2f).coerceAtLeast(1f)
                    val usableW = (w - padX * 2f).coerceAtLeast(1f)
                    val pts = summary.normalizedPoints
                    val dds = summary.drawdownSeries
                    val stepX = usableW / (pts.size - 1).toFloat()

                    // Upper equity sparkline
                    eqPath.reset()
                    var peakIdx = 0
                    var peakNorm = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = eqTop + eqH * (1f - pts[i])
                        if (i == 0) eqPath.moveTo(x, y) else eqPath.lineTo(x, y)
                        if (pts[i] >= peakNorm) {
                            peakNorm = pts[i]
                            peakIdx = i
                        }
                    }
                    drawPath(
                        path = eqPath,
                        color = lineColor,
                        style = Stroke(width = 2.2f, cap = StrokeCap.Round, join = StrokeJoin.Round),
                    )
                    drawCircle(
                        color = VelaColors.WarnAmber,
                        radius = 3f,
                        center = Offset(padX + peakIdx * stepX, eqTop + eqH * (1f - peakNorm)),
                    )
                    drawCircle(
                        color = lineColor,
                        radius = 3.5f,
                        center = Offset(padX + (pts.size - 1) * stepX, eqTop + eqH * (1f - pts.last())),
                    )

                    // Lower underwater drawdown ribbon
                    if (summary.maxDrawdownUsd > 1e-6 && dds.size >= 2) {
                        ddPath.reset()
                        ddPath.moveTo(padX, ddTop)
                        for (i in dds.indices) {
                            val x = padX + i * stepX
                            val y = ddTop + ddH * dds[i]
                            ddPath.lineTo(x, y)
                        }
                        ddPath.lineTo(padX + (dds.size - 1) * stepX, ddTop)
                        ddPath.close()
                        drawPath(path = ddPath, color = VelaColors.BearBright.copy(alpha = 0.28f))
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Max DD -$${formatPrice(summary.maxDrawdownUsd, 0)} (${formatPrice(summary.maxDrawdownPct, 1)}%)",
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = if (summary.maxDrawdownUsd > 1e-6) VelaColors.BearBright else VelaColors.TextMuted,
            )
            if (summary.recoveryNeededPct > 0.01) {
                val pctStr = formatPrice(summary.recoveryNeededPct, 1)
                val recLabel = when (lang) {
                    AppLang.TH -> "+$pctStr% คืนพีค"
                    AppLang.EN -> "+$pctStr% to peak"
                    AppLang.ZH -> "+$pctStr% 回高"
                    AppLang.VI -> "+$pctStr% về đỉnh"
                    AppLang.ID -> "+$pctStr% ke puncak"
                }
                Text(
                    text = recLabel,
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.WarnAmber,
                )
            } else {
                Text(
                    text = "${summary.tradeCount}T",
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
    }
}

@Composable
private fun MiniEquityCurveCard(
    curve: EquityCurveModel,
    title: String,
    emptyLabel: String,
) {
    val lineColor = if (curve.deltaUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val linePath = remember { Path() }
    val fillPath = remember { Path() }
    val fillBrush = remember(lineColor) {
        Brush.verticalGradient(
            listOf(lineColor.copy(alpha = 0.28f), lineColor.copy(alpha = 0.02f)),
        )
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                title,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                "${formatSignedMoney(curve.deltaUsd)} · ${curve.tradeCount}T",
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(84.dp),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val w = size.width
                val h = size.height
                val padX = 4f
                val padY = 8f
                val usableW = (w - padX * 2f).coerceAtLeast(1f)
                val usableH = (h - padY * 2f).coerceAtLeast(1f)

                val rawRange = curve.maxVal - curve.minVal
                val yFor: (Double) -> Float = { v ->
                    if (rawRange <= 1e-6) {
                        h / 2f
                    } else {
                        val norm = ((v - curve.minVal) / rawRange).toFloat().coerceIn(0f, 1f)
                        padY + usableH * (1f - norm)
                    }
                }

                val baseY = yFor(curve.startEquity)
                drawLine(
                    color = Color(0x5594A3B8),
                    start = Offset(padX, baseY),
                    end = Offset(w - padX, baseY),
                    strokeWidth = 1.2f,
                    pathEffect = EquityBaselineDash,
                )

                val pts = curve.points
                if (pts.size >= 2) {
                    val stepX = usableW / (pts.size - 1).toFloat()
                    linePath.reset()
                    fillPath.reset()

                    var peakIdx = 0
                    var peakVal = pts[0]
                    for (i in pts.indices) {
                        val x = padX + i * stepX
                        val y = yFor(pts[i])
                        if (i == 0) {
                            linePath.moveTo(x, y)
                            fillPath.moveTo(x, baseY)
                            fillPath.lineTo(x, y)
                        } else {
                            linePath.lineTo(x, y)
                            fillPath.lineTo(x, y)
                        }
                        if (pts[i] >= peakVal) {
                            peakVal = pts[i]
                            peakIdx = i
                        }
                    }
                    val lastX = padX + (pts.size - 1) * stepX
                    val lastY = yFor(pts.last())
                    fillPath.lineTo(lastX, baseY)
                    fillPath.close()

                    drawPath(path = fillPath, brush = fillBrush)
                    drawPath(path = linePath, color = lineColor, style = EquityLineStroke)

                    if (peakIdx in 1 until pts.lastIndex && peakVal > curve.startEquity) {
                        val px = padX + peakIdx * stepX
                        val py = yFor(peakVal)
                        drawCircle(color = VelaColors.WarnAmber, radius = 3.5f, center = Offset(px, py))
                    }
                    drawCircle(color = lineColor, radius = 4.2f, center = Offset(lastX, lastY))
                }
            }

            if (curve.tradeCount == 0) {
                Text(
                    emptyLabel,
                    fontSize = 10.sp,
                    color = VelaColors.TextMuted,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                "$${formatPrice(curve.startEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
            Text(
                "Peak $${formatPrice(curve.peakEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.WarnAmber.copy(alpha = 0.85f),
            )
            Text(
                "$${formatPrice(curve.endEquity, 0)}",
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = lineColor,
            )
        }
    }
}

@Composable
private fun AppUpdateDialog(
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
