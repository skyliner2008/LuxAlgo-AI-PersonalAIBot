package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.LiveSessionSnapshot
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.update.AppUpdateState
import com.personalaibot.trading.update.PlatformAppUpdater
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/**
 * 100% Standalone On-Device State Store for PersonalAIBot-Trading.
 * Runs completely independently on Android & iOS with ZERO PC server required:
 *  - Direct live quotes & OHLCV bars from Binance / TradingView Scanner / Yahoo Finance
 *  - Persistent Watchlist (Add & Delete), Alerts, Language, Chart Style, Timeframe, Paper Portfolio
 *  - On-Device Quant Engine (EMA 20/50, RSI 14, Support/Resistance, SMC BOS, 4-Agent Pipeline, Risk Gate, Edge Score)
 *  - Direct On-Device Gemini Live API (`gemini-live-1` / `gemini-4-live`, Free-Tier 65,000 TPM Governor)
 */
class TradingStore {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val market = StandaloneMarketClient()
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    private var geminiApiKey: String = LocalPrefs.getString("gemini_api_key", "")
    private val savedWatchlist: List<WatchlistItem> = TradingStorePrefsCodec.loadWatchlist(json)
    private val savedAlerts: List<PriceAlertItem> = TradingStorePrefsCodec.loadAlerts(json)
    private val savedLang: AppLang = AppLang.fromCode(LocalPrefs.getString("app_lang", "th"))
    private val savedStyle: ChartStyle = ChartStyle.fromId(LocalPrefs.getString("chart_style", "candles"))
    private val savedTf: String = LocalPrefs.getString("active_tf", "15m").ifBlank { "15m" }
    private val savedLiveModel: String = "Auto Free-Tier"
    private val savedTpmCap: Int = LocalPrefs.getString("tpm_cap", "65000").toIntOrNull()?.coerceAtLeast(5_000) ?: 65_000
    private val savedAutonomyMode: String = LocalPrefs.getString("autonomy_mode", "co-pilot").let {
        if (it in setOf("co-pilot", "full-auto", "paused")) it else "co-pilot"
    }
    private val savedPersona: AiPersonaConfig = QuantSessionCoordinator.loadPersonaConfig()
    private val savedActiveIndicators: Set<String> = ChartAndWatchlistCoordinator.loadActiveIndicators()
    private val savedCustomPines: List<CustomPineScript> = ChartAndWatchlistCoordinator.loadCustomPineScripts(json)
    private val savedGuardrails: RiskGuardrailsConfig = TradingStorePrefsCodec.loadRiskGuardrails(json)
    private val savedPinnedChatIds: Set<String> = ChatTranscriptHelper.decodePinnedIds(LocalPrefs.getString("pinned_chat_ids_v1", ""))
    private val savedAutoReadReplies: Boolean = VoiceAutoReadHelper.decodeAutoReadPref(
        LocalPrefs.getString(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, "false"),
    )

    private val initialSymbolItem = savedWatchlist.find { it.symbol == "BTCUSDT" } ?: savedWatchlist.firstOrNull()
    private val initialBars = SeedMarketData.generateSampleBars(
        initialSymbolItem?.symbol ?: "BTCUSDT",
        initialSymbolItem?.price ?: 47270.03,
        savedTf,
    )

