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
import com.personalaibot.trading.i18n.stringsFor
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
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.update.AppUpdateState
import com.personalaibot.trading.update.PlatformAppUpdater
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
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

    private var realizedWins = 0
    private var realizedLosses = 0
    private var grossWinUsd = 0.0
    private var grossLossUsd = 0.0
    private var highWaterMarkUsd = 100_000.0
    private var dailyStartEquityUsd = 100_000.0

    private fun currentPaperPortfolioState(cur: TradingUiState = _state.value): PaperPortfolioState =
        PaperPortfolioState(
            cash = cur.cash,
            equity = cur.equity,
            unrealizedPnl = cur.unrealizedPnl,
            highWaterMark = highWaterMarkUsd,
            dailyStartEquity = dailyStartEquityUsd,
            realizedWins = realizedWins,
            realizedLosses = realizedLosses,
            grossWinUsd = grossWinUsd,
            grossLossUsd = grossLossUsd,
            positions = cur.positions,
            journal = cur.journal,
            riskHud = cur.riskHud,
        )

    private fun applyPaperPortfolioState(next: PaperPortfolioState, extraMark: DecisionMark? = null) {
        realizedWins = next.realizedWins
        realizedLosses = next.realizedLosses
        grossWinUsd = next.grossWinUsd
        grossLossUsd = next.grossLossUsd
        highWaterMarkUsd = next.highWaterMark
        dailyStartEquityUsd = next.dailyStartEquity
        _state.update {
            it.copy(
                cash = next.cash,
                equity = next.equity,
                unrealizedPnl = next.unrealizedPnl,
                positions = next.positions,
                journal = next.journal,
                riskHud = next.riskHud,
                decisionMarks = if (extraMark != null) (it.decisionMarks + extraMark).takeLast(30) else it.decisionMarks,
            )
        }
    }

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

    // ── On-Device Paper Portfolio, OCO Brackets, Persistence & Prop Risk Gate ──
    private fun persistPaperPortfolio() {
        val cur = _state.value
        TradingStorePrefsCodec.persistPaperPortfolio(
            json = json,
            payload = PersistedPaperPortfolio(
                cash = cur.cash,
                highWaterMark = highWaterMarkUsd,
                dailyStartEquity = dailyStartEquityUsd,
                realizedWins = realizedWins,
                realizedLosses = realizedLosses,
                grossWinUsd = grossWinUsd,
                grossLossUsd = grossLossUsd,
                positions = cur.positions,
                journal = cur.journal,
            ),
        )
    }

    private fun restorePaperPortfolio() {
        val saved = TradingStorePrefsCodec.loadPaperPortfolio(json) ?: return
        realizedWins = saved.realizedWins
        realizedLosses = saved.realizedLosses
        grossWinUsd = saved.grossWinUsd
        grossLossUsd = saved.grossLossUsd
        highWaterMarkUsd = saved.highWaterMark.coerceAtLeast(100_000.0)
        dailyStartEquityUsd = saved.dailyStartEquity.coerceAtLeast(1.0)
        val unreal = saved.positions.sumOf { it.unrealizedPnl }
        val eq = saved.cash + unreal
        _state.update {
            it.copy(
                cash = saved.cash,
                equity = eq,
                unrealizedPnl = unreal,
                positions = saved.positions,
                journal = saved.journal,
                riskHud = QuantPaperEngine.computeRiskHud(
                    equity = eq,
                    highWaterMark = highWaterMarkUsd,
                    dailyStartEquity = dailyStartEquityUsd,
                    existingRuleName = it.riskHud.ruleName,
                    dailyLossLimitUsd = it.riskGuardrails.maxDailyLossUsd,
                ),
            )
        }
        AppLog.i(LogTags.TRADE, "Restored paper portfolio | equity=${formatPrice(eq, 2)} positions=${saved.positions.size} closed=${saved.journal.closedTrades}")
    }

    /** Multi-factor quantitative confluence engine (EMA + RSI + MACD + TV TA + SMC S/R + Wilder ATR14 sizing). */
    private fun computeQuantConfluence(cur: TradingUiState): QuantConfluenceResult =
        QuantPaperEngine.computeConfluence(
            bars = cur.bars,
            activePrice = cur.activePrice,
            ema20Series = cur.ema20,
            ema50Series = cur.ema50,
            tvRating = cur.intelSummary.tvRating,
            tvRsi = cur.intelSummary.tvRsi,
            equity = cur.equity,
            riskPerTradePct = cur.riskGuardrails.riskPerTradePct,
            maxPositionNotionalUsd = cur.riskGuardrails.maxPositionNotionalUsd,
        )

    fun submitOrder(
        action: String,
        notionalUsd: Double,
        tpPct: Double?,
        slPct: Double?,
        overrideDisplaySymbol: String? = null,
        overridePrice: Double? = null,
        enforceCorrelationGuard: Boolean = true,
    ): Boolean {
        val cur = _state.value
        val targetDisplay = overrideDisplaySymbol?.takeIf { it.isNotBlank() } ?: cur.activeDisplaySymbol
        val targetPrice = overridePrice?.takeIf { it.isFinite() && it > 0.0 } ?: cur.activePrice
        val targetSymbol = if (overrideDisplaySymbol != null) {
            cur.watchlist.find { it.displayTitle.equals(targetDisplay, ignoreCase = true) || it.symbol.equals(targetDisplay, ignoreCase = true) }?.symbol
                ?: targetDisplay
        } else {
            cur.activeSymbol
        }
        val orderNowMs = currentTimeMillis()
        val outcome = QuantPaperEngine.submitPaperOrder(
            portfolio = currentPaperPortfolioState(cur),
            killSwitchOn = cur.killSwitchOn,
            displaySymbol = targetDisplay,
            action = action,
            price = targetPrice,
            notionalUsd = notionalUsd,
            tpPct = tpPct,
            slPct = slPct,
            positionId = "pos-$orderNowMs",
            maxPositionNotionalUsd = cur.riskGuardrails.maxPositionNotionalUsd,
            dailyLossLimitUsd = cur.riskGuardrails.maxDailyLossUsd,
            openedAtMs = orderNowMs,
            enforceCorrelationGuard = enforceCorrelationGuard,
        )
        if (!outcome.accepted || outcome.createdPosition == null) {
            AppLog.w(LogTags.TRADE, "submitOrder REJECTED [${outcome.rejectCode}] | $action $targetSymbol — ${outcome.rejectReason}")
            val toast = if (outcome.rejectCode == "KILL_SWITCH" && cur.lang == AppLang.TH) {
                "ถูกระงับโดยปุ่มหยุดฉุกเฉิน (Kill Switch)"
            } else {
                outcome.rejectReason ?: "Order rejected"
            }
            showToast(toast)
            return false
        }
        val pos = outcome.createdPosition
        val mark = DecisionMark(
            id = "ord-${currentTimeMillis()}",
            time = cur.bars.lastOrNull()?.time ?: currentTimeMillis(),
            symbol = targetSymbol,
            price = pos.averageEntryPrice,
            action = action,
            title = "PAPER ${action.uppercase()} $targetDisplay",
            summary = "Notional $${formatPrice(pos.marketValue, 0)} | TP ${pos.takeProfit?.let { formatPrice(it) } ?: "—"} | SL ${pos.stopLoss?.let { formatPrice(it) } ?: "—"}",
        )
        applyPaperPortfolioState(outcome.state, extraMark = mark)
        persistPaperPortfolio()
        showToast("EXECUTED ${action.uppercase()} $targetDisplay @ ${formatPrice(pos.averageEntryPrice)} ($${formatPrice(pos.marketValue, 0)})")
        AppLog.i(LogTags.TRADE, "submitOrder EXECUTED | $action $targetSymbol @ ${formatPrice(pos.averageEntryPrice)} notional=${pos.marketValue} fee=${formatPrice(outcome.entryFeeUsd, 2)} tp=${pos.takeProfit} sl=${pos.stopLoss}")
        return true
    }

    fun closePosition(posId: String, closeReason: String = "MANUAL") {
        val cur = _state.value
        val outcome = QuantPaperEngine.closePaperPosition(
            portfolio = currentPaperPortfolioState(cur),
            posId = posId,
            closeReason = closeReason,
            closedAtMs = currentTimeMillis(),
            dailyLossLimitUsd = cur.riskGuardrails.maxDailyLossUsd,
        )
        if (!outcome.closed || outcome.closedPosition == null) return
        val pos = outcome.closedPosition
        val pnl = outcome.realizedNetPnlUsd
        val closeMark = DecisionMark(
            id = "cls-${currentTimeMillis()}",
            time = cur.bars.lastOrNull()?.time ?: currentTimeMillis(),
            symbol = cur.activeSymbol,
            price = pos.currentPrice,
            action = "close",
            title = "$closeReason CLOSE ${pos.symbol}",
            summary = "P&L ${formatSignedMoney(pnl)} @ ${formatPrice(pos.currentPrice)}",
        )
        applyPaperPortfolioState(outcome.state, extraMark = closeMark)
        persistPaperPortfolio()
        AppLog.i(LogTags.TRADE, "closePosition [$closeReason] | ${pos.symbol} @ ${formatPrice(pos.currentPrice)} netPnl=${formatSignedMoney(pnl)}")
        showToast("$closeReason ${pos.symbol}: ${formatSignedMoney(pnl)}")
    }

    fun resetPaperPortfolio() {
        applyPaperPortfolioState(PaperPortfolioState())
        persistPaperPortfolio()
        showToast(if (_state.value.lang == AppLang.TH) "รีเซ็ตพอร์ตจำลองเป็น $100,000 แล้ว" else "Paper portfolio reset to $100,000")
    }

    private fun updatePositionsMarkToMarket() = marketTick.updatePositionsMarkToMarket()

    fun saveRiskGuardrails(config: RiskGuardrailsConfig) {
        val clean = QuantPaperEngine.sanitizeGuardrails(config)
        TradingStorePrefsCodec.persistRiskGuardrails(json, clean)
        if (clean.killSwitchArmed) {
            autoBot.cancelJobs()
            LocalPrefs.putString("autonomy_mode", "paused")
        }
        _state.update { cur ->
            cur.copy(
                riskGuardrails = clean,
                killSwitchOn = clean.killSwitchArmed,
                autonomyMode = if (clean.killSwitchArmed) "paused" else cur.autonomyMode,
                autoBotRunning = if (clean.killSwitchArmed) false else cur.autoBotRunning,
                pendingProposal = if (clean.killSwitchArmed) null else cur.pendingProposal,
                liveSession = if (clean.killSwitchArmed) cur.liveSession.copy(pulseEnabled = false) else cur.liveSession,
                riskHud = QuantPaperEngine.computeRiskHud(
                    equity = cur.equity,
                    highWaterMark = highWaterMarkUsd,
                    dailyStartEquity = dailyStartEquityUsd,
                    existingRuleName = cur.riskHud.ruleName,
                    dailyLossLimitUsd = clean.maxDailyLossUsd,
                ),
            )
        }
        val s = stringsFor(_state.value.lang)
        showToast("${s.botRiskTitle}: $${formatPrice(clean.maxDailyLossUsd, 0)} / $${formatPrice(clean.maxPositionNotionalUsd, 0)} / ${formatPrice(clean.riskPerTradePct, 2)}%")
    }

    fun toggleKillSwitch() {
        val next = !_state.value.killSwitchOn
        AppLog.w(LogTags.APP, "Kill Switch toggled -> $next")
        val updatedCfg = _state.value.riskGuardrails.copy(killSwitchArmed = next)
        TradingStorePrefsCodec.persistRiskGuardrails(json, updatedCfg)
        if (next) {
            autoBot.cancelJobs()
            LocalPrefs.putString("autonomy_mode", "paused")
        }
        _state.update {
            it.copy(
                killSwitchOn = next,
                riskGuardrails = updatedCfg,
                autonomyMode = if (next) "paused" else it.autonomyMode,
                autoBotRunning = if (next) false else it.autoBotRunning,
                pendingProposal = if (next) null else it.pendingProposal,
                liveSession = if (next) it.liveSession.copy(pulseEnabled = false) else it.liveSession,
            )
        }
        showToast(if (next) "MASTER KILL SWITCH ARMED" else "Kill Switch Disarmed")
    }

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
