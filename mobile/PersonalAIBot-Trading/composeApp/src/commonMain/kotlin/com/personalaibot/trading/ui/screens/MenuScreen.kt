package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.IndicatorLibraryDialog
import com.personalaibot.trading.ui.menu.*
import com.personalaibot.trading.update.AppUpdateStatus

/**
 * Screen 5: Standalone Menu (เมนู) — 100% On-Device (ZERO PC server settings!):
 *  - Profile card ("PersonalAIBot-Trading" + STANDALONE badge)
 *  - Paper Portfolio (with Close Position button) & Journal Edge Score / Prop Risk Gate
 *  - Glowing cyan "The LuxAlgo Library" card
 *  - On-Device Settings: Language (ไทย | EN), Direct Gemini Live Model (`gemini-live-1` / `gemini-4-live`),
 *    Direct GEMINI_API_KEY, Free-Tier 65,000 TPM Cap, Paper Reset, and Master Kill Switch!
 */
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
                MenuLibraryCard(
                    state = state,
                    strings = strings,
                    onOpenCategory = { cat ->
                        libraryInitialCategory = cat
                        showLibraryDialog = true
                    },
                )
            }

            // Section 3: General Settings & Safety
            item {
                MenuGeneralSettingsCard(
                    state = state,
                    strings = strings,
                    onOpenPersona = { showPersonaDialog = true },
                    onOpenSettings = { showSettingsDialog = true },
                    onOpenMemory = { showMemoryDialog = true },
                    onOpenAlerts = onOpenAlerts,
                    onOpenDiagnostics = { showDiagnosticsDialog = true },
                    onOpenUpdate = {
                        showUpdateDialog = true
                        if (state.appUpdate.status == AppUpdateStatus.IDLE || state.appUpdate.status == AppUpdateStatus.ERROR) {
                            onCheckAppUpdate()
                        }
                    },
                )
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