    private val _state = MutableStateFlow(
        TradingUiState(
            lang = savedLang,
            watchlist = savedWatchlist,
            activeSymbol = initialSymbolItem?.symbol ?: "BTCUSDT",
            activeDisplaySymbol = initialSymbolItem?.displayTitle ?: "BTC-USD",
            activeExchange = initialSymbolItem?.exchange ?: "BINANCE",
            activeTimeframe = savedTf,
            chartStyle = savedStyle,
            activePrice = initialSymbolItem?.price ?: 47270.03,
            activeChangePct = initialSymbolItem?.changePct ?: 0.12,
            bars = initialBars,
            ema20 = SeedMarketData.computeEma(initialBars, 20),
            ema50 = SeedMarketData.computeEma(initialBars, 50),
            activeIndicatorIds = savedActiveIndicators,
            customPineScripts = savedCustomPines,
            autonomyMode = if (savedGuardrails.killSwitchArmed) "paused" else savedAutonomyMode,
            killSwitchOn = savedGuardrails.killSwitchArmed,
            riskGuardrails = savedGuardrails,
            aiPersona = savedPersona,
            alerts = savedAlerts,
            pinnedChatMessageIds = savedPinnedChatIds,
            autoReadReplies = savedAutoReadReplies,
            appUpdate = AppUpdateState(
                currentVersion = PlatformAppUpdater.currentVersionName(),
                currentVersionCode = PlatformAppUpdater.currentVersionCode(),
            ),
            liveSession = LiveSessionSnapshot(
                connected = geminiApiKey.isNotBlank(),
                provider = if (geminiApiKey.isNotBlank()) "gemini-auto" else "local-quant",
                model = savedLiveModel,
                transport = "auto-router",
                voice = savedPersona.voiceName,
                hasApiKey = geminiApiKey.isNotBlank(),
                tpm = market.getTpmStatus(15),
            ),
        ),
    )
    val state: StateFlow<TradingUiState> = _state.asStateFlow()

    private val portfolioDelegate = TradingStorePortfolioDelegate(
        json = json,
        state = _state,
        onCancelAutoBotJobs = { autoBot.cancelJobs() },
        onToast = ::showToast,
    )

    private fun currentPaperPortfolioState(cur: TradingUiState = _state.value): PaperPortfolioState =
        portfolioDelegate.currentPaperPortfolioState(cur)

    private fun applyPaperPortfolioState(next: PaperPortfolioState, extraMark: DecisionMark? = null): Unit =
        portfolioDelegate.applyPaperPortfolioState(next, extraMark)

    private val alertsDelegate = TradingStoreAlertsDelegate(
        state = _state,
        onPersistAlerts = { TradingStorePrefsCodec.persistAlerts(json, it) },
        onToast = ::showToast,
    )

    private val quantSession = QuantSessionCoordinator(
        scope = scope,
        market = market,
        state = _state,
        getGeminiApiKey = { geminiApiKey },
        onToast = ::showToast,
    )

    private val autoBot = AutoBotExecutionCoordinator(
        scope = scope,
        market = market,
        state = _state,
        getGeminiApiKey = { geminiApiKey },
        setGeminiApiKey = { geminiApiKey = it },
        onComputeQuantConfluence = ::computeQuantConfluence,
        onSubmitOrder = { action, notional, tp, sl, sym, px ->
            submitOrder(action, notional, tp, sl, sym, px)
        },
        onOpenSymbolOnChart = ::openSymbolOnChart,
        onBackfillMemory = { quantSession.backfillAndRefresh() },
        onToast = ::showToast,
    )

    private val appUpdater = AppUpdateCoordinator(
        scope = scope,
        market = market,
        state = _state,
        onToast = ::showToast,
    )


    private val marketTick = MarketTickCoordinator(
        scope = scope,
        market = market,
        state = _state,
        currentPaperPortfolioState = ::currentPaperPortfolioState,
        applyPaperPortfolioState = ::applyPaperPortfolioState,
        onClosePosition = { id, reason -> closePosition(id, closeReason = reason) },
        onPersistAlerts = { TradingStorePrefsCodec.persistAlerts(json, it) },
        onToast = ::showToast,
    )

    private val chartWatchlist = ChartAndWatchlistCoordinator(
        scope = scope,
        market = market,
        json = json,
        state = _state,
        onPersistWatchlist = { TradingStorePrefsCodec.persistWatchlist(json, it) },
        onPositionsMarkToMarket = ::updatePositionsMarkToMarket,
        onEvaluatePriceAlerts = ::evaluatePriceAlerts,
        onRefreshIntel = ::refreshIntelForActiveSymbol,
        onToast = ::showToast,
    )

