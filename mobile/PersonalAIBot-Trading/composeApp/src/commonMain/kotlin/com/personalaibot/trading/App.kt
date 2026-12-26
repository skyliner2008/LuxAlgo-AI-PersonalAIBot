package com.personalaibot.trading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.state.TradingStore
import com.personalaibot.trading.theme.PersonalAIBotTheme
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.components.VelaFloatingBottomNav
import com.personalaibot.trading.ui.screens.AlertsHelper
import com.personalaibot.trading.ui.screens.AlertsScreen
import com.personalaibot.trading.ui.screens.ChartScreen
import com.personalaibot.trading.ui.screens.MenuScreen
import com.personalaibot.trading.ui.screens.QuantAiScreen
import com.personalaibot.trading.ui.screens.WatchlistScreen

@Composable
fun PersonalAIBotApp(store: TradingStore = remember { TradingStore() }) {
    val state by store.state.collectAsState()
    val strings = remember(state.lang) { stringsFor(state.lang) }
    var openMenuSettings by remember { mutableStateOf(false) }
    var openMenuPersona by remember { mutableStateOf(false) }

    PersonalAIBotTheme {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(VelaColors.ObsidianBg),
        ) {
            // Non-overlapping vertical shell: screen content occupies exact space ABOVE the floating capsule nav!
            Column(modifier = Modifier.fillMaxSize()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                ) {
                    when (state.activeTab) {
                        BottomTab.WATCHLIST -> WatchlistScreen(
                            state = state,
                            strings = strings,
                            onSelectCategory = store::selectCategory,
                            onOpenSymbol = store::openSymbolOnChart,
                            onSearchQuery = store::searchSymbols,
                            onToggleSearchResult = store::toggleWatchlistFromSearch,
                            onOpenSearchResult = store::addSearchResultAndOpen,
                            onAddCustomSymbol = store::addCustomSymbol,
                            onDeleteSymbol = store::removeWatchlistSymbol,
                            onRefresh = { store.refreshWatchlistQuotesNow(silent = false) },
                            onTogglePin = store::toggleWatchlistPin,
                            onMoveSymbol = store::moveWatchlistSymbol,
                        )

                        BottomTab.CHART -> ChartScreen(
                            state = state,
                            strings = strings,
                            onSelectTimeframe = store::selectTimeframe,
                            onSelectChartStyle = store::selectChartStyle,
                            onToggleIndicator = store::toggleIndicator,
                            onClearIndicators = store::clearAllIndicators,
                            onPickPineFile = { store.importPineFromDeviceFile() },
                            onImportPineText = { name, src -> store.importPineSource(name, src) },
                            onDeleteCustomPine = store::deleteCustomPineScript,
                            onRunPine = store::runPineStrategy,
                            onSubmitOrder = store::submitOrder,
                            onQuickAddAlert = store::addPriceAlert,
                            onQuickAddAlertLadder = store::addPriceAlertLadder,
                            onOpenWatchlist = { store.selectTab(BottomTab.WATCHLIST) },
                            onSelectSymbol = store::openSymbolOnChart,
                            onClosePosition = { posId -> store.closePosition(posId, "MANUAL") },
                            onRearmAlert = store::rearmAlert,
                            onDeleteAlert = store::deleteAlert,
                            onLoadMoreHistory = store::loadMoreHistoricalBars,
                        )

                        BottomTab.QUANT -> QuantAiScreen(
                            state = state,
                            strings = strings,
                            onSendChat = store::sendQuantMessage,
                            onClearChat = store::clearQuantChat,
                            onRun4Agents = { store.runFourAgentCycle(forceExecute = false) },
                            onTriggerLivePulse = { store.triggerLivePulseNow(toggleLoop = null) },
                            onSelectAutonomy = store::setAutonomyMode,
                            onSelectQuantSubTab = store::selectQuantSubTab,
                            onOpenQuantChat = store::openQuantChat,
                            onBackToQuantHub = store::backToQuantHub,
                            onToggleAutoBotLoop = store::toggleAutoBotLoop,
                            onApproveProposal = store::approvePendingProposal,
                            onRejectProposal = store::rejectPendingProposal,
                            onScanWatchlist = store::scanWatchlistOpportunities,
                            onOpenOpportunity = store::openOpportunityOnChart,
                            onProposeOpportunity = store::proposeFromOpportunity,
                            onSaveRiskGuardrails = store::saveRiskGuardrails,
                            onToggleKillSwitch = store::toggleKillSwitch,
                            onTogglePinMessage = store::togglePinChatMessage,
                            onTranscriptCopied = store::notifyTranscriptCopied,
                            onToggleReadMessage = store::toggleReadMessageAloud,
                            onOpenPersonaSettings = {
                                openMenuPersona = true
                                store.selectTab(BottomTab.MENU)
                            },
                            onToggleAutoRead = store::toggleAutoReadReplies,
                            onStartVoiceLive = store::startLiveVoiceCall,
                            onStopVoiceLive = store::stopLiveVoiceCall,
                            onToggleVoiceMute = store::toggleLiveVoiceMute,
                            onInterruptVoice = store::interruptLiveVoice,
                            onVoiceQuickPrompt = store::sendVoiceQuickPrompt,
                        )

                        BottomTab.ALERTS -> AlertsScreen(
                            state = state,
                            strings = strings,
                            onCreateAlert = store::addPriceAlert,
                            onToggleAlert = store::toggleAlert,
                            onRearmAlert = store::rearmAlert,
                            onEditAlert = store::updatePriceAlert,
                            onDeleteAlert = store::deleteAlert,
                            onClearTriggered = store::clearTriggeredAlerts,
                            onPauseAllActive = store::pauseAllActiveAlerts,
                            onResumeAllPaused = store::resumeAllPausedAlerts,
                            onAlertsCopied = store::notifyAlertsExported,
                            onTogglePulseLoop = { enabled -> store.triggerLivePulseNow(toggleLoop = enabled) },
                            onOpenSettings = {
                                openMenuSettings = true
                                store.selectTab(BottomTab.MENU)
                            },
                        )

                        BottomTab.MENU -> MenuScreen(
                            state = state,
                            strings = strings,
                            openSettingsInitially = openMenuSettings,
                            openPersonaInitially = openMenuPersona,
                            onConsumedOpenPersona = { openMenuPersona = false },
                            onSaveSettings = { model, tpm, key ->
                                openMenuSettings = false
                                store.saveGeminiSettings(model, tpm, key)
                            },
                            onTestGeminiKey = store::testGeminiConnection,
                            onSavePersona = store::saveAiPersona,
                            onPreviewPersonaVoice = store::previewAiPersonaVoice,
                            onSaveCoreIdentity = store::saveCoreIdentity,
                            onArchiveFact = store::archiveCustomTradingFact,
                            onSearchMemory = store::searchArchivalMemory,
                            onDeleteFact = store::deleteArchivalFact,
                            onDeleteGraphEdge = store::deleteGraphEdge,
                            onDownloadOnnx = store::downloadLocalOnnxModel,
                            onDeleteOnnx = store::deleteLocalOnnxModel,
                            onReembedMemory = store::reembedMemoryNow,
                            onRunSleepCycle = store::runManualSleepCycle,
                            onResetPortfolio = store::resetPaperPortfolio,
                            onClosePosition = store::closePosition,
                            onSelectLang = store::setLanguage,
                            onToggleKillSwitch = store::toggleKillSwitch,
                            onToggleIndicator = store::toggleIndicator,
                            onClearIndicators = store::clearAllIndicators,
                            onPickPineFile = { store.importPineFromDeviceFile() },
                            onImportPineText = { name, src -> store.importPineSource(name, src) },
                            onDeleteCustomPine = store::deleteCustomPineScript,
                            onCheckAppUpdate = { store.checkForAppUpdate(silent = false) },
                            onDownloadInstallUpdate = store::downloadAndInstallAppUpdate,
                            onInstallDownloadedApk = store::installDownloadedApk,
                            onOpenReleasesPage = store::openGitHubReleasesPage,
                            onOpenChart = { store.selectTab(BottomTab.CHART) },
                            onOpenAlerts = { store.selectTab(BottomTab.ALERTS) },
                        )
                    }
                }

                // Floating Glass Capsule Bottom Bar — guaranteed unobstructed on 3-button & gesture Android nav!
                VelaFloatingBottomNav(
                    activeTab = state.activeTab,
                    strings = strings,
                    alertBadgeCount = AlertsHelper.countBadgeAlerts(state.alerts) + state.liveInsights.size,
                    onSelect = { tab ->
                        if (tab != BottomTab.MENU) openMenuSettings = false
                        store.selectTab(tab)
                    },
                )
            }

            // Non-blocking Toast Banner
            state.toastMessage?.let { msg ->
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 56.dp, start = 20.dp, end = 20.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xEE13252C))
                        .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.65f), RoundedCornerShape(14.dp))
                        .clickable { store.clearToast() }
                        .padding(horizontal = 14.dp, vertical = 9.dp),
                ) {
                    Text(
                        text = msg,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                    )
                }
            }
        }
    }
}
