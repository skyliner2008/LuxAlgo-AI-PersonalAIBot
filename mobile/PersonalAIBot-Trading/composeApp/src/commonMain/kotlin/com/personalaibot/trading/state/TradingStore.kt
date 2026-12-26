package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.OnDevicePineEngine
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.ui.screens.AlertLadderHelper
import com.personalaibot.trading.ui.screens.AlertLadderLevel
import com.personalaibot.trading.memory.FiveLayerMemoryEngine
import com.personalaibot.trading.memory.GeminiCloudEmbeddingProvider
import com.personalaibot.trading.memory.PlatformOnnxRuntime
import com.personalaibot.trading.storage.PlatformFilePicker
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.AgentStageItem
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.IntelSummarySnapshot
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.model.LiveInsightItem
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
import com.personalaibot.trading.model.ToolTraceItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.ui.screens.AlertsHelper
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.ui.screens.WatchlistOrderHelper
import com.personalaibot.trading.ui.screens.WatchlistScannerHelper
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.update.AppUpdateHelper
import com.personalaibot.trading.update.AppUpdateState
import com.personalaibot.trading.update.AppUpdateStatus
import com.personalaibot.trading.update.PlatformAppUpdater
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.voice.GeminiLiveSpeechReader
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import com.personalaibot.trading.voice.GeminiLiveVoiceSession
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
import kotlin.math.abs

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
    private val cloudEmbedder = GeminiCloudEmbeddingProvider(market.httpClient, market.jsonSerializer) { geminiApiKey }
    private val memoryEngine = FiveLayerMemoryEngine(cloudEmbedder)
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
    private val savedPersona: AiPersonaConfig = loadPersonaConfig()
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

    private var pulseJob: Job? = null
    private var autoBotJob: Job? = null
    private var liveFeedJob: Job? = null
    private var searchJob: Job? = null
    private var barLoadSeq: Long = 0L
    private var mtfLoadSeq: Long = 0L
    private var loadingOlderBars: Boolean = false
    private var historyExhaustedKey: String? = null
    private var memorySearchSeq: Long = 0L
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

    private val voiceSession = GeminiLiveVoiceSession(
        scope = scope,
        onTurnCompleted = { userText, aiText, modelUsed, _ ->
            handleCompletedVoiceTurn(userText, aiText, modelUsed)
        },
        onTokensUsed = { delta ->
            market.recordExternalTokens(delta)
            _state.update { st ->
                st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
            }
        },
    )

    private val speechReader = GeminiLiveSpeechReader(
        scope = scope,
        onTokensUsed = { delta ->
            market.recordExternalTokens(delta)
            _state.update { st ->
                st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
            }
        },
        onErrorToast = { msg -> showToast(msg) },
    )

    init {
        market.setTpmLimit(savedTpmCap)
        restorePaperPortfolio()
        AppLog.i(
            LogTags.APP,
            "TradingStore init | symbol=${_state.value.activeSymbol} tf=$savedTf style=${savedStyle.id} lang=${savedLang.code} watchlist=${savedWatchlist.size} router=AutoFreeTier tpmCap=$savedTpmCap apiKey=${maskSecret(geminiApiKey)}",
        )
        _state.update { it.copy(liveSession = it.liveSession.copy(tpm = market.getTpmStatus(15))) }
        scope.launch {
            voiceSession.voiceState.collect { vs ->
                _state.update { it.copy(voiceLive = vs) }
            }
        }
        scope.launch {
            speechReader.state.collect { sr ->
                _state.update {
                    it.copy(
                        speakingMessageId = sr.speakingMessageId,
                        speakingMessageLoading = sr.loading,
                    )
                }
            }
        }
        startStandaloneLiveMarketLoop()
        loadActiveSymbolLiveBars(_state.value.activeSymbol, _state.value.activeTimeframe)
        refreshMtfTrends(_state.value.activeSymbol)
        initFiveLayerMemory()
        scope.launch {
            delay(4_500L)
            checkForAppUpdate(silent = true)
        }
    }

    private fun initFiveLayerMemory() {
        // Observe LocalOnnx (EmbeddingGemma 2 Q4) state flows
        scope.launch {
            PlatformOnnxRuntime.downloadProgress.collect { p ->
                _state.update { it.copy(onnxDownloadProgress = p) }
            }
        }
        scope.launch {
            PlatformOnnxRuntime.statusMessage.collect { msg ->
                _state.update { it.copy(onnxStatus = msg) }
            }
        }
        scope.launch {
            PlatformOnnxRuntime.isModelLoaded.collect { loaded ->
                _state.update { it.copy(onnxLoaded = loaded) }
                if (loaded) {
                    val reembedded = memoryEngine.backfillEmbeddings()
                    if (reembedded > 0) {
                        showToast(if (_state.value.lang == AppLang.TH) "Re-embed ความจำ $reembedded รายการเข้า EmbeddingGemma 2 แล้ว" else "Re-embedded $reembedded facts into EmbeddingGemma 2")
                    }
                    refreshMemoryStats()
                }
            }
        }
        scope.launch {
            // Load Layer 2 Working Memory chat history from SQLite across app restarts
            val recentWorking = memoryEngine.loadRecentWorking(30)
            if (recentWorking.isNotEmpty()) {
                val restored = recentWorking.map { row ->
                    ChatMessageItem(
                        id = "db-${row.id}",
                        role = row.role,
                        content = row.content,
                        createdAt = "",
                        providerUsed = row.providerUsed,
                        modelUsed = row.modelUsed,
                    )
                }
                _state.update { it.copy(chatMessages = restored) }
                AppLog.i(LogTags.MEMORY, "Restored ${restored.size} messages from Layer 2 SQLite Working Memory")
            }
            PlatformOnnxRuntime.initIfDownloaded()
            refreshMemoryStats()
            // Silently backfill any pending vectors into active space (LocalOnnx or Cloud)
            memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
        }
    }

    private fun loadPersonaConfig(): AiPersonaConfig = AiPersonaConfig(
        agentName = LocalPrefs.getString("persona_agent_name", "PersonalAIBot").ifBlank { "PersonalAIBot" },
        userName = LocalPrefs.getString("persona_user_name", ""),
        voiceName = GeminiVoiceCatalog.sanitize(LocalPrefs.getString("persona_voice", "Fola")),
        gender = LocalPrefs.getString("persona_gender", "male").let { if (it in setOf("male", "female", "neutral")) it else "male" },
        politeness = LocalPrefs.getString("persona_politeness", "khrap").let { if (it in setOf("khrap", "kha", "casual")) it else "khrap" },
        aiLanguage = LocalPrefs.getString("persona_ai_lang", "auto").ifBlank { "auto" },
        tradingStyle = LocalPrefs.getString("persona_trading_style", "SMC / ICT 15m").ifBlank { "SMC / ICT 15m" },
        riskRule = LocalPrefs.getString("persona_risk_rule", "Max 1% risk/trade").ifBlank { "Max 1% risk/trade" },
    )

    private fun refreshMemoryStats() {
        scope.launch {
            val stats = memoryEngine.getStats()
            val core = memoryEngine.getCoreMemoryMap()
            val preview = memoryEngine.listCuratedFacts(25)
            val graphEdges = memoryEngine.listGraphRelations(60)
            _state.update { st ->
                // Merge existing SQLite Layer 1 Core Identity into Persona if LocalPrefs wasn't populated yet
                val p = st.aiPersona
                val mergedPersona = p.copy(
                    userName = p.userName.ifBlank { core["user_name"].orEmpty() },
                    agentName = if (p.agentName == "PersonalAIBot" && !core["agent_name"].isNullOrBlank()) core["agent_name"]!! else p.agentName,
                    tradingStyle = if (p.tradingStyle == "SMC / ICT 15m" && !core["trading_style"].isNullOrBlank()) core["trading_style"]!! else p.tradingStyle,
                    riskRule = if (p.riskRule == "Max 1% risk/trade" && !core["risk_rule"].isNullOrBlank()) core["risk_rule"]!! else p.riskRule,
                )
                st.copy(
                    memoryStats = stats,
                    coreIdentity = core,
                    archivalFactsPreview = preview,
                    graphEdgesPreview = graphEdges,
                    aiPersona = mergedPersona,
                )
            }
        }
    }

    fun saveAiPersona(persona: AiPersonaConfig) {
        val clean = persona.copy(
            agentName = persona.agentName.trim().ifBlank { "PersonalAIBot" },
            userName = persona.userName.trim(),
            voiceName = GeminiVoiceCatalog.sanitize(persona.voiceName),
            gender = if (persona.gender in setOf("male", "female", "neutral")) persona.gender else "male",
            politeness = if (persona.politeness in setOf("khrap", "kha", "casual")) persona.politeness else "khrap",
            aiLanguage = persona.aiLanguage.trim().lowercase().ifBlank { "auto" },
            tradingStyle = persona.tradingStyle.trim().ifBlank { "SMC / ICT 15m" },
            riskRule = persona.riskRule.trim().ifBlank { "Max 1% risk/trade" },
        )
        LocalPrefs.putString("persona_agent_name", clean.agentName)
        LocalPrefs.putString("persona_user_name", clean.userName)
        LocalPrefs.putString("persona_voice", clean.voiceName)
        LocalPrefs.putString("persona_gender", clean.gender)
        LocalPrefs.putString("persona_politeness", clean.politeness)
        LocalPrefs.putString("persona_ai_lang", clean.aiLanguage)
        LocalPrefs.putString("persona_trading_style", clean.tradingStyle)
        LocalPrefs.putString("persona_risk_rule", clean.riskRule)

        AppLog.i(
            LogTags.APP,
            "AI Persona saved | name=${clean.agentName} user=${clean.userName} voice=${clean.voiceName} gender=${clean.gender} politeness=${clean.politeness} aiLang=${clean.aiLanguage}",
        )
        _state.update { st ->
            st.copy(
                aiPersona = clean,
                liveSession = st.liveSession.copy(voice = clean.voiceName),
            )
        }
        scope.launch {
            memoryEngine.setIdentityProfile(clean.userName, clean.agentName, clean.tradingStyle, clean.riskRule)
            refreshMemoryStats()
        }
        val msg = when (_state.value.lang) {
            AppLang.TH -> "บันทึกตัวตน AI: ${clean.agentName} (เสียง ${clean.voiceName})"
            AppLang.ZH -> "已保存 AI 人设: ${clean.agentName} (音色 ${clean.voiceName})"
            AppLang.VI -> "Đã lưu danh tính AI: ${clean.agentName} (giọng ${clean.voiceName})"
            AppLang.ID -> "Persona AI disimpan: ${clean.agentName} (suara ${clean.voiceName})"
            AppLang.EN -> "Saved AI Persona: ${clean.agentName} (Voice: ${clean.voiceName})"
        }
        showToast(msg)
    }

    fun previewAiPersonaVoice(persona: AiPersonaConfig) {
        if (_state.value.voiceLive.active) {
            voiceSession.stop()
        }
        speechReader.previewVoice(
            persona = persona,
            uiLang = _state.value.lang,
            apiKey = geminiApiKey,
        )
    }

    fun saveCoreIdentity(userName: String, agentName: String, tradingStyle: String, riskRule: String) {
        val updated = _state.value.aiPersona.copy(
            userName = userName.trim(),
            agentName = agentName.trim().ifBlank { _state.value.aiPersona.agentName },
            tradingStyle = tradingStyle.trim().ifBlank { "SMC / ICT 15m" },
            riskRule = riskRule.trim().ifBlank { "Max 1% risk/trade" },
        )
        saveAiPersona(updated)
    }

    fun archiveCustomTradingFact(fact: String) {
        val clean = fact.trim()
        if (clean.isEmpty()) return
        scope.launch {
            memoryEngine.archiveFact(clean, sourceRole = "user", importance = 0.9f)
            memoryEngine.updateKnowledgeGraphFromTurn(clean, _state.value.activeDisplaySymbol)
            refreshMemoryStats()
            val q = _state.value.memorySearchQuery
            if (q.isNotBlank()) searchArchivalMemory(q)
            val msg = when (_state.value.lang) {
                AppLang.TH -> "บันทึกเข้า Archival Memory (768d) แล้ว"
                AppLang.EN -> "Archived to Long-Term Memory (768d)"
                AppLang.ZH -> "已保存至长期档案记忆 (768d)"
                AppLang.VI -> "Đã lưu vào bộ nhớ lưu trữ (768d)"
                AppLang.ID -> "Disimpan ke Memori Arsip (768d)"
            }
            showToast(msg)
        }
    }

    fun searchArchivalMemory(query: String) {
        val seq = ++memorySearchSeq
        val clean = query.trim()
        _state.update { it.copy(memorySearchQuery = query, memorySearching = clean.isNotEmpty()) }
        if (clean.isEmpty()) {
            _state.update { it.copy(memorySearchResults = emptyList(), memorySearching = false) }
            return
        }
        scope.launch {
            val hits = memoryEngine.searchMemoryInteractive(clean, limit = 10)
            if (seq != memorySearchSeq) return@launch
            _state.update { it.copy(memorySearchResults = hits, memorySearching = false) }
        }
    }

    fun deleteArchivalFact(id: Long) {
        scope.launch {
            val deleted = memoryEngine.deleteFact(id)
            if (deleted) {
                _state.update { st ->
                    st.copy(
                        archivalFactsPreview = st.archivalFactsPreview.filterNot { it.id == id },
                        memorySearchResults = st.memorySearchResults.filterNot { it.id == id },
                    )
                }
                refreshMemoryStats()
                val msg = when (_state.value.lang) {
                    AppLang.TH -> "ลบความจำรายการ #$id แล้ว"
                    AppLang.EN -> "Deleted archival fact #$id"
                    AppLang.ZH -> "已删除记忆条目 #$id"
                    AppLang.VI -> "Đã xóa mục ký ức #$id"
                    AppLang.ID -> "Fakta arsip #$id dihapus"
                }
                showToast(msg)
            }
        }
    }

    fun deleteGraphEdge(id: Long) {
        scope.launch {
            val removed = memoryEngine.deleteGraphRelation(id)
            if (removed) {
                _state.update { st ->
                    st.copy(graphEdgesPreview = st.graphEdgesPreview.filterNot { it.id == id })
                }
                refreshMemoryStats()
                val msg = when (_state.value.lang) {
                    AppLang.TH -> "ลบความสัมพันธ์กราฟ #$id แล้ว"
                    AppLang.EN -> "Deleted graph relation #$id"
                    AppLang.ZH -> "已删除图关系 #$id"
                    AppLang.VI -> "Đã xóa quan hệ đồ thị #$id"
                    AppLang.ID -> "Relasi grafik #$id dihapus"
                }
                showToast(msg)
            }
        }
    }

    fun downloadLocalOnnxModel() {
        scope.launch {
            showToast(if (_state.value.lang == AppLang.TH) "เริ่มดาวน์โหลด EmbeddingGemma 2 Q4 (~205 MB)..." else "Downloading EmbeddingGemma 2 Q4 (~205 MB)...")
            PlatformOnnxRuntime.downloadAndLoadModel()
            refreshMemoryStats()
        }
    }

    fun deleteLocalOnnxModel() {
        PlatformOnnxRuntime.deleteModelFiles()
        refreshMemoryStats()
        showToast(if (_state.value.lang == AppLang.TH) "ลบไฟล์ EmbeddingGemma 2 แล้ว" else "Removed EmbeddingGemma 2 model files")
    }

    fun reembedMemoryNow() {
        scope.launch {
            val count = memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
            showToast(if (_state.value.lang == AppLang.TH) "อัปเดต Vector ($count รายการ)" else "Re-embedded $count facts")
        }
    }

    fun runManualSleepCycle() {
        if (_state.value.sleepCycleRunning) return
        _state.update { it.copy(sleepCycleRunning = true) }
        scope.launch {
            val (ok, msg) = memoryEngine.performSleepCycle(keepRecent = 4) { consolidationPrompt ->
                if (geminiApiKey.isNotBlank()) {
                    market.askGeminiAutoDirect(
                        apiKey = geminiApiKey,
                        systemInstruction = "Return strictly valid JSON only for trading memory consolidation.",
                        prompt = consolidationPrompt,
                        langCode = _state.value.lang.code,
                        tier = StandaloneMarketClient.GeminiTaskTier.DEEP_QUANT,
                    ).text
                } else null
            }
            val recentWorking = memoryEngine.loadRecentWorking(30)
            _state.update { st ->
                st.copy(
                    sleepCycleRunning = false,
                    chatMessages = recentWorking.map { row ->
                        ChatMessageItem("db-${row.id}", row.role, row.content, "", row.providerUsed, row.modelUsed)
                    },
                )
            }
            refreshMemoryStats()
            showToast(if (ok) "Sleep Cycle: $msg" else msg)
        }
    }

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

    /** Periodic standalone direct market refresh (Binance + TradingView Scanner) straight from the phone! */
    private fun startStandaloneLiveMarketLoop() {
        liveFeedJob?.cancel()
        liveFeedJob = scope.launch {
            while (isActive) {
                refreshWatchlistQuotesNow(silent = true)
                delay(8_000L)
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
                    val syncMs = currentTimeMillis()
                    _state.update { cur ->
                        val nextList = cur.watchlist.map { item ->
                            val q = updates[item.symbol.uppercase()] ?: updates[item.symbol.uppercase().substringAfter(":")]
                            if (q != null && q.price.isFinite() && q.price > 0.0) {
                                item.copy(
                                    price = q.price,
                                    changePct = if (q.changePct.isFinite()) q.changePct else item.changePct,
                                    rating = q.rating ?: item.rating,
                                    bid = q.bid,
                                    ask = q.ask,
                                )
                            } else item
                        }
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
                } else if (!silent) {
                    val msg = when (_state.value.lang) {
                        AppLang.TH -> "ไม่สามารถเชื่อมต่อเน็ต ใช้ข้อมูลในเครื่อง"
                        AppLang.EN -> "Network offline — using local data"
                        AppLang.ZH -> "网络离线 — 使用本地数据"
                        AppLang.VI -> "Ngoại tuyến — đang dùng dữ liệu cục bộ"
                        AppLang.ID -> "Offline — menggunakan data lokal"
                    }
                    showToast(msg)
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

    private fun buildWatchlistItemFromSearch(res: TradingViewSearchResult): WatchlistItem {
        val upper = res.symbol.uppercase()
        val decimals = if (res.close >= 50.0) 2 else if (res.close >= 5.0) 3 else 5
        val cats = mutableListOf(WatchlistCategory.MY_WATCHLIST)
        when {
            res.market == "crypto" || upper.contains("USDT") || upper.startsWith("BINANCE:") -> cats.add(WatchlistCategory.CRYPTO_MAJORS)
            res.market == "thailand" || upper.startsWith("SET:") -> cats.add(WatchlistCategory.SET_THAILAND)
            res.market == "forex" || res.market == "cfd" || upper.startsWith("FX:") || upper.contains("XAU") -> cats.add(WatchlistCategory.FOREX_GOLD)
            else -> cats.add(WatchlistCategory.US_TECH)
        }
        val assetClass = when {
            WatchlistCategory.CRYPTO_MAJORS in cats -> "crypto"
            WatchlistCategory.FOREX_GOLD in cats -> if (upper.contains("XAU")) "commodity" else "forex"
            else -> "equity"
        }
        return WatchlistItem(
            symbol = upper,
            displayTitle = res.ticker.ifEmpty { upper.substringAfter(":") },
            subtitle = res.description.ifEmpty { "${res.exchange.ifEmpty { upper.substringBefore(":") }} · Live" },
            exchange = res.exchange.ifEmpty { upper.substringBefore(":", "LIVE") },
            feedMode = res.market.ifEmpty { "tradingview" },
            assetClass = assetClass,
            price = if (res.close > 0.0) res.close else 100.0,
            changePct = res.changePct ?: 0.0,
            decimals = decimals,
            categories = cats.distinct(),
            rating = res.rating,
        )
    }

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
            autoBotJob?.cancel()
            pulseJob?.cancel()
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
            autoBotJob?.cancel()
            pulseJob?.cancel()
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

    fun setAutonomyMode(mode: String) {
        val cur = _state.value
        val isTh = cur.lang == AppLang.TH
        if (cur.killSwitchOn && mode != "paused") {
            showToast(if (isTh) "ปุ่ม Kill Switch เปิดอยู่ — ปลดล็อกใน เมนู ก่อนเปิดบอท" else "Kill Switch is ON — disarm in Menu first")
            return
        }
        LocalPrefs.putString("autonomy_mode", mode)
        AppLog.i(LogTags.QUANT, "Autonomy mode changed -> ${mode.uppercase()} (autoBotRunning=${cur.autoBotRunning})")
        if (mode == "paused") {
            autoBotJob?.cancel()
            pulseJob?.cancel()
            _state.update {
                it.copy(
                    autonomyMode = "paused",
                    autoBotRunning = false,
                    pendingProposal = null,
                    liveSession = it.liveSession.copy(pulseEnabled = false),
                )
            }
            showToast(if (isTh) "โหมด หยุดพัก: ระงับบอทและการสแกนอัตโนมัติแล้ว" else "Paused: Auto-Bot & scanning halted")
        } else {
            _state.update { it.copy(autonomyMode = mode) }
            val msg = when (mode) {
                "full-auto" -> if (isTh) "โหมด Full-Auto: รัน 4 เอเจนต์จะส่งออเดอร์ผ่านด่านความเสี่ยงอัตโนมัติ" else "Full-Auto: 4-Agent pipeline will auto-execute within Risk Gate"
                else -> if (isTh) "โหมด Co-Pilot: บอทจะวิเคราะห์และส่งแผนเทรดให้คุณกดยืนยันก่อน" else "Co-Pilot: Bot proposes trade plans for your approval"
            }
            showToast(msg)
        }
    }

    fun toggleAutoBotLoop(enabled: Boolean) {
        val cur = _state.value
        val isTh = cur.lang == AppLang.TH
        if (enabled && (cur.autonomyMode == "paused" || cur.killSwitchOn)) {
            showToast(if (isTh) "เปลี่ยนจากโหมด หยุดพัก เป็น Co-Pilot หรือ Full-Auto ก่อนเปิดสแกนอัตโนมัติ" else "Switch from Paused to Co-Pilot or Full-Auto first")
            return
        }
        autoBotJob?.cancel()
        _state.update {
            it.copy(
                autoBotRunning = enabled,
                liveSession = it.liveSession.copy(pulseEnabled = enabled),
            )
        }
        AppLog.i(LogTags.QUANT, "Auto-Bot continuous loop -> $enabled (mode=${cur.autonomyMode})")
        if (enabled) {
            autoBotJob = scope.launch {
                while (isActive && _state.value.autoBotRunning && _state.value.autonomyMode != "paused" && !_state.value.killSwitchOn) {
                    executeSinglePulse()
                    runFourAgentCycleInternal(forceExecute = false, silentToast = true)
                    val waitSec = maxOf(market.getTpmStatus(30).recommendedPulseIntervalSec, 30)
                    AppLog.d(LogTags.QUANT, "Auto-Bot loop sleeping ${waitSec}s before next cycle")
                    delay(waitSec * 1000L)
                }
            }
            showToast(
                if (isTh) "เปิดสแกนบอทอัตโนมัติแล้ว (${cur.autonomyMode.uppercase()} · ทุก 30 วิ)"
                else "Auto-Bot loop started (${cur.autonomyMode.uppercase()} · every 30s)",
            )
        } else {
            showToast(if (isTh) "ปิดสแกนอัตโนมัติแล้ว" else "Auto-Bot loop stopped")
        }
    }

    fun approvePendingProposal() {
        val proposal = _state.value.pendingProposal ?: return
        val isTh = _state.value.lang == AppLang.TH
        AppLog.i(LogTags.TRADE, "User APPROVED Co-Pilot proposal | ${proposal.displaySymbol} ${proposal.side.uppercase()} @ ${proposal.entryPrice}")
        val executed = submitOrder(
            action = proposal.side,
            notionalUsd = proposal.notionalUsd,
            tpPct = proposal.tpPct,
            slPct = proposal.slPct,
            overrideDisplaySymbol = proposal.displaySymbol,
            overridePrice = proposal.entryPrice,
        )
        _state.update { st ->
            val updatedRuns = st.agentRuns.mapIndexed { idx, run ->
                if (idx == 0 && run.finalAction == "proposed") {
                    run.copy(
                        finalAction = if (executed) "executed" else "blocked",
                        orderSummary = if (executed) {
                            "APPROVED & EXECUTED ${proposal.side.uppercase()} (${proposal.confidence}%) @ ${formatPrice(proposal.entryPrice)}"
                        } else {
                            "BLOCKED BY RISK GATE ${proposal.side.uppercase()} @ ${formatPrice(proposal.entryPrice)}"
                        },
                        stages = run.stages.map { stage ->
                            if (stage.role == "execution") {
                                stage.copy(
                                    status = if (executed) "ok" else "blocked",
                                    summary = if (executed) {
                                        if (isTh) "ผู้ใช้ยืนยัน — เปิดออเดอร์จำลองแล้ว" else "User approved — paper order executed"
                                    } else {
                                        if (isTh) "ผู้ใช้ยืนยันแต่ถูกบล็อกโดยด่านความเสี่ยง / Kill Switch" else "Approved by user but blocked by Risk Gate / Kill Switch"
                                    },
                                )
                            } else stage
                        },
                    )
                } else run
            }
            st.copy(pendingProposal = null, agentRuns = updatedRuns)
        }
    }

    fun rejectPendingProposal() {
        val proposal = _state.value.pendingProposal ?: return
        val isTh = _state.value.lang == AppLang.TH
        AppLog.i(LogTags.QUANT, "User REJECTED Co-Pilot proposal | ${proposal.displaySymbol} ${proposal.side.uppercase()}")
        _state.update { st ->
            val updatedRuns = st.agentRuns.mapIndexed { idx, run ->
                if (idx == 0 && run.finalAction == "proposed") {
                    run.copy(
                        finalAction = "skipped",
                        orderSummary = "SKIPPED ${proposal.side.uppercase()} (${proposal.confidence}%) @ ${formatPrice(proposal.entryPrice)}",
                        stages = run.stages.map { stage ->
                            if (stage.role == "execution") stage.copy(status = "skipped", summary = if (isTh) "ผู้ใช้กดข้ามแผนนี้" else "Skipped by user")
                            else stage
                        },
                    )
                } else run
            }
            st.copy(pendingProposal = null, agentRuns = updatedRuns)
        }
        showToast(if (isTh) "ข้ามแผนเทรด ${proposal.displaySymbol} แล้ว" else "Skipped ${proposal.displaySymbol} proposal")
    }

    private var watchlistScanSeq = 0L

    fun scanWatchlistOpportunities() {
        if (_state.value.scannerRunning) return
        val seq = ++watchlistScanSeq
        val snapshot = _state.value
        val targets = WatchlistScannerHelper.selectTargets(snapshot.watchlist)
        val tf = snapshot.activeTimeframe
        val eq = snapshot.equity
        scope.launch {
            _state.update { it.copy(scannerRunning = true) }
            try {
                val results = coroutineScope {
                    targets.map { item ->
                        async {
                            runCatching {
                                val fetched = market.fetchLiveBars(item.symbol, tf, limit = 80)
                                if (fetched == null) null
                                else WatchlistScannerHelper.scoreItem(item, fetched.first, tf, eq)
                            }.getOrNull()
                        }
                    }.awaitAll().filterNotNull()
                }
                if (seq != watchlistScanSeq) return@launch
                val ranked = WatchlistScannerHelper.rankOpportunities(results)
                val actionable = ranked.count { it.bias != "neutral" }
                val scannedAt = currentTimeMillis()
                _state.update {
                    it.copy(
                        scannerRunning = false,
                        opportunityFeed = ranked,
                        lastOpportunityScanMs = scannedAt,
                    )
                }
                val toast = when (_state.value.lang) {
                    AppLang.TH -> "สแกนแล้ว ${ranked.size} สินทรัพย์ • พบโอกาส $actionable รายการ"
                    AppLang.EN -> "Scanned ${ranked.size} assets • $actionable actionable setup(s)"
                    AppLang.ZH -> "已扫描 ${ranked.size} 个品种 • 发现 $actionable 个机会"
                    AppLang.VI -> "Đã quét ${ranked.size} mã • $actionable cơ hội"
                    AppLang.ID -> "Memindai ${ranked.size} aset • $actionable peluang"
                }
                showToast(toast)
            } catch (e: Exception) {
                if (seq == watchlistScanSeq) {
                    _state.update { it.copy(scannerRunning = false) }
                    AppLog.w(LogTags.QUANT, "scanWatchlistOpportunities failed: ${e.message}")
                }
            }
        }
    }

    fun openOpportunityOnChart(op: SignalOpportunityItem) {
        val item = _state.value.watchlist.find { it.symbol.equals(op.symbol, ignoreCase = true) } ?: return
        openSymbolOnChart(item)
    }

    fun proposeFromOpportunity(op: SignalOpportunityItem) {
        val proposal = WatchlistScannerHelper.buildProposalFromOpportunity(op, currentTimeMillis()) ?: return
        _state.update {
            it.copy(
                pendingProposal = proposal,
                quantSubTab = QuantSubTab.AUTOBOT,
            )
        }
        val sideText = proposal.side.uppercase()
        val msg = when (_state.value.lang) {
            AppLang.TH -> "สร้างแผน Co-Pilot: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.EN -> "Proposal ready: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.ZH -> "已生成建议：$sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.VI -> "Đề xuất sẵn sàng: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.ID -> "Proposal siap: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
        }
        showToast(msg)
    }

    // ── Real-Time Bidirectional Gemini Live Voice Q&A (16kHz Mic <-> 24kHz Speaker) ──
    fun startLiveVoiceCall() {
        speechReader.stop()
        scope.launch {
            val cur = _state.value
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val personaDirective = persona.buildPersonaDirective(cur.lang)
            val intel = cur.intelSummary
            val rsi = intel.tvRsi ?: SeedMarketData.computeRsi14(cur.bars)
            val (sup, res) = SeedMarketData.computeSupportResistance(cur.bars)
            val ema20 = cur.ema20.lastOrNull()
            val ema50 = cur.ema50.lastOrNull()
            val recentOhlc = cur.bars.takeLast(10).joinToString(" | ") { b ->
                "O:${formatPrice(b.open)} H:${formatPrice(b.high)} L:${formatPrice(b.low)} C:${formatPrice(b.close)}"
            }
            val recalledMemory = memoryEngine.recallMemory(
                "${cur.activeDisplaySymbol} ${cur.activeTimeframe} trading strategy",
                cur.activeDisplaySymbol,
            )
            val memoryBlock = if (recalledMemory.isNotBlank()) "\n$recalledMemory" else ""
            val voiceSysInstruction = """
                $personaDirective
                You are a real-time spoken Quant & SMC trading voice assistant.
                Speak naturally, clearly, and completely in ${targetLang.englishName} (cover market structure, key SMC zones such as Order Block/FVG/Liquidity, and clear Entry/SL/TP plan in 4 to 6 well-paced spoken sentences without cutting off mid-thought; never read markdown symbols aloud).
                Ground strictly in this live market telemetry — never invent prices:
                - Active Asset: ${cur.activeDisplaySymbol} (${cur.activeSymbol}) | Timeframe: ${cur.activeTimeframe} | Price: ${formatPrice(cur.activePrice)} (${formatPrice(cur.activeChangePct, 2)}%)
                - Technicals: Rating=${intel.tvRating}, RSI(14)=${rsi?.let { formatPrice(it, 1) } ?: "n/a"}, EMA20=${ema20?.let { formatPrice(it) } ?: "n/a"}, EMA50=${ema50?.let { formatPrice(it) } ?: "n/a"}
                - 40-bar Key Levels: Support=${formatPrice(sup)}, Resistance=${formatPrice(res)}
                - Recent 10 OHLC: $recentOhlc
                - Paper Portfolio: Equity=$${formatPrice(cur.equity, 0)}, Open Positions=${cur.positions.size}, Daily Risk Headroom=$${formatPrice(cur.riskHud.dailyHeadroom, 0)}$memoryBlock
            """.trimIndent()
            AppLog.i(LogTags.VOICE, "startLiveVoiceCall | symbol=${cur.activeSymbol} tf=${cur.activeTimeframe} voice=${persona.voiceName} lang=${targetLang.bcp47} ai=${persona.agentName}")
            voiceSession.start(
                apiKey = geminiApiKey,
                systemInstruction = voiceSysInstruction,
                langCode = targetLang.code,
                voiceName = persona.voiceName,
                bcp47Lang = targetLang.bcp47,
            )
        }
    }

    fun stopLiveVoiceCall() {
        voiceSession.stop()
    }

    fun toggleLiveVoiceMute() {
        voiceSession.toggleMute()
    }

    fun interruptLiveVoice() {
        voiceSession.interruptSpeaking()
    }

    fun sendVoiceQuickPrompt(text: String) {
        voiceSession.sendSpokenTextPrompt(text)
    }

    fun toggleAutoReadReplies() {
        val next = !_state.value.autoReadReplies
        LocalPrefs.putString(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, VoiceAutoReadHelper.encodeAutoReadPref(next))
        if (!next) {
            speechReader.stop()
        }
        _state.update { it.copy(autoReadReplies = next) }
        val lang = _state.value.lang
        val msg = if (next) {
            when (lang) {
                AppLang.TH -> "เปิดอ่านคำตอบอัตโนมัติ (หยุดเมื่อ TPM ≥ 75%)"
                AppLang.EN -> "Auto-read replies ON (paused at TPM ≥ 75%)"
                AppLang.ZH -> "已开启自动朗读回复 (TPM ≥ 75% 自动暂停)"
                AppLang.VI -> "Đã bật tự động đọc phản hồi (tạm dừng khi TPM ≥ 75%)"
                AppLang.ID -> "Baca otomatis balasan AKTIF (jeda saat TPM ≥ 75%)"
            }
        } else {
            when (lang) {
                AppLang.TH -> "ปิดอ่านคำตอบอัตโนมัติแล้ว"
                AppLang.EN -> "Auto-read replies OFF"
                AppLang.ZH -> "已关闭自动朗读回复"
                AppLang.VI -> "Đã tắt tự động đọc phản hồi"
                AppLang.ID -> "Baca otomatis balasan NONAKTIF"
            }
        }
        showToast(msg)
    }

    /** Toggle AI Live Read-Aloud summary on a specific assistant chat message bubble. */
    fun toggleReadMessageAloud(messageId: String, content: String) {
        if (_state.value.voiceLive.active) {
            voiceSession.stop()
        }
        val cur = _state.value
        speechReader.speakMessageSummary(
            messageId = messageId,
            content = content,
            apiKey = geminiApiKey,
            uiLang = cur.lang,
            persona = cur.aiPersona,
        )
    }

    private fun handleCompletedVoiceTurn(userText: String, aiText: String, modelUsed: String) {
        scope.launch {
            val cur = _state.value
            val now = currentTimeMillis()
            val newMsgs = mutableListOf<ChatMessageItem>()
            if (userText.isNotBlank()) {
                newMsgs.add(
                    ChatMessageItem(
                        id = "vu-$now",
                        role = "user",
                        content = "🎤 $userText",
                        createdAt = "",
                    ),
                )
                memoryEngine.storeWorkingTurn("user", userText)
                memoryEngine.updateSafeTradingPreferencesFromUser(userText, cur.activeDisplaySymbol, cur.activeTimeframe)
            }
            if (aiText.isNotBlank()) {
                newMsgs.add(
                    ChatMessageItem(
                        id = "va-${now + 1}",
                        role = "assistant",
                        content = aiText,
                        createdAt = "",
                        providerUsed = "gemini-voice",
                        modelUsed = "$modelUsed (Live Voice)",
                        toolCalls = listOf(
                            ToolTraceItem("v1", "live_voice_audio_16k_24k", 0.0, true, "${cur.activeDisplaySymbol} @ ${formatPrice(cur.activePrice)}"),
                        ),
                    ),
                )
                memoryEngine.storeWorkingTurn("assistant", aiText, "$modelUsed (Live Voice)", "gemini-voice")
            }
            if (userText.isNotBlank() || aiText.isNotBlank()) {
                memoryEngine.updateKnowledgeGraphFromTurn("$userText ${aiText.take(220)}", cur.activeDisplaySymbol)
                _state.update { it.copy(chatMessages = it.chatMessages + newMsgs) }
                refreshMemoryStats()
            }
        }
    }

    // ── Standalone Gemini Live (65,000 TPM) + On-Device 4-Agent Pipeline ─────
    fun sendQuantMessage(text: String) {
        val prompt = text.trim()
        if (prompt.isEmpty() || _state.value.chatSending) return
        AppLog.i(LogTags.QUANT, "sendQuantMessage | symbol=${_state.value.activeSymbol} tf=${_state.value.activeTimeframe} model=${_state.value.liveSession.model} prompt='${prompt.take(120)}'")
        val userMsg = ChatMessageItem(id = "u-${currentTimeMillis()}", role = "user", content = prompt, createdAt = "")
        _state.update {
            it.copy(
                quantSubTab = QuantSubTab.CHAT,
                quantChatOpen = true,
                chatMessages = it.chatMessages + userMsg,
                chatSending = true,
            )
        }

        scope.launch {
            val cur = _state.value
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val isTh = targetLang == AppLang.TH
            val personaDirective = persona.buildPersonaDirective(cur.lang)
            val intel = cur.intelSummary
            val rsi = intel.tvRsi ?: SeedMarketData.computeRsi14(cur.bars)
            val (sup, res) = SeedMarketData.computeSupportResistance(cur.bars)
            val ema20 = cur.ema20.lastOrNull()
            val ema50 = cur.ema50.lastOrNull()

            val recentOhlc = cur.bars.takeLast(15).joinToString(" | ") { b ->
                "O:${formatPrice(b.open)} H:${formatPrice(b.high)} L:${formatPrice(b.low)} C:${formatPrice(b.close)}"
            }

            // Recall 5-Layer Memory (Layer 1 Core + Layer 2 Working + Layer 3 768d Archival + Layer 4 GraphRAG)
            val recalledMemory = memoryEngine.recallMemory(prompt, cur.activeDisplaySymbol)
            // Persist user turn to Layer 2 SQLite Working Memory immediately
            memoryEngine.storeWorkingTurn("user", prompt)

            val memoryBlock = if (recalledMemory.isNotBlank()) "\n\n$recalledMemory" else ""
            val contextData = """
                Active Asset: ${cur.activeDisplaySymbol} (${cur.activeSymbol}) | Timeframe: ${cur.activeTimeframe} | Price: ${formatPrice(cur.activePrice)} (${formatPrice(cur.activeChangePct, 2)}%)
                Technicals: Rating=${intel.tvRating}, RSI(14)=${rsi?.let { formatPrice(it, 1) } ?: "n/a"}, EMA20=${ema20?.let { formatPrice(it) } ?: "n/a"}, EMA50=${ema50?.let { formatPrice(it) } ?: "n/a"}
                Key Levels (40-bar): Support=${formatPrice(sup)}, Resistance=${formatPrice(res)}
                Recent 15 OHLC Candles (oldest -> newest): $recentOhlc
                Paper Portfolio: Equity=$${formatPrice(cur.equity, 2)}, Open Positions=${cur.positions.size}, Daily Risk Headroom=$${formatPrice(cur.riskHud.dailyHeadroom, 0)}, Journal Closed=${cur.journal.closedTrades}$memoryBlock
            """.trimIndent()

            val sysInstruction = """
                $personaDirective
                You are a senior Quant & SMC trading analyst. Respond in clear, complete Markdown (### headings and bullets) in ${targetLang.englishName} covering:
                1) Market Structure & Trend (EMA20/EMA50/Rating)
                2) Recent 15-Candle OHLC Price Action & RSI Momentum
                3) Key SMC Zones (Order Block, FVG, Support/Resistance, Liquidity)
                4) Actionable Trade Plan (Entry, SL, TP & Risk Gate)
                Ground strictly in the provided live telemetry and long-term memory context — never invent prices.
            """.trimIndent()

            val taskTier = market.classifyTaskTier(prompt)
            val toolTraces = listOf(
                ToolTraceItem("t1", "on_device_market_bars", 4.2, true, "${cur.activeDisplaySymbol} @ ${formatPrice(cur.activePrice)}"),
                ToolTraceItem("t2", "tradingview_ta_scanner", 12.0, true, "Rating=${intel.tvRating}, RSI=${rsi?.let { formatPrice(it, 1) } ?: "—"}"),
                ToolTraceItem("t3", "recall_memory_5layer", 3.5, true, "Space=${cur.memoryStats.activeVectorSpace}, L3=${cur.memoryStats.archivalCount}"),
                ToolTraceItem("t4", "prop_risk_gate", 1.1, true, "Daily Headroom $${formatPrice(cur.riskHud.dailyHeadroom, 0)}"),
            )

            // 100% Automatic Complexity-Based Free-Tier Gemini Router (zero manual model picker!)
            val geminiRes = if (geminiApiKey.isNotBlank()) {
                market.askGeminiAutoDirect(
                    apiKey = geminiApiKey,
                    systemInstruction = sysInstruction,
                    prompt = "$contextData\n\nUser Question: $prompt",
                    langCode = targetLang.code,
                    voiceName = persona.voiceName,
                    tier = taskTier,
                )
            } else null

            val reply = if (geminiRes?.text != null) {
                AppLog.i(LogTags.QUANT, "Quant reply OK | provider=${geminiRes.providerUsed} model=${geminiRes.modelUsed} chars=${geminiRes.text.length} tok=${geminiRes.tokensUsed}")
                ChatMessageItem(
                    id = "a-${currentTimeMillis()}",
                    role = "assistant",
                    content = geminiRes.text,
                    createdAt = "",
                    providerUsed = geminiRes.providerUsed,
                    modelUsed = geminiRes.modelUsed,
                    toolCalls = toolTraces,
                    tokensUsed = geminiRes.tokensUsed,
                )
            } else {
                AppLog.w(LogTags.QUANT, "Quant reply fallback -> Local Quant | reason=${geminiRes?.errorDetail ?: "no API key"}")
                buildOnDeviceQuantReply(cur, isTh, rsi, sup, res, toolTraces, geminiRes?.errorDetail)
            }

            // Persist AI reply to Layer 2 Working Memory + update Layer 1 safe preferences & Layer 4 GraphRAG!
            memoryEngine.storeWorkingTurn("assistant", reply.content, reply.modelUsed, reply.providerUsed)
            memoryEngine.updateSafeTradingPreferencesFromUser(prompt, cur.activeDisplaySymbol, cur.activeTimeframe)
            memoryEngine.updateKnowledgeGraphFromTurn("$prompt ${reply.content.take(260)}", cur.activeDisplaySymbol)
            if (prompt.contains("จำไว้") || prompt.contains("remember", ignoreCase = true) || prompt.contains("บันทึก")) {
                memoryEngine.archiveFact("User note (${cur.activeDisplaySymbol}): $prompt", sourceRole = "user", importance = 0.92f)
            }

            val latestTpm = market.getTpmStatus(cur.liveSession.pulseIntervalSec)
            _state.update { st ->
                st.copy(
                    chatMessages = st.chatMessages + reply,
                    chatSending = false,
                    liveSession = st.liveSession.copy(
                        tpm = latestTpm,
                    ),
                )
            }
            refreshMemoryStats()

            // Quota-safe Auto-Read of fresh Gemini replies (never fires offline, during voice call, local fallback, or TPM >= 75%)
            val afterState = _state.value
            if (VoiceAutoReadHelper.shouldAutoReadReply(
                    autoReadEnabled = afterState.autoReadReplies,
                    hasApiKey = afterState.liveSession.hasApiKey,
                    voiceLiveActive = afterState.voiceLive.active,
                    providerUsed = reply.providerUsed,
                    replyContent = reply.content,
                    usedTpm = latestTpm.usedTpm,
                    limitTpm = latestTpm.limitTpm,
                )
            ) {
                speechReader.speakMessageSummary(
                    messageId = reply.id,
                    content = reply.content,
                    apiKey = geminiApiKey,
                    uiLang = afterState.lang,
                    persona = afterState.aiPersona,
                )
            }

            // Layer 5 Auto Sleep Cycle check in background
            if (memoryEngine.shouldAutoTriggerSleepCycle() && !_state.value.sleepCycleRunning) {
                scope.launch {
                    memoryEngine.performSleepCycle { consolidationPrompt ->
                        if (geminiApiKey.isNotBlank()) {
                            market.askGeminiAutoDirect(
                                apiKey = geminiApiKey,
                                systemInstruction = "Return strictly valid JSON only.",
                                prompt = consolidationPrompt,
                                langCode = if (isTh) "th" else "en",
                                tier = StandaloneMarketClient.GeminiTaskTier.DEEP_QUANT,
                            ).text
                        } else null
                    }
                    refreshMemoryStats()
                }
            }
        }
    }

    private fun buildOnDeviceQuantReply(
        cur: TradingUiState,
        isTh: Boolean,
        rsi: Double?,
        sup: Double,
        res: Double,
        traces: List<ToolTraceItem>,
        geminiError: String? = null,
    ): ChatMessageItem {
        val sym = cur.activeDisplaySymbol
        val ema20 = cur.ema20.lastOrNull() ?: cur.activePrice
        val ema50 = cur.ema50.lastOrNull() ?: cur.activePrice
        val bias = when {
            cur.activePrice >= ema20 && ema20 >= ema50 -> if (isTh) "ขาขึ้น (Bullish)" else "Bullish"
            cur.activePrice < ema20 && ema20 < ema50 -> if (isTh) "ขาลง (Bearish)" else "Bearish"
            else -> if (isTh) "แกว่งตัวออกข้าง (Neutral)" else "Neutral / Range"
        }
        val footer = when {
            !geminiError.isNullOrBlank() -> if (isTh) {
                "(Gemini Live สลับกลับมา Local Quant ชั่วคราว — สาเหตุ: $geminiError)"
            } else {
                "(Gemini Live fell back to Local Quant — reason: $geminiError)"
            }
            geminiApiKey.isNotBlank() -> if (isTh) {
                "(ไม่สามารถรับคำตอบจาก Gemini Live ได้ — ลองกดทดสอบ API Key ใน เมนู → การตั้งค่า)"
            } else {
                "(No response from Gemini Live — test your API Key in Menu → Settings)"
            }
            else -> if (isTh) {
                "(ใส่ GEMINI_API_KEY ใน เมนู → การตั้งค่า เพื่อเปิดใช้ Gemini Live 1 / Gemini 4 Live แบบ Free-Tier 65,000 TPM ตรงจากมือถือ)"
            } else {
                "(Add GEMINI_API_KEY in Menu → Settings to enable direct on-device Gemini Live 1 / Gemini 4 Live at 65,000 TPM Free Tier)"
            }
        }
        val text = if (isTh) {
            """
            ### วิเคราะห์เชิงปริมาณ 360° (Standalone): $sym (${cur.activeTimeframe})
            • ราคาล่าสุด: ${formatPrice(cur.activePrice)} | แนวโน้ม: $bias
            • TradingView Rating: ${cur.intelSummary.tvRating} | RSI(14): ${rsi?.let { formatPrice(it, 1) } ?: "—"}
            • EMA20: ${formatPrice(ema20)} | EMA50: ${formatPrice(ema50)}
            • แนวรับสำคัญ (Support): ${formatPrice(sup)} | แนวต้าน (Resistance): ${formatPrice(res)}
            • ด่านความเสี่ยง Prop Risk Gate: วงเงินรายวันคงเหลือ $${formatPrice(cur.riskHud.dailyHeadroom, 0)}
            
            $footer
            """.trimIndent()
        } else {
            """
            ### 360° Standalone Quant Briefing: $sym (${cur.activeTimeframe})
            • Live Mark: ${formatPrice(cur.activePrice)} | Structure: $bias
            • TradingView Rating: ${cur.intelSummary.tvRating} | RSI(14): ${rsi?.let { formatPrice(it, 1) } ?: "—"}
            • EMA20: ${formatPrice(ema20)} | EMA50: ${formatPrice(ema50)}
            • Key Support: ${formatPrice(sup)} | Key Resistance: ${formatPrice(res)}
            • Prop Risk Gate: Daily Headroom $${formatPrice(cur.riskHud.dailyHeadroom, 0)}
            
            $footer
            """.trimIndent()
        }
        return ChatMessageItem(
            id = "a-${currentTimeMillis()}",
            role = "assistant",
            content = text,
            createdAt = "",
            providerUsed = "local-quant",
            modelUsed = "on-device-quant-v2",
            toolCalls = traces,
        )
    }

    fun togglePinChatMessage(messageId: String) {
        val next = ChatTranscriptHelper.togglePinnedId(_state.value.pinnedChatMessageIds, messageId)
        LocalPrefs.putString("pinned_chat_ids_v1", ChatTranscriptHelper.encodePinnedIds(next))
        _state.update { it.copy(pinnedChatMessageIds = next) }
        val s = stringsFor(_state.value.lang)
        showToast(if (messageId in next) s.chatPinMsg else s.chatUnpinMsg)
    }

    fun notifyTranscriptCopied() {
        showToast(stringsFor(_state.value.lang).chatTranscriptCopied)
    }

    fun clearQuantChat() {
        speechReader.stop()
        LocalPrefs.putString("pinned_chat_ids_v1", "")
        _state.update { it.copy(chatMessages = emptyList(), pinnedChatMessageIds = emptySet(), quantChatOpen = false) }
        scope.launch {
            memoryEngine.clearWorkingChat()
            refreshMemoryStats()
        }
        showToast(if (_state.value.lang == AppLang.TH) "เริ่มแชทใหม่แล้ว" else "Started new chat")
    }

    fun runFourAgentCycle(forceExecute: Boolean = false) {
        scope.launch {
            runFourAgentCycleInternal(forceExecute = forceExecute, silentToast = false)
        }
    }

    private suspend fun runFourAgentCycleInternal(forceExecute: Boolean, silentToast: Boolean) {
        val cur = _state.value
        if (cur.cycleRunning) return
        val isTh = cur.lang == AppLang.TH
        _state.update { it.copy(cycleRunning = true) }

        val q = computeQuantConfluence(cur)
        val bias = q.bias
        val conf = q.confidence
        val tpPct = q.tpPct
        val slPct = q.slPct
        val notionalUsd = q.notionalUsd
        val tpPrice = if (bias == "long") cur.activePrice * (1.0 + tpPct / 100.0) else cur.activePrice * (1.0 - tpPct / 100.0)
        val slPrice = if (bias == "long") cur.activePrice * (1.0 - slPct / 100.0) else cur.activePrice * (1.0 + slPct / 100.0)
        val estRiskUsd = notionalUsd * (slPct / 100.0)

        val duplicateSameSide = cur.positions.any {
            it.symbol.equals(cur.activeDisplaySymbol, ignoreCase = true) && it.side == bias
        }
        val riskOk = bias != "neutral" &&
            !cur.killSwitchOn &&
            !duplicateSameSide &&
            cur.riskHud.dailyHeadroom > estRiskUsd &&
            cur.riskHud.maxHeadroom > estRiskUsd

        var aiNote: String? = null
        var usedModel = "on-device-4-agent"
        var usedProv = "local-quant"
        if (geminiApiKey.isNotBlank()) {
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val gRes = market.askGeminiAutoDirect(
                apiKey = geminiApiKey,
                systemInstruction = "${persona.buildPersonaDirective(cur.lang)} Summarize the trade thesis in 2 concise, complete sentences in ${targetLang.englishName} grounded strictly in the provided numbers (do not truncate mid-sentence).",
                prompt = "${cur.activeDisplaySymbol} (${cur.activeTimeframe}) px=${formatPrice(cur.activePrice)} bias=${bias.uppercase()} ($conf%, ${q.breakdown}) Sup=${formatPrice(q.support)} Res=${formatPrice(q.resistance)} ATR=${formatPrice(q.atrPct, 2)}% SL=${formatPrice(slPrice)} TP=${formatPrice(tpPrice)}",
                langCode = targetLang.code,
                voiceName = persona.voiceName,
                tier = StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE,
            )
            if (gRes.text != null) {
                aiNote = gRes.text.replace("\n", " ").replace(Regex("\\s+"), " ").trim().take(420)
                usedModel = gRes.modelUsed
                usedProv = gRes.providerUsed
            }
        }

        val analystSummary = aiNote ?: if (isTh) {
            "ทิศทาง ${bias.uppercase()} ($conf%) • ${q.breakdown}"
        } else {
            "Bias ${bias.uppercase()} ($conf%) • ${q.breakdown}"
        }

        var nextProposal: TradeProposalItem? = _state.value.pendingProposal
        val finalAct: String
        val execSummary: String
        when {
            cur.autonomyMode == "paused" && !forceExecute -> {
                finalAct = "paused"
                execSummary = if (isTh) "โหมดหยุดพัก — วิเคราะห์อย่างเดียว ไม่ส่งออเดอร์" else "Paused mode — analysis only, execution halted"
                nextProposal = null
            }
            duplicateSameSide -> {
                finalAct = "hold"
                execSummary = if (isTh) "ถือสถานะ ${bias.uppercase()} ${cur.activeDisplaySymbol} อยู่แล้ว — ป้องกันเปิดออเดอร์ซ้ำ" else "Already holding ${bias.uppercase()} ${cur.activeDisplaySymbol} — duplicate entry prevented"
                nextProposal = null
            }
            !riskOk -> {
                finalAct = if (bias == "neutral") "hold" else "blocked"
                execSummary = if (bias == "neutral") {
                    if (isTh) "ตลาดแกว่งตัว (${q.breakdown}) — รอดูความชัดเจน" else "Sideways chop (${q.breakdown}) — holding flat"
                } else {
                    if (isTh) "ถูกบล็อกโดยด่านความเสี่ยง (Est. Risk $${formatPrice(estRiskUsd, 0)} / Kill Switch)" else "Blocked by Prop Risk Gate / Kill Switch"
                }
                nextProposal = null
            }
            cur.autonomyMode == "full-auto" || forceExecute -> {
                val executed = submitOrder(if (bias == "long") "buy" else "sell", notionalUsd, tpPct, slPct)
                finalAct = if (executed) "executed" else "blocked"
                execSummary = if (executed) {
                    if (isTh) {
                        "Full-Auto เปิดออเดอร์จำลอง ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)"
                    } else {
                        "Full-Auto executed paper ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)"
                    }
                } else {
                    if (isTh) "คำสั่งไม่ผ่านด่านความเสี่ยง Prop Risk Gate" else "Order rejected by Prop Risk Gate"
                }
                nextProposal = null
            }
            else -> {
                // Co-Pilot mode: create real interactive Approval Proposal card with ATR-sized SL/TP!
                finalAct = "proposed"
                execSummary = if (isTh) {
                    "Co-Pilot สร้างแผน ${bias.uppercase()} ขนาด $${formatPrice(notionalUsd, 0)} (R:R 2:1) รอคุณกดยืนยันด้านบน"
                } else {
                    "Co-Pilot prepared ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (2:1 R:R) — awaiting your approval"
                }
                nextProposal = TradeProposalItem(
                    id = "prop-${currentTimeMillis()}",
                    symbol = cur.activeSymbol,
                    displaySymbol = cur.activeDisplaySymbol,
                    timeframe = cur.activeTimeframe,
                    side = if (bias == "long") "buy" else "sell",
                    confidence = conf,
                    entryPrice = cur.activePrice,
                    takeProfitPrice = tpPrice,
                    stopLossPrice = slPrice,
                    tpPct = tpPct,
                    slPct = slPct,
                    notionalUsd = notionalUsd,
                    reason = analystSummary,
                    createdAt = if (isTh) "เมื่อสักครู่" else "just now",
                )
            }
        }

        // Read post-execution state so Stage 4 Coach reflects any newly opened paper trade!
        val postExec = _state.value
        val run = AgentRunItem(
            id = "run-${currentTimeMillis()}",
            startedAt = if (isTh) "เมื่อสักครู่" else "just now",
            symbol = cur.activeDisplaySymbol,
            providerUsed = usedProv,
            modelUsed = usedModel,
            finalAction = finalAct,
            orderSummary = "${finalAct.uppercase()} ${bias.uppercase()} ($conf%) @ ${formatPrice(cur.activePrice)}",
            stages = listOf(
                AgentStageItem("analyst", if (isTh) "1. นักวิเคราะห์ตลาด (Analyst)" else "1. Market Analyst", "ok", analystSummary),
                AgentStageItem(
                    "risk-officer",
                    if (isTh) "2. ด่านความเสี่ยง (Risk Officer)" else "2. Risk Officer",
                    if (riskOk) "ok" else "blocked",
                    if (isTh) "ขนาด $${formatPrice(notionalUsd, 0)} (เสี่ยง ~$${formatPrice(estRiskUsd, 0)}) • วงเงินคงเหลือ $${formatPrice(postExec.riskHud.dailyHeadroom, 0)} • SL ${formatPrice(slPrice)}"
                    else "Size $${formatPrice(notionalUsd, 0)} (Risk ~$${formatPrice(estRiskUsd, 0)}) • Daily Headroom $${formatPrice(postExec.riskHud.dailyHeadroom, 0)} • SL ${formatPrice(slPrice)}",
                ),
                AgentStageItem(
                    "execution",
                    if (isTh) "3. ฝ่ายส่งคำสั่ง (Execution)" else "3. Execution",
                    when (finalAct) {
                        "executed" -> "ok"
                        "proposed" -> "pending"
                        else -> "skipped"
                    },
                    execSummary,
                ),
                AgentStageItem(
                    "coach",
                    if (isTh) "4. โค้ชประเมินผล (Coach)" else "4. Performance Coach",
                    "ok",
                    if (isTh) "ออเดอร์ที่เปิดอยู่: ${postExec.positions.size} | ปิดแล้ว: ${postExec.journal.closedTrades} | พอร์ต $${formatPrice(postExec.equity, 0)}"
                    else "Open: ${postExec.positions.size} | Closed: ${postExec.journal.closedTrades} | Equity $${formatPrice(postExec.equity, 0)}",
                ),
            ),
        )
        _state.update { st ->
            st.copy(
                agentRuns = listOf(run) + st.agentRuns.take(14),
                pendingProposal = nextProposal,
                cycleRunning = false,
                liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)),
            )
        }
        AppLog.i(LogTags.QUANT, "4-Agent Cycle finished | ${run.symbol} -> ${run.orderSummary} (autonomy=${cur.autonomyMode}, score=${q.score}, notional=$notionalUsd, proposal=${nextProposal != null})")
        if (!silentToast) {
            showToast("4-Agent: ${run.orderSummary}")
        }
    }

    fun triggerLivePulseNow(toggleLoop: Boolean? = null) {
        if (toggleLoop != null) {
            toggleAutoBotLoop(toggleLoop)
            return
        }
        scope.launch { executeSinglePulse() }
    }

    private suspend fun executeSinglePulse() {
        if (_state.value.pulseRunning) return
        _state.update { it.copy(pulseRunning = true) }
        val cur = _state.value
        val isTh = cur.lang == AppLang.TH
        val q = computeQuantConfluence(cur)
        val bias = q.bias
        val conf = q.confidence
        var summary = if (isTh) {
            "ชีพจรสด ${cur.activeDisplaySymbol} @ ${formatPrice(cur.activePrice)} • ${bias.uppercase()} ($conf%) • ${q.breakdown}"
        } else {
            "Live Pulse ${cur.activeDisplaySymbol} @ ${formatPrice(cur.activePrice)} • ${bias.uppercase()} ($conf%) • ${q.breakdown}"
        }
        var prov = "local-quant"
        var mod = "on-device-pulse"
        var tok = 0

        if (geminiApiKey.isNotBlank()) {
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val res = market.askGeminiAutoDirect(
                apiKey = geminiApiKey,
                systemInstruction = "${persona.buildPersonaDirective(cur.lang)} Give a concise 1-2 sentence trading desk pulse alert in ${targetLang.englishName} grounded strictly in the provided telemetry.",
                prompt = "${cur.activeDisplaySymbol} (${cur.activeTimeframe}) @ ${formatPrice(cur.activePrice)}, bias=${bias.uppercase()} ($conf%), ${q.breakdown}, Sup=${formatPrice(q.support)}, Res=${formatPrice(q.resistance)}. Summarize bias and key focus.",
                langCode = targetLang.code,
                voiceName = persona.voiceName,
                tier = StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE,
            )
            if (res.text != null) {
                summary = res.text.trim().take(360)
                prov = res.providerUsed
                mod = res.modelUsed
                tok = res.tokensUsed
            }
        }

        val insight = LiveInsightItem(
            id = "p-${currentTimeMillis()}",
            at = if (isTh) "เมื่อสักครู่" else "just now",
            symbol = cur.activeDisplaySymbol,
            price = cur.activePrice,
            bias = bias,
            confidence = conf,
            summary = summary,
            providerUsed = prov,
            modelUsed = mod,
            tokensUsed = tok,
        )
        AppLog.i(LogTags.QUANT, "Live Pulse OK | ${insight.symbol} ${insight.bias.uppercase()} (${insight.confidence}%) model=$mod tok=$tok")
        _state.update { st ->
            st.copy(
                pulseRunning = false,
                liveInsights = listOf(insight) + st.liveInsights.take(24),
                liveSession = st.liveSession.copy(
                    pulseCount = st.liveSession.pulseCount + 1,
                    tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec),
                ),
            )
        }
        showToast("${insight.symbol} ${insight.bias.uppercase()} (${insight.confidence}%)")
    }

    fun testGeminiConnection(@Suppress("UNUSED_PARAMETER") liveModel: String, apiKeyInput: String, onResult: (Boolean, String) -> Unit) {
        val keyToTest = apiKeyInput.trim().ifEmpty { geminiApiKey.trim() }
        AppLog.i(LogTags.GEMINI, "testGeminiConnection clicked | router=AutoFreeTier key=${maskSecret(keyToTest)}")
        if (keyToTest.isEmpty()) {
            onResult(false, if (_state.value.lang == AppLang.TH) "กรุณาวาง GEMINI_API_KEY ก่อนทดสอบ" else "Please paste GEMINI_API_KEY first")
            return
        }
        scope.launch {
            val res = market.askGeminiAutoDirect(
                apiKey = keyToTest,
                systemInstruction = "Reply with OK in 2 words.",
                prompt = "Ping",
                langCode = _state.value.lang.code,
                tier = StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE,
            )
            _state.update { it.copy(liveSession = it.liveSession.copy(tpm = market.getTpmStatus(it.liveSession.pulseIntervalSec))) }
            if (res.text != null) {
                AppLog.i(LogTags.GEMINI, "testGeminiConnection SUCCESS | ${res.providerUsed}/${res.modelUsed} (${res.tokensUsed} tok)")
                onResult(true, "✓ Auto Router OK: ${res.modelUsed} (${res.tokensUsed} tok)")
            } else {
                AppLog.e(LogTags.GEMINI, "testGeminiConnection FAILED | ${res.errorDetail}")
                onResult(false, res.errorDetail ?: "Connection failed")
            }
        }
    }

    fun saveGeminiSettings(@Suppress("UNUSED_PARAMETER") liveModel: String, tpmCap: Int, apiKey: String) {
        val cleanTpm = tpmCap.coerceAtLeast(5_000)
        if (apiKey.isNotBlank()) {
            geminiApiKey = apiKey.trim()
            LocalPrefs.putString("gemini_api_key", geminiApiKey)
        }
        LocalPrefs.putString("live_model", "auto")
        LocalPrefs.putString("tpm_cap", cleanTpm.toString())
        market.setTpmLimit(cleanTpm)
        AppLog.i(LogTags.APP, "saveGeminiSettings | router=AutoFreeTier tpmCap=$cleanTpm key=${maskSecret(geminiApiKey)}")

        _state.update { cur ->
            cur.copy(
                liveSession = cur.liveSession.copy(
                    connected = geminiApiKey.isNotBlank(),
                    provider = if (geminiApiKey.isNotBlank()) "gemini-auto" else "local-quant",
                    model = "Auto Free-Tier",
                    transport = "auto-router",
                    hasApiKey = geminiApiKey.isNotBlank(),
                    tpm = market.getTpmStatus(cur.liveSession.pulseIntervalSec),
                ),
            )
        }
        scope.launch {
            memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
        }
        showToast(
            if (geminiApiKey.isNotBlank()) "Saved Auto Free-Tier Router ($cleanTpm TPM)"
            else "Saved ($cleanTpm TPM · Local Quant Mode)",
        )
    }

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

    private fun compactPineForStorage(src: String): String {
        val lines = src.lines()
        val kept = buildString {
            lines.forEachIndexed { idx, line ->
                if (idx == 0 && line.trimStart().startsWith("//@version")) {
                    appendLine(line)
                } else {
                    val trimmed = line.substringBefore("//").trimEnd()
                    if (trimmed.isNotBlank()) appendLine(trimmed)
                }
            }
        }
        return kept.take(180_000)
    }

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

    // ── On-Device Price Alerts ───────────────────────────────────────────────
    fun addPriceAlert(symbol: String, condition: String, targetPrice: Double, note: String) {
        if (!targetPrice.isFinite() || targetPrice <= 0.0) {
            showToast(stringsFor(_state.value.lang).alertsInvalidPrice)
            return
        }
        val normSym = symbol.trim().uppercase().ifBlank { _state.value.activeSymbol }
        val normCond = condition.trim().uppercase().let { if (it == "BELOW") "BELOW" else "ABOVE" }
        val dec = if (targetPrice < 10.0) 5 else 2
        val alert = PriceAlertItem(
            id = "al-${currentTimeMillis()}-${++alertIdSeq}",
            symbol = normSym,
            condition = normCond,
            targetPrice = targetPrice,
            note = note.trim().ifBlank { "$normSym $normCond ${formatPrice(targetPrice, dec)}" },
            active = true,
            triggered = false,
        )
        val next = listOf(alert) + _state.value.alerts
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        showToast("Alert set: ${alert.symbol} ${alert.condition} ${formatPrice(targetPrice, dec)}")
    }

    fun addPriceAlertLadder(symbol: String, levels: List<AlertLadderLevel>, skippedCount: Int = 0) {
        val normSym = symbol.trim().uppercase().ifBlank { _state.value.activeSymbol }
        val validLevels = levels.filter { it.targetPrice.isFinite() && it.targetPrice > 0.0 }
        val lang = _state.value.lang
        if (validLevels.isEmpty()) {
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
        val nowMs = currentTimeMillis()
        val created = validLevels.map { lv ->
            val normCond = if (lv.condition.equals("BELOW", ignoreCase = true)) "BELOW" else "ABOVE"
            val dec = if (lv.targetPrice < 10.0) 5 else 2
            val fmtPx = formatPrice(lv.targetPrice, dec)
            PriceAlertItem(
                id = "al-$nowMs-${++alertIdSeq}",
                symbol = normSym,
                condition = normCond,
                targetPrice = lv.targetPrice,
                note = AlertLadderHelper.buildLadderNote(normSym, lv, fmtPx),
                active = true,
                triggered = false,
            )
        }
        val next = created.reversed() + _state.value.alerts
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
        val next = _state.value.alerts.map { if (it.id == id) AlertsHelper.toggleOrRearm(it) else it }
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
    }

    fun rearmAlert(id: String) {
        var rearmed: PriceAlertItem? = null
        val next = _state.value.alerts.map {
            if (it.id == id) {
                AlertsHelper.rearm(it).also { updated -> rearmed = updated }
            } else it
        }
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
        var updatedItem: PriceAlertItem? = null
        val next = _state.value.alerts.map { al ->
            if (al.id == id) {
                AlertsHelper.applyEdit(al, condition, targetPrice, note)?.also { updatedItem = it } ?: al
            } else al
        }
        if (updatedItem == null) return
        _state.update { it.copy(alerts = next) }
        persistAlerts(next)
        val dec = if (targetPrice < 10.0) 5 else 2
        showToast("${s.alertsSaveBtn}: ${updatedItem!!.symbol} ${updatedItem!!.condition} ${formatPrice(targetPrice, dec)}")
    }

    fun deleteAlert(id: String) {
        val next = _state.value.alerts.filterNot { it.id == id }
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

    fun checkForAppUpdate(silent: Boolean = false) {
        val curUpd = _state.value.appUpdate
        if (curUpd.status == AppUpdateStatus.CHECKING || curUpd.status == AppUpdateStatus.DOWNLOADING) return
        val curVer = PlatformAppUpdater.currentVersionName()
        val curCode = PlatformAppUpdater.currentVersionCode()
        _state.update {
            it.copy(
                appUpdate = it.appUpdate.copy(
                    currentVersion = curVer,
                    currentVersionCode = curCode,
                    status = AppUpdateStatus.CHECKING,
                    errorMessage = null,
                ),
            )
        }
        scope.launch {
            val res = market.fetchLatestGitHubRelease()
            val now = currentTimeMillis()
            res.onSuccess { rel ->
                val hasNewer = AppUpdateHelper.isUpdateAvailable(curVer, rel.versionName)
                AppLog.i(
                    LogTags.APP,
                    "AppUpdate check OK | current=$curVer latest=${rel.tagName} updateAvailable=$hasNewer apk=${rel.apkName}",
                )
                _state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            currentVersion = curVer,
                            currentVersionCode = curCode,
                            status = if (hasNewer) AppUpdateStatus.UPDATE_AVAILABLE else AppUpdateStatus.UP_TO_DATE,
                            latestRelease = rel,
                            downloadedFilePath = if (hasNewer) it.appUpdate.downloadedFilePath else null,
                            errorMessage = null,
                            lastCheckedMs = now,
                        ),
                    )
                }
                if (hasNewer) {
                    val msg = when (_state.value.lang) {
                        AppLang.TH -> "พบเวอร์ชันใหม่ ${rel.tagName} บน GitHub Releases!"
                        AppLang.EN -> "New update ${rel.tagName} available on GitHub Releases!"
                        AppLang.ZH -> "发现 GitHub Releases 新版本 ${rel.tagName}!"
                        AppLang.VI -> "Có bản cập nhật mới ${rel.tagName} trên GitHub Releases!"
                        AppLang.ID -> "Pembaruan baru ${rel.tagName} tersedia di GitHub Releases!"
                    }
                    showToast(msg)
                } else if (!silent) {
                    val msg = when (_state.value.lang) {
                        AppLang.TH -> "แอปเป็นเวอร์ชันล่าสุดแล้ว (v$curVer)"
                        AppLang.EN -> "Already on the latest version (v$curVer)"
                        AppLang.ZH -> "已是最新版本 (v$curVer)"
                        AppLang.VI -> "Bạn đang dùng bản mới nhất (v$curVer)"
                        AppLang.ID -> "Sudah versi terbaru (v$curVer)"
                    }
                    showToast(msg)
                }
            }.onFailure { err ->
                AppLog.w(LogTags.APP, "AppUpdate check failed: ${err.message}")
                _state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = if (silent && it.appUpdate.latestRelease == null) AppUpdateStatus.IDLE else AppUpdateStatus.ERROR,
                            errorMessage = err.message ?: "Update check failed",
                            lastCheckedMs = now,
                        ),
                    )
                }
                if (!silent) {
                    showToast(
                        when (_state.value.lang) {
                            AppLang.TH -> "ตรวจอัปเดตไม่สำเร็จ: ${err.message ?: "เครือข่ายขัดข้อง"}"
                            AppLang.EN -> "Update check failed: ${err.message ?: "Network error"}"
                            AppLang.ZH -> "检查更新失败: ${err.message ?: "网络错误"}"
                            AppLang.VI -> "Kiểm tra cập nhật thất bại: ${err.message ?: "Lỗi mạng"}"
                            AppLang.ID -> "Gagal memeriksa pembaruan: ${err.message ?: "Kesalahan jaringan"}"
                        },
                    )
                }
            }
        }
    }

    fun downloadAndInstallAppUpdate() {
        val upd = _state.value.appUpdate
        if (upd.status == AppUpdateStatus.DOWNLOADING) return
        val rel = upd.latestRelease ?: run {
            checkForAppUpdate(silent = false)
            return
        }
        if (!AppUpdateHelper.isUpdateAvailable(upd.currentVersion, rel.versionName)) {
            AppLog.i(LogTags.APP, "AppUpdate download skipped — already on latest version (${upd.currentVersion} >= ${rel.versionName})")
            return
        }
        val apkUrl = rel.apkDownloadUrl
        if (apkUrl.isNullOrBlank()) {
            PlatformAppUpdater.openUrl(rel.htmlUrl)
            return
        }
        val apkName = rel.apkName ?: "PersonalAIBot-Trading-${rel.tagName}.apk"
        _state.update {
            it.copy(
                appUpdate = it.appUpdate.copy(
                    status = AppUpdateStatus.DOWNLOADING,
                    downloadProgress = 0f,
                    downloadedBytes = 0L,
                    totalBytes = rel.apkSizeBytes,
                    errorMessage = null,
                ),
            )
        }
        scope.launch {
            val res = PlatformAppUpdater.downloadApk(apkUrl, apkName) { downloaded, total, pct ->
                _state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.DOWNLOADING,
                            downloadedBytes = downloaded,
                            totalBytes = if (total > 0L) total else rel.apkSizeBytes,
                            downloadProgress = pct,
                        ),
                    )
                }
            }
            res.onSuccess { path ->
                _state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.READY_TO_INSTALL,
                            downloadProgress = 1f,
                            downloadedFilePath = path,
                            errorMessage = null,
                        ),
                    )
                }
                installDownloadedApk()
            }.onFailure { err ->
                AppLog.e(LogTags.APP, "AppUpdate APK download failed: ${err.message}", err)
                _state.update {
                    it.copy(
                        appUpdate = it.appUpdate.copy(
                            status = AppUpdateStatus.ERROR,
                            errorMessage = err.message ?: "APK download failed",
                        ),
                    )
                }
                showToast(
                    when (_state.value.lang) {
                        AppLang.TH -> "ดาวน์โหลด APK ไม่สำเร็จ: ${err.message}"
                        AppLang.EN -> "APK download failed: ${err.message}"
                        AppLang.ZH -> "APK 下载失败: ${err.message}"
                        AppLang.VI -> "Tải APK thất bại: ${err.message}"
                        AppLang.ID -> "Gagal mengunduh APK: ${err.message}"
                    },
                )
            }
        }
    }

    fun installDownloadedApk() {
        val path = _state.value.appUpdate.downloadedFilePath ?: return
        if (!PlatformAppUpdater.canRequestPackageInstalls()) {
            PlatformAppUpdater.openInstallUnknownSourcesSettings()
            showToast(
                when (_state.value.lang) {
                    AppLang.TH -> "กรุณาเปิดสิทธิ์ 'ติดตั้งแอปที่ไม่รู้จัก' แล้วกดติดตั้งอีกครั้ง"
                    AppLang.EN -> "Enable 'Install unknown apps' permission, then tap Install again"
                    AppLang.ZH -> "请开启“安装未知应用”权限后再次点击安装"
                    AppLang.VI -> "Hãy bật quyền 'Cài đặt ứng dụng không xác định' rồi chạm Cài đặt lại"
                    AppLang.ID -> "Aktifkan izin 'Pasang aplikasi tidak dikenal', lalu ketuk Pasang lagi"
                },
            )
            return
        }
        val launched = PlatformAppUpdater.installApk(path)
        if (!launched) {
            showToast(
                when (_state.value.lang) {
                    AppLang.TH -> "ไม่สามารถเปิดหน้าติดตั้ง APK ได้ กรุณาลองใหม่"
                    AppLang.EN -> "Could not launch APK installer — please retry"
                    AppLang.ZH -> "无法启动 APK 安装程序，请重试"
                    AppLang.VI -> "Không thể mở trình cài đặt APK — vui lòng thử lại"
                    AppLang.ID -> "Tidak dapat membuka pemasang APK — silakan coba lagi"
                },
            )
        }
    }

    fun openGitHubReleasesPage() {
        val url = _state.value.appUpdate.latestRelease?.htmlUrl ?: AppUpdateHelper.RELEASES_PAGE_URL
        PlatformAppUpdater.openUrl(url)
    }

    private fun evaluatePriceAlerts() {
        val cur = _state.value
        val priceBySym = cur.watchlist.associate { it.symbol.uppercase() to it.price } +
            mapOf(cur.activeSymbol.uppercase() to cur.activePrice, cur.activeDisplaySymbol.uppercase() to cur.activePrice)

        var firedAlert: PriceAlertItem? = null
        val updated = cur.alerts.map { al ->
            if (!al.active || al.triggered) al
            else {
                val px = priceBySym[al.symbol.uppercase()] ?: return@map al
                val hit = (al.condition == "ABOVE" && px >= al.targetPrice) ||
                    (al.condition == "BELOW" && px <= al.targetPrice)
                if (hit) {
                    val f = al.copy(triggered = true, active = false)
                    firedAlert = f
                    f
                } else al
            }
        }
        if (firedAlert != null) {
            AppLog.i(LogTags.TRADE, "Price Alert TRIGGERED | ${firedAlert!!.symbol} ${firedAlert!!.condition} ${firedAlert!!.targetPrice}")
            _state.update { it.copy(alerts = updated) }
            persistAlerts(updated)
            showToast("ALERT TRIGGERED: ${firedAlert!!.note}")
        }
    }
}