    init {
        market.setTpmLimit(savedTpmCap)
        restorePaperPortfolio()
        AppLog.i(
            LogTags.APP,
            "TradingStore init | symbol=${_state.value.activeSymbol} tf=$savedTf style=${savedStyle.id} lang=${savedLang.code} watchlist=${savedWatchlist.size} router=AutoFreeTier tpmCap=$savedTpmCap apiKey=${maskSecret(geminiApiKey)}",
        )
        _state.update { it.copy(liveSession = it.liveSession.copy(tpm = market.getTpmStatus(15))) }
        quantSession.startCollectorsAndMemory()
        chartWatchlist.startStandaloneLiveMarketLoop()
        chartWatchlist.loadActiveSymbolLiveBars(_state.value.activeSymbol, _state.value.activeTimeframe)
        chartWatchlist.refreshMtfTrends(_state.value.activeSymbol)
        scope.launch {
            delay(4_500L)
            checkForAppUpdate(silent = true)
        }
    }

    // ── Delegated 5-Layer Memory & AI Persona (`QuantSessionCoordinator`) ───
    fun saveAiPersona(persona: AiPersonaConfig) = quantSession.saveAiPersona(persona)
    fun previewAiPersonaVoice(persona: AiPersonaConfig) = quantSession.previewAiPersonaVoice(persona)
    fun saveCoreIdentity(userName: String, agentName: String, tradingStyle: String, riskRule: String) =
        quantSession.saveCoreIdentity(userName, agentName, tradingStyle, riskRule)
    fun archiveCustomTradingFact(fact: String) = quantSession.archiveCustomTradingFact(fact)
    fun searchArchivalMemory(query: String) = quantSession.searchArchivalMemory(query)
    fun deleteArchivalFact(id: Long) = quantSession.deleteArchivalFact(id)
    fun deleteGraphEdge(id: Long) = quantSession.deleteGraphEdge(id)
    fun downloadLocalOnnxModel() = quantSession.downloadLocalOnnxModel()
    fun deleteLocalOnnxModel() = quantSession.deleteLocalOnnxModel()
    fun reembedMemoryNow() = quantSession.reembedMemoryNow()
    fun runManualSleepCycle() = quantSession.runManualSleepCycle()

    fun selectTab(tab: BottomTab) {
        AppLog.d(LogTags.APP, "Tab selected -> $tab (active=${_state.value.activeSymbol} ${_state.value.activeTimeframe})")
        _state.update { it.copy(activeTab = tab) }
        if (tab == BottomTab.CHART || tab == BottomTab.QUANT) {
            refreshIntelForActiveSymbol()
        }
    }

    fun setLanguage(lang: AppLang) {
        LocalPrefs.putString("app_lang", lang.code)
        AppLog.i(LogTags.APP, "App UI Language changed -> ${lang.code} (${lang.label})")
        _state.update { it.copy(lang = lang) }
        showToast(TradingStorePrefsCodec.languageChangedToast(lang))
    }

    fun selectCategory(cat: WatchlistCategory) {
        _state.update { it.copy(activeCategory = cat) }
    }

    fun selectChartStyle(style: ChartStyle) {
        LocalPrefs.putString("chart_style", style.id)
        _state.update { it.copy(chartStyle = style) }
    }

    fun clearToast() {
        _state.update { it.copy(toastMessage = null) }
    }

    private fun showToast(msg: String) {
        _state.update { it.copy(toastMessage = msg) }
        scope.launch {
            delay(3000)
            _state.update { if (it.toastMessage == msg) it.copy(toastMessage = null) else it }
        }
    }


