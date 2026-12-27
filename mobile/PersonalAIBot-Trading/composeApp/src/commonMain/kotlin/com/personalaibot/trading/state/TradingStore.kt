package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.OnDevicePineEngine
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.ui.screens.AlertLadderHelper
import com.personalaibot.trading.storage.PlatformFilePicker
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.IntelSummarySnapshot
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.model.LiveSessionSnapshot
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PineSignal
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.RiskHudSnapshot
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.ui.screens.AlertsHelper
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.ui.screens.WatchlistOrderHelper
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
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
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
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
    private val savedWatchlist: List<WatchlistItem> = loadWatchlist()
    private val savedAlerts: List<PriceAlertItem> = loadAlerts()
    private val savedLang: AppLang = AppLang.fromCode(LocalPrefs.getString("app_lang", "th"))
    private val savedStyle: ChartStyle = ChartStyle.fromId(LocalPrefs.getString("chart_style", "candles"))
    private val savedTf: String = LocalPrefs.getString("active_tf", "15m").ifBlank { "15m" }
    private val savedLiveModel: String = "Auto Free-Tier"
    private val savedTpmCap: Int = LocalPrefs.getString("tpm_cap", "65000").toIntOrNull()?.coerceAtLeast(5_000) ?: 65_000
    private val savedAutonomyMode: String = LocalPrefs.getString("autonomy_mode", "co-pilot").let {
        if (it in setOf("co-pilot", "full-auto", "paused")) it else "co-pilot"
    }
    private val savedPersona: AiPersonaConfig = QuantSessionCoordinator.loadPersonaConfig()
    private val savedActiveIndicators: Set<String> = loadActiveIndicators()
    private val savedCustomPines: List<CustomPineScript> = loadCustomPineScripts()
    private val savedGuardrails: RiskGuardrailsConfig = loadRiskGuardrails()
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

    private var liveFeedJob: Job? = null
    private var consecutiveMarketFailures: Int = 0
    private var searchJob: Job? = null
    private var barLoadSeq: Long = 0L
    private var mtfLoadSeq: Long = 0L
    private var loadingOlderBars: Boolean = false
    private var historyExhaustedKey: String? = null
    private var alertIdSeq: Long = 0L
    private var realizedWins = 0
    private var realizedLosses = 0
    private var grossWinUsd = 0.0
    private var grossLossUsd = 0.0
    private var highWaterMarkUsd = 100_000.0
    private var dailyStartEquityUsd = 100_000.0

    @kotlinx.serialization.Serializable
    private data class PersistedPaperPortfolio(
        val cash: Double = 100_000.0,
        val highWaterMark: Double = 100_000.0,
        val dailyStartEquity: Double = 100_000.0,
        val realizedWins: Int = 0,
        val realizedLosses: Int = 0,
        val grossWinUsd: Double = 0.0,
        val grossLossUsd: Double = 0.0,
        val positions: List<PositionItem> = emptyList(),
        val journal: JournalSnapshot = JournalSnapshot(),
    )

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

    init {
        market.setTpmLimit(savedTpmCap)
        restorePaperPortfolio()
        AppLog.i(
            LogTags.APP,
            "TradingStore init | symbol=${_state.value.activeSymbol} tf=$savedTf style=${savedStyle.id} lang=${savedLang.code} watchlist=${savedWatchlist.size} router=AutoFreeTier tpmCap=$savedTpmCap apiKey=${maskSecret(geminiApiKey)}",
        )
        _state.update { it.copy(liveSession = it.liveSession.copy(tpm = market.getTpmStatus(15))) }
        quantSession.startCollectorsAndMemory()
        startStandaloneLiveMarketLoop()
        loadActiveSymbolLiveBars(_state.value.activeSymbol, _state.value.activeTimeframe)
        refreshMtfTrends(_state.value.activeSymbol)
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

    private fun loadWatchlist(): List<WatchlistItem> {
        val raw = LocalPrefs.getString("watchlist_v1", "")
        if (raw.isNotBlank()) {
            val parsed = runCatching { json.decodeFromString<List<WatchlistItem>>(raw) }.getOrNull()
            if (!parsed.isNullOrEmpty()) return WatchlistOrderHelper.sortPinnedFirst(parsed)
        }
        return SeedMarketData.defaultWatchlist()
    }

    private fun persistWatchlist(list: List<WatchlistItem>) {
        runCatching { LocalPrefs.putString("watchlist_v1", json.encodeToString(list)) }
    }

    private fun loadAlerts(): List<PriceAlertItem> {
        val raw = LocalPrefs.getString("alerts_v1", "")
        if (raw.isNotBlank()) {
            val parsed = runCatching { json.decodeFromString<List<PriceAlertItem>>(raw) }.getOrNull()
            if (parsed != null) return parsed
        }
        return emptyList()
    }

    private fun persistAlerts(list: List<PriceAlertItem>) {
        runCatching { LocalPrefs.putString("alerts_v1", json.encodeToString(list)) }
    }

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
        val toast = when (lang) {
            AppLang.TH -> "เปลี่ยนภาษาเป็น ${lang.displayWithFlag} แล้ว"
            AppLang.ZH -> "已切换界面语言为 ${lang.displayWithFlag}"
            AppLang.VI -> "Đã đổi ngôn ngữ sang ${lang.displayWithFlag}"
            AppLang.ID -> "Bahasa diubah ke ${lang.displayWithFlag}"
            AppLang.EN -> "Switched language to ${lang.displayWithFlag}"
        }
        showToast(toast)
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

    /** Periodic standalone direct market refresh with adaptive offline backoff (8s -> 16s -> 32s -> 60s cap). */
    private fun startStandaloneLiveMarketLoop() {
        liveFeedJob?.cancel()
        liveFeedJob = scope.launch {
            while (isActive) {
                refreshWatchlistQuotesNow(silent = true)
                delay(MarketAndOfflineCoordinator.nextMarketPollDelayMs(consecutiveMarketFailures))
            }
        }
    }

    fun refreshWatchlistQuotesNow(silent: Boolean = false) {
        if (!silent && _state.value.refreshingWatchlist) return
        scope.launch {
            if (!silent) {
                _state.update { it.copy(refreshingWatchlist = true) }
            }
            try {
                val list = _state.value.watchlist
                val cryptoSyms = list.filter { it.assetClass == "crypto" || it.symbol.endsWith("USDT") }.map { it.symbol }
                val tvSyms = list.map { it.symbol }

                val updates = mutableMapOf<String, StandaloneMarketClient.LiveQuoteUpdate>()
                runCatching {
                    updates.putAll(market.fetchTradingViewGlobalQuotes(tvSyms))
                }
                runCatching {
                    market.fetchBinanceTickers(cryptoSyms).forEach { (sym, bq) ->
                        val existing = updates[sym]
                        updates[sym] = bq.copy(rating = existing?.rating)
                    }
                }

                if (updates.isNotEmpty()) {
                    consecutiveMarketFailures = 0
                    val syncMs = currentTimeMillis()
                    _state.update { cur ->
                        val nextList = MarketAndOfflineCoordinator.mergeQuoteUpdates(cur.watchlist, updates)
                        val activeQ = (updates[cur.activeSymbol.uppercase()] ?: updates[cur.activeSymbol.uppercase().substringAfter(":")])
                            ?.takeIf { it.price.isFinite() && it.price > 0.0 }
                        val nextActivePrice = activeQ?.price ?: cur.activePrice
                        val nextActiveChg = activeQ?.changePct?.takeIf { it.isFinite() } ?: cur.activeChangePct
                        val nextBars = if (activeQ != null && !cur.loadingBars && cur.bars.isNotEmpty()) {
                            val last = cur.bars.last()
                            cur.bars.dropLast(1) + last.copy(
                                close = nextActivePrice,
                                high = maxOf(last.high, nextActivePrice),
                                low = minOf(last.low, nextActivePrice),
                            )
                        } else cur.bars
                        cur.copy(
                            liveFeedOnline = true,
                            liveFeedSource = "Binance + TradingView Direct",
                            lastWatchlistSyncMs = syncMs,
                            watchlist = nextList,
                            activePrice = nextActivePrice,
                            activeChangePct = nextActiveChg,
                            activeChangeAbs = nextActivePrice * (nextActiveChg / 100.0),
                            bars = nextBars,
                        )
                    }
                    updatePositionsMarkToMarket()
                    evaluatePriceAlerts()
                    if (!silent) {
                        val msg = when (_state.value.lang) {
                            AppLang.TH -> "อัปเดตราคาสดเรียบร้อย (${updates.size} สินทรัพย์)"
                            AppLang.EN -> "Refreshed ${updates.size} live quotes"
                            AppLang.ZH -> "已刷新 ${updates.size} 个实时报价"
                            AppLang.VI -> "Đã cập nhật ${updates.size} báo giá trực tiếp"
                            AppLang.ID -> "Memperbarui ${updates.size} kuotasi langsung"
                        }
                        showToast(msg)
                    }
                } else {
                    consecutiveMarketFailures = (consecutiveMarketFailures + 1).coerceAtMost(6)
                    if (!silent) {
                        val msg = when (_state.value.lang) {
                            AppLang.TH -> "ไม่สามารถเชื่อมต่อเน็ต ใช้ข้อมูลในเครื่อง"
                            AppLang.EN -> "Network offline — using local data"
                            AppLang.ZH -> "网络离线 — 使用本地数据"
                            AppLang.VI -> "Ngoại tuyến — đang dùng dữ liệu cục bộ"
                            AppLang.ID -> "Offline — menggunakan data lokal"
                        }
                        showToast(msg)
                    }
                }
            } finally {
                if (!silent) {
                    _state.update { it.copy(refreshingWatchlist = false) }
                }
            }
        }
    }

    private fun loadActiveSymbolLiveBars(symbol: String, timeframe: String) {
        val requestSeq = ++barLoadSeq
        loadingOlderBars = false
        historyExhaustedKey = null
        _state.update { it.copy(loadingBars = true) }
        scope.launch {
            val fetched = runCatching {
                market.fetchLiveBars(symbol, timeframe, ChartHistoryPaginationHelper.INITIAL_CHART_BARS)
            }.getOrNull()
            // Ignore stale in-flight bar responses when user rapidly switches symbol/timeframe (incl. A->B->A)
            if (requestSeq != barLoadSeq) return@launch
            if (fetched != null && fetched.first.size >= 8) {
                val (bars, exchange) = fetched
                val last = bars.last().close
                val prev = bars.getOrNull(bars.size - 2)?.close ?: bars.first().open
                val chgAbs = last - prev
                val chgPct = if (prev > 0.0) (chgAbs / prev) * 100.0 else 0.0
                _state.update { cur ->
                    if (requestSeq != barLoadSeq || cur.activeSymbol != symbol || cur.activeTimeframe != timeframe) cur
                    else cur.copy(
                        liveFeedOnline = true,
                        loadingBars = false,
                        activeExchange = exchange,
                        activePrice = last,
                        activeChangeAbs = chgAbs,
                        activeChangePct = chgPct,
                        bars = bars,
                        ema20 = SeedMarketData.computeEma(bars, 20),
                        ema50 = SeedMarketData.computeEma(bars, 50),
                    )
                }
                refreshIntelForActiveSymbol()
            } else {
                _state.update { cur ->
                    if (requestSeq != barLoadSeq || cur.activeSymbol != symbol || cur.activeTimeframe != timeframe) cur
                    else cur.copy(loadingBars = false)
                }
                refreshIntelForActiveSymbol()
            }
        }
    }

    /**
     * Seamless left-edge historical pagination: when the user pans near the oldest loaded candle,
     * fetch the previous page (+500 bars, up to 3,000 total) and prepend while keeping the current
     * viewport anchored at the exact same candles (rightOffset is measured from the right edge).
     */
    fun loadMoreHistoricalBars() {
        val cur = _state.value
        val key = "${cur.activeSymbol}|${cur.activeTimeframe}"
        if (loadingOlderBars || cur.loadingBars || historyExhaustedKey == key) return
        if (cur.bars.size >= ChartHistoryPaginationHelper.MAX_HISTORY_BARS) return
        val oldestTimeMs = cur.bars.firstOrNull()?.time ?: return
        val requestSeq = barLoadSeq
        val symbol = cur.activeSymbol
        val timeframe = cur.activeTimeframe
        loadingOlderBars = true
        scope.launch {
            try {
                val older = runCatching {
                    market.fetchOlderLiveBars(
                        symbol = symbol,
                        timeframe = timeframe,
                        beforeTimeMs = oldestTimeMs,
                        limit = ChartHistoryPaginationHelper.PAGE_BACKFILL_BARS,
                    )
                }.getOrNull()
                if (requestSeq != barLoadSeq) return@launch
                if (older.isNullOrEmpty()) {
                    historyExhaustedKey = key
                    return@launch
                }
                val merged = ChartHistoryPaginationHelper.mergeOlderBars(
                    existingBars = _state.value.bars,
                    olderBars = older,
                    maxBars = ChartHistoryPaginationHelper.MAX_HISTORY_BARS,
                )
                if (merged.size <= _state.value.bars.size) {
                    historyExhaustedKey = key
                    return@launch
                }
                val added = merged.size - _state.value.bars.size
                AppLog.i(LogTags.MARKET, "Backfilled +$added older bars for $symbol $timeframe (total=${merged.size})")
                _state.update { latest ->
                    if (requestSeq != barLoadSeq || latest.activeSymbol != symbol || latest.activeTimeframe != timeframe) latest
                    else latest.copy(
                        bars = merged,
                        ema20 = SeedMarketData.computeEma(merged, 20),
                        ema50 = SeedMarketData.computeEma(merged, 50),
                    )
                }
            } finally {
                if (requestSeq == barLoadSeq) {
                    loadingOlderBars = false
                }
            }
        }
    }

    private fun refreshMtfTrends(symbol: String) {
        val requestSeq = ++mtfLoadSeq
        scope.launch {
            val htfList = listOf("15m", "1h", "4h", "1d")
            val pairs = htfList.map { tf ->
                async {
                    val fetched = runCatching { market.fetchLiveBars(symbol, tf, 64) }.getOrNull()
                    val bars = fetched?.first
                    if (bars != null && bars.size >= 20) {
                        tf to com.personalaibot.trading.ui.screens.ChartMtfHelper.classifyTrend(tf, bars).direction.name
                    } else null
                }
            }.awaitAll().filterNotNull().toMap()
            if (requestSeq != mtfLoadSeq || pairs.isEmpty()) return@launch
            _state.update { cur ->
                if (requestSeq != mtfLoadSeq || cur.activeSymbol != symbol) cur
                else cur.copy(mtfTrends = pairs, mtfSymbol = symbol)
            }
        }
    }

    fun openSymbolOnChart(item: WatchlistItem) {
        AppLog.i(LogTags.MARKET, "openSymbolOnChart | ${item.symbol} (${item.displayTitle}) px=${item.price} tf=${_state.value.activeTimeframe}")
        val sample = SeedMarketData.generateSampleBars(item.symbol, item.price, _state.value.activeTimeframe)
        _state.update { cur ->
            cur.copy(
                activeTab = BottomTab.CHART,
                activeSymbol = item.symbol,
                activeDisplaySymbol = item.displayTitle,
                activeExchange = item.exchange,
                activePrice = item.price,
                activeChangePct = item.changePct,
                activeChangeAbs = item.price * (item.changePct / 100.0),
                bars = sample,
                ema20 = SeedMarketData.computeEma(sample, 20),
                ema50 = SeedMarketData.computeEma(sample, 50),
                mtfTrends = if (cur.mtfSymbol == item.symbol) cur.mtfTrends else emptyMap(),
                mtfSymbol = item.symbol,
            )
        }
        loadActiveSymbolLiveBars(item.symbol, _state.value.activeTimeframe)
        refreshMtfTrends(item.symbol)
    }

    fun selectTimeframe(tf: String) {
        AppLog.i(LogTags.MARKET, "selectTimeframe | ${_state.value.activeSymbol} ${_state.value.activeTimeframe} -> $tf")
        LocalPrefs.putString("active_tf", tf)
        val cur = _state.value
        val placeholder = SeedMarketData.generateSampleBars(cur.activeSymbol, cur.activePrice, tf)
        _state.update {
            it.copy(
                activeTimeframe = tf,
                bars = placeholder,
                ema20 = SeedMarketData.computeEma(placeholder, 20),
                ema50 = SeedMarketData.computeEma(placeholder, 50),
            )
        }
        loadActiveSymbolLiveBars(cur.activeSymbol, tf)
    }

    // ── Watchlist Search, Add & Delete (Persisted On-Device!) ────────────────
    fun searchSymbols(query: String) {
        searchJob?.cancel()
        val q = query.trim()
        if (q.isEmpty()) {
            _state.update { it.copy(searchResults = emptyList(), searching = false) }
            return
        }
        _state.update { it.copy(searching = true) }
        searchJob = scope.launch {
            delay(220)
            val remote = runCatching { market.searchTradingViewDirect(q, 20) }.getOrNull()
            val localMatches = _state.value.watchlist
                .filter {
                    it.symbol.contains(q, ignoreCase = true) ||
                        it.displayTitle.contains(q, ignoreCase = true) ||
                        it.subtitle.contains(q, ignoreCase = true)
                }
                .map {
                    TradingViewSearchResult(
                        symbol = it.symbol,
                        ticker = it.displayTitle,
                        exchange = it.exchange,
                        description = it.subtitle,
                        market = it.feedMode,
                        close = it.price,
                        changePct = it.changePct,
                        rating = it.rating,
                    )
                }
            val merged = ((remote ?: emptyList()) + localMatches).distinctBy { it.symbol.uppercase() }
            _state.update { it.copy(searchResults = merged, searching = false) }
        }
    }

    private fun buildWatchlistItemFromSearch(res: TradingViewSearchResult): WatchlistItem =
        MarketAndOfflineCoordinator.buildWatchlistItemFromSearch(res)

    /** Add or remove a search result in the Watchlist WITHOUT forcing navigation away from search. */
    fun toggleWatchlistFromSearch(res: TradingViewSearchResult) {
        val exists = _state.value.watchlist.any { it.symbol.equals(res.symbol, ignoreCase = true) }
        if (exists) {
            removeWatchlistSymbol(res.symbol)
        } else {
            val item = buildWatchlistItemFromSearch(res)
            val next = listOf(item) + _state.value.watchlist
            _state.update { it.copy(watchlist = next) }
            persistWatchlist(next)
            showToast(if (_state.value.lang == AppLang.TH) "เพิ่ม ${item.displayTitle} เข้า Watchlist แล้ว" else "Added ${item.displayTitle} to Watchlist")
            refreshWatchlistQuotesNow(silent = true)
        }
    }

    /** Add search result (if not yet present) AND immediately open on Chart. */
    fun addSearchResultAndOpen(res: TradingViewSearchResult) {
        val existing = _state.value.watchlist.find { it.symbol.equals(res.symbol, ignoreCase = true) }
        val item = existing ?: buildWatchlistItemFromSearch(res).also { newItem ->
            val next = listOf(newItem) + _state.value.watchlist
            _state.update { it.copy(watchlist = next) }
            persistWatchlist(next)
        }
        openSymbolOnChart(item)
    }

    /** Add any custom ticker directly typed by the user (e.g., SET:ADVANC, DOGEUSDT, MSFT). */
    fun addCustomSymbol(rawInput: String) {
        val clean = rawInput.trim().uppercase()
        if (clean.isEmpty()) return
        val existing = _state.value.watchlist.find {
            it.symbol.equals(clean, ignoreCase = true) || it.displayTitle.equals(clean, ignoreCase = true)
        }
        if (existing != null) {
            showToast(if (_state.value.lang == AppLang.TH) "${existing.displayTitle} อยู่ในรายการแล้ว" else "${existing.displayTitle} is already in Watchlist")
            return
        }
        val syntheticRes = TradingViewSearchResult(
            symbol = clean,
            ticker = clean.substringAfter(":"),
            exchange = if (clean.contains(":")) clean.substringBefore(":") else if (clean.endsWith("USDT")) "BINANCE" else "LIVE",
            description = "$clean · Custom Watchlist",
            close = 100.0,
            changePct = 0.0,
        )
        val item = buildWatchlistItemFromSearch(syntheticRes)
        val next = listOf(item) + _state.value.watchlist
        _state.update { it.copy(watchlist = next) }
        persistWatchlist(next)
        showToast(if (_state.value.lang == AppLang.TH) "เพิ่ม ${item.displayTitle} แล้ว" else "Added ${item.displayTitle}")
        refreshWatchlistQuotesNow(silent = true)
    }

    fun removeWatchlistSymbol(symbol: String) {
        val cur = _state.value.watchlist
        if (cur.size <= 1) {
            showToast(if (_state.value.lang == AppLang.TH) "ต้องมีอย่างน้อย 1 สินทรัพย์ในรายการ" else "Keep at least 1 asset in Watchlist")
            return
        }
        val removed = cur.find { it.symbol.equals(symbol, ignoreCase = true) }
        val next = cur.filterNot { it.symbol.equals(symbol, ignoreCase = true) }
        _state.update { it.copy(watchlist = next) }
        persistWatchlist(next)
        removed?.let {
            showToast(if (_state.value.lang == AppLang.TH) "ลบ ${it.displayTitle} ออกจากรายการแล้ว" else "Removed ${it.displayTitle} from Watchlist")
        }
    }

    fun toggleWatchlistPin(symbol: String) {
        val cur = _state.value.watchlist
        val next = WatchlistOrderHelper.togglePinned(cur, symbol)
        val toggled = next.find { it.symbol.equals(symbol, ignoreCase = true) } ?: return
        _state.update { it.copy(watchlist = next) }
        persistWatchlist(next)
        val msg = when (_state.value.lang) {
            AppLang.TH -> if (toggled.pinned) "ปักหมุด ${toggled.displayTitle} ไว้บนสุดแล้ว" else "ยกเลิกปักหมุด ${toggled.displayTitle}"
            AppLang.EN -> if (toggled.pinned) "Pinned ${toggled.displayTitle} to top" else "Unpinned ${toggled.displayTitle}"
            AppLang.ZH -> if (toggled.pinned) "已置顶 ${toggled.displayTitle}" else "已取消置顶 ${toggled.displayTitle}"
            AppLang.VI -> if (toggled.pinned) "Đã ghim ${toggled.displayTitle} lên đầu" else "Đã bỏ ghim ${toggled.displayTitle}"
            AppLang.ID -> if (toggled.pinned) "Menyematkan ${toggled.displayTitle} ke atas" else "Batal sematkan ${toggled.displayTitle}"
        }
        showToast(msg)
    }

    fun moveWatchlistSymbol(symbol: String, delta: Int) {
        val cur = _state.value
        val next = WatchlistOrderHelper.moveInCategory(cur.watchlist, symbol, cur.activeCategory, delta)
        if (next === cur.watchlist) return
        _state.update { it.copy(watchlist = next) }
        persistWatchlist(next)
    }

    // ── On-Device Intel 360° & Quant Strategy Engine ─────────────────────────
    fun refreshIntelForActiveSymbol() {
        val cur = _state.value
        val bars = cur.bars
        val rsiLocal = SeedMarketData.computeRsi14(bars)
        val (sup, res) = SeedMarketData.computeSupportResistance(bars)
        val ema20 = cur.ema20.lastOrNull()
        val ema50 = cur.ema50.lastOrNull()
        val trend = when {
            ema20 != null && ema50 != null && cur.activePrice > ema20 && ema20 > ema50 -> "STRONG_BUY"
            ema20 != null && ema50 != null && cur.activePrice < ema20 && ema20 < ema50 -> "STRONG_SELL"
            ema20 != null && cur.activePrice >= ema20 -> "BUY"
            ema20 != null && cur.activePrice < ema20 -> "SELL"
            else -> "NEUTRAL"
        }

        // Immediate on-device calculation first
        _state.update {
            it.copy(
                intelSummary = IntelSummarySnapshot(
                    symbol = cur.activeDisplaySymbol,
                    tvRating = trend,
                    tvRsi = rsiLocal,
                    tvEma20 = ema20,
                    tvEma50 = ema50,
                    supportLevel = sup,
                    resistanceLevel = res,
                    trendBias = trend,
                    edgeSummary = listOf(
                        "Support (40-bar): ${formatPrice(sup)}",
                        "Resistance (40-bar): ${formatPrice(res)}",
                        "RSI(14): ${rsiLocal?.let { r -> formatPrice(r, 1) } ?: "—"}",
                    ),
                ),
            )
        }

        // Enrich with live TradingView Scanner TA directly on-device
        scope.launch {
            val tv = runCatching { market.fetchTradingViewTaDirect(cur.activeSymbol) }.getOrNull()
            if (tv != null) {
                _state.update { st ->
                    if (st.activeSymbol != cur.activeSymbol) st
                    else st.copy(
                        intelSummary = tv.copy(
                            supportLevel = sup,
                            resistanceLevel = res,
                            edgeSummary = listOf(
                                "Support (40-bar): ${formatPrice(sup)}",
                                "Resistance (40-bar): ${formatPrice(res)}",
                                "TradingView Rating: ${tv.tvRating}",
                            ),
                        ),
                    )
                }
            }
        }
    }

    fun runPineStrategy(strategyId: String) {
        val cur = _state.value
        val bars = cur.bars
        if (bars.size < 25) return
        val last = bars.last()
        val ema20 = cur.ema20.lastOrNull() ?: last.close
        val ema50 = cur.ema50.lastOrNull() ?: last.close
        val rsi = SeedMarketData.computeRsi14(bars) ?: 50.0
        val (sup, res) = SeedMarketData.computeSupportResistance(bars, 20)

        val (action, reason) = when (strategyId) {
            "smc-bos-breakout" -> {
                if (last.close >= res * 0.998) "buy" to "SMC Bullish BOS above ${formatPrice(res)}"
                else if (last.close <= sup * 1.002) "sell" to "SMC Bearish BOS below ${formatPrice(sup)}"
                else if (last.close >= ema20) "buy" to "Bullish Order Block hold above EMA20"
                else "sell" to "Bearish Mitigation below EMA20"
            }
            "mean-rev-bands" -> {
                if (rsi <= 35.0) "buy" to "Oversold RSI(${formatPrice(rsi, 1)}) reversal bounce"
                else if (rsi >= 65.0) "sell" to "Overbought RSI(${formatPrice(rsi, 1)}) pullback"
                else if (last.close < ema20) "buy" to "Mean reversion below EMA20"
                else "sell" to "Mean reversion above EMA20"
            }
            else -> {
                if (last.close > ema20 && ema20 >= ema50) "buy" to "EMA 20/50 Bullish Cross · RSI ${formatPrice(rsi, 1)}"
                else "sell" to "EMA 20/50 Bearish Trend · RSI ${formatPrice(rsi, 1)}"
            }
        }

        val sig = PineSignal(action = action, price = last.close, time = last.time, message = reason)
        val mark = DecisionMark(
            id = "dm-${currentTimeMillis()}",
            time = last.time,
            symbol = cur.activeSymbol,
            price = last.close,
            action = action,
            title = "${strategyId.uppercase()} ${action.uppercase()}",
            summary = reason,
        )
        _state.update {
            it.copy(
                latestPineSignal = sig,
                decisionMarks = (it.decisionMarks + mark).takeLast(30),
            )
        }
        showToast("${action.uppercase()} ${cur.activeDisplaySymbol} @ ${formatPrice(last.close)} — $reason")
    }

    // ── On-Device Paper Portfolio, OCO Brackets, Persistence & Prop Risk Gate ──
    private fun persistPaperPortfolio() {
        val cur = _state.value
        runCatching {
            val payload = PersistedPaperPortfolio(
                cash = cur.cash,
                highWaterMark = highWaterMarkUsd,
                dailyStartEquity = dailyStartEquityUsd,
                realizedWins = realizedWins,
                realizedLosses = realizedLosses,
                grossWinUsd = grossWinUsd,
                grossLossUsd = grossLossUsd,
                positions = cur.positions,
                journal = cur.journal,
            )
            LocalPrefs.putString("paper_portfolio_v1", json.encodeToString(payload))
        }.onFailure {
            AppLog.w(LogTags.TRADE, "persistPaperPortfolio failed: ${it.message}")
        }
    }

    private fun restorePaperPortfolio() {
        val raw = LocalPrefs.getString("paper_portfolio_v1", "")
        if (raw.isBlank()) return
        runCatching {
            val saved = json.decodeFromString<PersistedPaperPortfolio>(raw)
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
        }.onFailure {
            AppLog.w(LogTags.TRADE, "restorePaperPortfolio failed: ${it.message}")
        }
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

    private fun updatePositionsMarkToMarket() {
        val cur = _state.value
        if (cur.positions.isEmpty()) return
        val priceBySym = buildMap<String, Double> {
            cur.watchlist.forEach {
                put(it.displayTitle.uppercase(), it.price)
                put(it.symbol.uppercase(), it.price)
            }
            put(cur.activeDisplaySymbol.uppercase(), cur.activePrice)
            put(cur.activeSymbol.uppercase(), cur.activePrice)
        }
        val mtm = QuantPaperEngine.markToMarket(
            portfolio = currentPaperPortfolioState(cur),
            priceBySymbolUpper = priceBySym,
            dailyLossLimitUsd = cur.riskGuardrails.maxDailyLossUsd,
        )
        applyPaperPortfolioState(mtm.state)
        mtm.triggeredCloses.forEach { (id, reason) -> closePosition(id, closeReason = reason) }
    }

    private fun loadRiskGuardrails(): RiskGuardrailsConfig {
        val raw = LocalPrefs.getString("risk_guardrails_v1", "")
        if (raw.isBlank()) return RiskGuardrailsConfig()
        return runCatching {
            QuantPaperEngine.sanitizeGuardrails(json.decodeFromString<RiskGuardrailsConfig>(raw))
        }.getOrDefault(RiskGuardrailsConfig())
    }

    private fun persistRiskGuardrails(cfg: RiskGuardrailsConfig) {
        runCatching { LocalPrefs.putString("risk_guardrails_v1", json.encodeToString(cfg)) }
    }

    fun saveRiskGuardrails(config: RiskGuardrailsConfig) {
        val clean = QuantPaperEngine.sanitizeGuardrails(config)
        persistRiskGuardrails(clean)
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
        persistRiskGuardrails(updatedCfg)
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

    // ── Indicator Library & Custom `.pine` Script Management ────────────────
    private fun loadActiveIndicators(): Set<String> {
        val raw = LocalPrefs.getString("active_indicators_v1", "")
        if (raw.isBlank()) return setOf("ema-20-50", "volume")
        return raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    }

    private fun persistActiveIndicators(ids: Set<String>) {
        LocalPrefs.putString("active_indicators_v1", ids.joinToString(","))
    }

    private fun loadCustomPineScripts(): List<CustomPineScript> {
        val raw = LocalPrefs.getString("custom_pine_scripts_v1", "")
        if (raw.isBlank()) return emptyList()
        return try {
            json.decodeFromString<List<CustomPineScript>>(raw)
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistCustomPineScripts(list: List<CustomPineScript>) {
        try {
            // Cap persisted source per script to 180KB so SharedPreferences stays fast on Android
            val safe = list.map {
                if (it.source.length > 180_000) it.copy(source = compactPineForStorage(it.source)) else it
            }
            LocalPrefs.putString("custom_pine_scripts_v1", json.encodeToString(safe))
        } catch (e: Exception) {
            AppLog.w(LogTags.APP, "persistCustomPineScripts failed: ${e.message}")
        }
    }

    private fun compactPineForStorage(src: String): String =
        MarketAndOfflineCoordinator.compactPineForStorage(src)

    fun toggleIndicator(indicatorId: String) {
        val cur = _state.value.activeIndicatorIds
        val next = if (indicatorId in cur) cur - indicatorId else cur + indicatorId
        _state.update { it.copy(activeIndicatorIds = next) }
        persistActiveIndicators(next)
        val label = IndicatorEngine.catalog.find { it.id == indicatorId }?.shortName
            ?: _state.value.customPineScripts.find { it.id == indicatorId }?.name
            ?: indicatorId
        val added = indicatorId in next
        AppLog.i(LogTags.APP, "Indicator ${if (added) "ENABLED" else "DISABLED"}: $indicatorId (total=${next.size})")
        showToast(
            if (added) "+ $label (${next.size})"
            else "− $label",
        )
    }

    fun clearAllIndicators() {
        _state.update { it.copy(activeIndicatorIds = emptySet()) }
        persistActiveIndicators(emptySet())
        showToast("Cleared chart indicators")
    }

    fun importPineFromDeviceFile(onImported: (CustomPineScript?) -> Unit = {}) {
        PlatformFilePicker.pickPineFile { picked ->
            if (picked == null) {
                onImported(null)
                return@pickPineFile
            }
            val script = importPineSource(picked.fileName, picked.content)
            onImported(script)
        }
    }

    fun importPineSource(fileName: String, source: String): CustomPineScript? {
        val cleanSrc = source.trim()
        if (cleanSrc.isEmpty()) {
            showToast("Pine Script is empty")
            return null
        }
        val meta = OnDevicePineEngine.parseMetadata(cleanSrc, fileName)
        val slug = meta.title
            .lowercase()
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')
            .take(36)
            .ifBlank { "pine-${currentTimeMillis() % 10_000}" }
        val id = "pine-$slug"
        val entry = CustomPineScript(
            id = id,
            name = meta.title,
            fileName = fileName.ifBlank { "$slug.pine" },
            source = cleanSrc,
            overlay = meta.overlay,
            addedAt = currentTimeMillis(),
        )
        val updatedScripts = listOf(entry) + _state.value.customPineScripts.filterNot { it.id == id }
        val updatedActive = _state.value.activeIndicatorIds + id
        _state.update {
            it.copy(
                customPineScripts = updatedScripts,
                activeIndicatorIds = updatedActive,
            )
        }
        persistCustomPineScripts(updatedScripts)
        persistActiveIndicators(updatedActive)
        AppLog.i(
            LogTags.APP,
            "Imported Custom Pine Script: id=$id name='${entry.name}' chars=${cleanSrc.length} features=${meta.detectedFeatures.joinToString()}",
        )
        showToast("✓ Imported ${entry.name} (${meta.detectedFeatures.take(2).joinToString(", ")})")
        return entry
    }

    fun deleteCustomPineScript(id: String) {
        val updatedScripts = _state.value.customPineScripts.filterNot { it.id == id }
        val updatedActive = _state.value.activeIndicatorIds - id
        _state.update {
            it.copy(
                customPineScripts = updatedScripts,
                activeIndicatorIds = updatedActive,
            )
        }
        persistCustomPineScripts(updatedScripts)
        persistActiveIndicators(updatedActive)
        showToast("Deleted custom Pine script")
    }

    // ── On-Device Price Alerts (delegated to AlertMutationsCoordinator) ─────
    fun addPriceAlert(symbol: String, condition: String, targetPrice: Double, note: String) {
        val res = AlertMutationsCoordinator.createAlert(
            existing = _state.value.alerts,
            symbol = symbol,
            fallbackSymbol = _state.value.activeSymbol,
            condition = condition,
            targetPrice = targetPrice,
            note = note,
            alertId = "al-${currentTimeMillis()}-${++alertIdSeq}",
        ) ?: run {
            showToast(stringsFor(_state.value.lang).alertsInvalidPrice)
            return
        }
        val (next, alert) = res
        val dec = if (alert.targetPrice < 10.0) 5 else 2
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        showToast("Alert set: ${alert.symbol} ${alert.condition} ${formatPrice(alert.targetPrice, dec)}")
    }

    fun addPriceAlertLadder(symbol: String, levels: List<AlertLadderLevel>, skippedCount: Int = 0) {
        val lang = _state.value.lang
        val nowMs = currentTimeMillis()
        val (next, created) = AlertMutationsCoordinator.createAlertLadder(
            existing = _state.value.alerts,
            symbol = symbol,
            fallbackSymbol = _state.value.activeSymbol,
            levels = levels,
            idFactory = { "al-$nowMs-${++alertIdSeq}" },
        )
        if (created.isEmpty()) {
            val msg = when (lang) {
                AppLang.TH -> "มีแจ้งเตือน S/R ครบทุกระดับแล้ว"
                AppLang.EN -> "All S/R ladder alerts already exist"
                AppLang.ZH -> "S/R 阶梯提醒已全部存在"
                AppLang.VI -> "Tất cả cảnh báo bậc thang S/R đã tồn tại"
                AppLang.ID -> "Semua alert tangga S/R sudah ada"
            }
            showToast(msg)
            return
        }
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val added = created.size
        val toast = when (lang) {
            AppLang.TH -> if (skippedCount > 0) "เพิ่มแจ้งเตือน S/R $added ระดับ (ข้ามซ้ำ $skippedCount)" else "เพิ่มแจ้งเตือน S/R $added ระดับแล้ว"
            AppLang.EN -> if (skippedCount > 0) "Added $added S/R alerts (skipped $skippedCount dup)" else "Added $added S/R ladder alerts"
            AppLang.ZH -> if (skippedCount > 0) "已添加 $added 个 S/R 提醒 (跳过 $skippedCount 个重复)" else "已添加 $added 个 S/R 阶梯提醒"
            AppLang.VI -> if (skippedCount > 0) "Đã thêm $added cảnh báo S/R (bỏ qua $skippedCount trùng)" else "Đã thêm $added cảnh báo bậc thang S/R"
            AppLang.ID -> if (skippedCount > 0) "Menambah $added alert S/R (lewati $skippedCount duplikat)" else "Menambah $added alert tangga S/R"
        }
        showToast(toast)
    }

    fun toggleAlert(id: String) {
        val next = AlertMutationsCoordinator.toggleAlert(_state.value.alerts, id)
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
    }

    fun rearmAlert(id: String) {
        val (next, rearmed) = AlertMutationsCoordinator.rearmAlert(_state.value.alerts, id)
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        rearmed?.let {
            val s = stringsFor(_state.value.lang)
            val dec = if (it.targetPrice < 10.0) 5 else 2
            showToast("${s.alertsRearmBtn}: ${it.symbol} ${it.condition} ${formatPrice(it.targetPrice, dec)}")
        }
    }

    fun updatePriceAlert(id: String, condition: String, targetPrice: Double, note: String) {
        val s = stringsFor(_state.value.lang)
        if (!targetPrice.isFinite() || targetPrice <= 0.0) {
            showToast(s.alertsInvalidPrice)
            return
        }
        val (next, updatedItem) = AlertMutationsCoordinator.updateAlert(_state.value.alerts, id, condition, targetPrice, note)
        if (updatedItem == null) return
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val dec = if (targetPrice < 10.0) 5 else 2
        showToast("${s.alertsSaveBtn}: ${updatedItem.symbol} ${updatedItem.condition} ${formatPrice(targetPrice, dec)}")
    }

    fun deleteAlert(id: String) {
        val next = AlertMutationsCoordinator.deleteAlert(_state.value.alerts, id)
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
    }

    fun clearTriggeredAlerts() {
        val before = _state.value.alerts
        val next = AlertsHelper.clearTriggered(before)
        val removed = before.size - next.size
        if (removed <= 0) return
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val s = stringsFor(_state.value.lang)
        showToast("✓ ${s.alertsClearTriggered} ($removed)")
    }

    fun pauseAllActiveAlerts() {
        val before = _state.value.alerts
        val changed = before.count { it.active && !it.triggered }
        if (changed <= 0) return
        val next = AlertsHelper.pauseAllActive(before)
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val msg = when (_state.value.lang) {
            AppLang.TH -> "พักการแจ้งเตือนทั้งหมดแล้ว ($changed)"
            AppLang.EN -> "Paused $changed active alert(s)"
            AppLang.ZH -> "已暂停 $changed 个启用提醒"
            AppLang.VI -> "Đã tạm dừng $changed cảnh báo"
            AppLang.ID -> "Menjeda $changed alert aktif"
        }
        showToast(msg)
    }

    fun resumeAllPausedAlerts() {
        val before = _state.value.alerts
        val changed = before.count { !it.active && !it.triggered }
        if (changed <= 0) return
        val next = AlertsHelper.resumeAllPaused(before)
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val msg = when (_state.value.lang) {
            AppLang.TH -> "เปิดการแจ้งเตือนที่พักไว้แล้ว ($changed)"
            AppLang.EN -> "Resumed $changed paused alert(s)"
            AppLang.ZH -> "已恢复 $changed 个已暂停提醒"
            AppLang.VI -> "Đã bật lại $changed cảnh báo"
            AppLang.ID -> "Melanjutkan $changed alert terjeda"
        }
        showToast(msg)
    }

    fun notifyAlertsExported() {
        val s = stringsFor(_state.value.lang)
        showToast("✓ ${s.alertsExportCopied}")
    }

    // ── Delegated App Updater (`AppUpdateCoordinator`) ───────────────────────
    fun checkForAppUpdate(silent: Boolean = false) = appUpdater.checkForAppUpdate(silent)
    fun downloadAndInstallAppUpdate() = appUpdater.downloadAndInstallAppUpdate()
    fun installDownloadedApk() = appUpdater.installDownloadedApk()
    fun openGitHubReleasesPage() = appUpdater.openGitHubReleasesPage()

    private fun evaluatePriceAlerts() {
        val cur = _state.value
        val priceBySym = cur.watchlist.associate { it.symbol.uppercase() to it.price } +
            mapOf(cur.activeSymbol.uppercase() to cur.activePrice, cur.activeDisplaySymbol.uppercase() to cur.activePrice)

        val outcome = AlertMutationsCoordinator.evaluateTriggers(cur.alerts, priceBySym)
        val fired = outcome.firedAlert ?: return
        AppLog.i(LogTags.TRADE, "Price Alert TRIGGERED | ${fired.symbol} ${fired.condition} ${fired.targetPrice}")
        _state.update { it.copy(alerts = outcome.nextAlerts) }
        persistAlerts(outcome.nextAlerts)
        showToast("ALERT TRIGGERED: ${fired.note}")
    }
}