    // ── Delegated Chart, Watchlist & Indicators (`ChartAndWatchlistCoordinator`) ─
    fun refreshWatchlistQuotesNow(silent: Boolean = false) = chartWatchlist.refreshWatchlistQuotesNow(silent)
    fun loadMoreHistoricalBars() = chartWatchlist.loadMoreHistoricalBars()
    fun openSymbolOnChart(item: WatchlistItem) = chartWatchlist.openSymbolOnChart(item)
    fun selectTimeframe(tf: String) = chartWatchlist.selectTimeframe(tf)
    fun searchSymbols(query: String) = chartWatchlist.searchSymbols(query)
    fun toggleWatchlistFromSearch(res: TradingViewSearchResult) = chartWatchlist.toggleWatchlistFromSearch(res)
    fun addSearchResultAndOpen(res: TradingViewSearchResult) = chartWatchlist.addSearchResultAndOpen(res)
    fun addCustomSymbol(rawInput: String) = chartWatchlist.addCustomSymbol(rawInput)
    fun removeWatchlistSymbol(symbol: String) = chartWatchlist.removeWatchlistSymbol(symbol)
    fun toggleWatchlistPin(symbol: String) = chartWatchlist.toggleWatchlistPin(symbol)
    fun moveWatchlistSymbol(symbol: String, delta: Int) = chartWatchlist.moveWatchlistSymbol(symbol, delta)
    fun toggleIndicator(indicatorId: String) = chartWatchlist.toggleIndicator(indicatorId)
    fun clearAllIndicators() = chartWatchlist.clearAllIndicators()
    fun importPineFromDeviceFile(onImported: (CustomPineScript?) -> Unit = {}) = chartWatchlist.importPineFromDeviceFile(onImported)
    fun importPineSource(fileName: String, source: String): CustomPineScript? = chartWatchlist.importPineSource(fileName, source)
    fun deleteCustomPineScript(id: String) = chartWatchlist.deleteCustomPineScript(id)


    // ── On-Device Intel 360° & Quant Strategy Engine (`MarketTickCoordinator`) ──
    fun refreshIntelForActiveSymbol() = marketTick.refreshIntelForActiveSymbol()
    fun runPineStrategy(strategyId: String) = marketTick.runPineStrategy(strategyId)

    // ── Delegated Paper Portfolio & Risk Gate (`TradingStorePortfolioDelegate`) ──
    private fun restorePaperPortfolio() = portfolioDelegate.restorePaperPortfolio()
    private fun computeQuantConfluence(cur: TradingUiState): QuantConfluenceResult =
        portfolioDelegate.computeQuantConfluence(cur)
    fun submitOrder(
        action: String,
        notionalUsd: Double,
        tpPct: Double?,
        slPct: Double?,
        overrideDisplaySymbol: String? = null,
        overridePrice: Double? = null,
        enforceCorrelationGuard: Boolean = true,
    ): Boolean = portfolioDelegate.submitOrder(
        action = action,
        notionalUsd = notionalUsd,
        tpPct = tpPct,
        slPct = slPct,
        overrideDisplaySymbol = overrideDisplaySymbol,
        overridePrice = overridePrice,
        enforceCorrelationGuard = enforceCorrelationGuard,
    )
    fun closePosition(posId: String, closeReason: String = "MANUAL"): Unit =
        portfolioDelegate.closePosition(posId, closeReason)
    fun resetPaperPortfolio() = portfolioDelegate.resetPaperPortfolio()
    private fun updatePositionsMarkToMarket() = marketTick.updatePositionsMarkToMarket()
    fun saveRiskGuardrails(config: RiskGuardrailsConfig) = portfolioDelegate.saveRiskGuardrails(config)
    fun toggleKillSwitch() = portfolioDelegate.toggleKillSwitch()

    fun selectQuantSubTab(tab: QuantSubTab) {
        AppLog.d(LogTags.QUANT, "QuantSubTab selected -> $tab")
        _state.update { it.copy(quantSubTab = tab) }
    }

    fun openQuantChat() {
        AppLog.d(LogTags.QUANT, "openQuantChat (messages=${_state.value.chatMessages.size})")
        _state.update { it.copy(quantSubTab = QuantSubTab.CHAT, quantChatOpen = true) }
    }

    /** Return to Quant Hub WITHOUT deleting existing chat history! */
    fun backToQuantHub() {
        AppLog.d(LogTags.QUANT, "backToQuantHub (preserving ${_state.value.chatMessages.size} messages)")
        _state.update { it.copy(quantChatOpen = false) }
    }

    // ── Delegated Auto-Bot & 4-Agent Execution (`AutoBotExecutionCoordinator`) ─
    fun setAutonomyMode(mode: String) = autoBot.setAutonomyMode(mode)
    fun toggleAutoBotLoop(enabled: Boolean) = autoBot.toggleAutoBotLoop(enabled)
    fun approvePendingProposal() = autoBot.approvePendingProposal()
    fun rejectPendingProposal() = autoBot.rejectPendingProposal()
    fun scanWatchlistOpportunities() = autoBot.scanWatchlistOpportunities()
    fun openOpportunityOnChart(op: SignalOpportunityItem) = autoBot.openOpportunityOnChart(op)
    fun proposeFromOpportunity(op: SignalOpportunityItem) = autoBot.proposeFromOpportunity(op)
    fun runFourAgentCycle(forceExecute: Boolean = false) = autoBot.runFourAgentCycle(forceExecute)
    fun triggerLivePulseNow(toggleLoop: Boolean? = null) = autoBot.triggerLivePulseNow(toggleLoop)
    fun testGeminiConnection(@Suppress("UNUSED_PARAMETER") liveModel: String, apiKeyInput: String, onResult: (Boolean, String) -> Unit) =
        autoBot.testGeminiConnection(apiKeyInput, onResult)
    fun saveGeminiSettings(@Suppress("UNUSED_PARAMETER") liveModel: String, tpmCap: Int, apiKey: String) =
        autoBot.saveGeminiSettings(tpmCap, apiKey)

    // ── Delegated Live Voice & Quant Chat (`QuantSessionCoordinator`) ────────
    fun startLiveVoiceCall() = quantSession.startLiveVoiceCall()
    fun stopLiveVoiceCall() = quantSession.stopLiveVoiceCall()
    fun toggleLiveVoiceMute() = quantSession.toggleLiveVoiceMute()
    fun interruptLiveVoice() = quantSession.interruptLiveVoice()
    fun sendVoiceQuickPrompt(text: String) = quantSession.sendVoiceQuickPrompt(text)
    fun toggleAutoReadReplies() = quantSession.toggleAutoReadReplies()
    fun toggleReadMessageAloud(messageId: String, content: String) = quantSession.toggleReadMessageAloud(messageId, content)
    fun sendQuantMessage(text: String) = quantSession.sendQuantMessage(text)
    fun togglePinChatMessage(messageId: String) = quantSession.togglePinChatMessage(messageId)
    fun notifyTranscriptCopied() = quantSession.notifyTranscriptCopied()
    fun clearQuantChat() = quantSession.clearQuantChat()



    // ── Delegated Price Alerts (`TradingStoreAlertsDelegate`) ────────────────
    fun addPriceAlert(symbol: String, condition: String, targetPrice: Double, note: String) =
        alertsDelegate.addPriceAlert(symbol, condition, targetPrice, note)
    fun addPriceAlertLadder(symbol: String, levels: List<AlertLadderLevel>, skippedCount: Int = 0) =
        alertsDelegate.addPriceAlertLadder(symbol, levels, skippedCount)
    fun toggleAlert(id: String) = alertsDelegate.toggleAlert(id)
    fun rearmAlert(id: String) = alertsDelegate.rearmAlert(id)
    fun updatePriceAlert(id: String, condition: String, targetPrice: Double, note: String) =
        alertsDelegate.updatePriceAlert(id, condition, targetPrice, note)
    fun deleteAlert(id: String) = alertsDelegate.deleteAlert(id)
    fun clearTriggeredAlerts() = alertsDelegate.clearTriggeredAlerts()
    fun pauseAllActiveAlerts() = alertsDelegate.pauseAllActiveAlerts()
    fun resumeAllPausedAlerts() = alertsDelegate.resumeAllPausedAlerts()
    fun notifyAlertsExported() = alertsDelegate.notifyAlertsExported()

    // ── Delegated App Updater (`AppUpdateCoordinator`) ───────────────────────
    fun checkForAppUpdate(silent: Boolean = false) = appUpdater.checkForAppUpdate(silent)
    fun downloadAndInstallAppUpdate() = appUpdater.downloadAndInstallAppUpdate()
    fun installDownloadedApk() = appUpdater.installDownloadedApk()
    fun openGitHubReleasesPage() = appUpdater.openGitHubReleasesPage()

    private fun evaluatePriceAlerts() = marketTick.evaluatePriceAlerts()
}
