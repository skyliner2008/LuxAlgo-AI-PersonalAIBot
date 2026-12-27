package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.memory.FiveLayerMemoryEngine
import com.personalaibot.trading.memory.GeminiCloudEmbeddingProvider
import com.personalaibot.trading.memory.PlatformOnnxRuntime
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.GeminiVoiceCatalog
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.ToolTraceItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.voice.GeminiLiveSpeechReader
import com.personalaibot.trading.voice.GeminiLiveVoiceSession
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Coordinates 5-Layer Memory, AI Persona, Gemini Live bidirectional voice,
 * quota-safe read-aloud TTS, and Quant Chat transcript orchestration.
 * Extracted from `TradingStore` in Cycle 299 (Phase-2 Decomposition).
 */
internal class QuantSessionCoordinator(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val getGeminiApiKey: () -> String,
    private val onToast: (String) -> Unit,
) {
    private val cloudEmbedder = GeminiCloudEmbeddingProvider(market.httpClient, market.jsonSerializer) { getGeminiApiKey() }
    private val memoryEngine = FiveLayerMemoryEngine(cloudEmbedder)
    private var memorySearchSeq: Long = 0L

    private val voiceSession = GeminiLiveVoiceSession(
        scope = scope,
        onTurnCompleted = { userText, aiText, modelUsed, _ ->
            handleCompletedVoiceTurn(userText, aiText, modelUsed)
        },
        onTokensUsed = { delta ->
            market.recordExternalTokens(delta)
            state.update { st ->
                st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
            }
        },
    )

    private val speechReader = GeminiLiveSpeechReader(
        scope = scope,
        onTokensUsed = { delta ->
            market.recordExternalTokens(delta)
            state.update { st ->
                st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
            }
        },
        onErrorToast = onToast,
    )

    fun startCollectorsAndMemory() {
        scope.launch {
            voiceSession.voiceState.collect { vs ->
                state.update { it.copy(voiceLive = vs) }
            }
        }
        scope.launch {
            speechReader.state.collect { sr ->
                state.update {
                    it.copy(
                        speakingMessageId = sr.speakingMessageId,
                        speakingMessageLoading = sr.loading,
                    )
                }
            }
        }
        initFiveLayerMemory()
    }

    fun backfillAndRefresh() {
        scope.launch {
            memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
        }
    }

    private fun initFiveLayerMemory() {
        scope.launch {
            PlatformOnnxRuntime.downloadProgress.collect { p ->
                state.update { it.copy(onnxDownloadProgress = p) }
            }
        }
        scope.launch {
            PlatformOnnxRuntime.statusMessage.collect { msg ->
                state.update { it.copy(onnxStatus = msg) }
            }
        }
        scope.launch {
            PlatformOnnxRuntime.isModelLoaded.collect { loaded ->
                state.update { it.copy(onnxLoaded = loaded) }
                if (loaded) {
                    val reembedded = memoryEngine.backfillEmbeddings()
                    if (reembedded > 0) {
                        onToast(
                            if (state.value.lang == AppLang.TH) "Re-embed ความจำ $reembedded รายการเข้า EmbeddingGemma 2 แล้ว"
                            else "Re-embedded $reembedded facts into EmbeddingGemma 2",
                        )
                    }
                    refreshMemoryStats()
                }
            }
        }
        scope.launch {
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
                state.update { it.copy(chatMessages = restored) }
                AppLog.i(LogTags.MEMORY, "Restored ${restored.size} messages from Layer 2 SQLite Working Memory")
            }
            PlatformOnnxRuntime.initIfDownloaded()
            refreshMemoryStats()
            memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
        }
    }

    fun refreshMemoryStats() {
        scope.launch {
            val stats = memoryEngine.getStats()
            val core = memoryEngine.getCoreMemoryMap()
            val preview = memoryEngine.listCuratedFacts(25)
            val graphEdges = memoryEngine.listGraphRelations(60)
            state.update { st ->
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
        state.update { st ->
            st.copy(
                aiPersona = clean,
                liveSession = st.liveSession.copy(voice = clean.voiceName),
            )
        }
        scope.launch {
            memoryEngine.setIdentityProfile(clean.userName, clean.agentName, clean.tradingStyle, clean.riskRule)
            refreshMemoryStats()
        }
        val msg = when (state.value.lang) {
            AppLang.TH -> "บันทึกตัวตน AI: ${clean.agentName} (เสียง ${clean.voiceName})"
            AppLang.ZH -> "已保存 AI 人设: ${clean.agentName} (音色 ${clean.voiceName})"
            AppLang.VI -> "Đã lưu danh tính AI: ${clean.agentName} (giọng ${clean.voiceName})"
            AppLang.ID -> "Persona AI disimpan: ${clean.agentName} (suara ${clean.voiceName})"
            AppLang.EN -> "Saved AI Persona: ${clean.agentName} (Voice: ${clean.voiceName})"
        }
        onToast(msg)
    }

    fun previewAiPersonaVoice(persona: AiPersonaConfig) {
        if (state.value.voiceLive.active) {
            voiceSession.stop()
        }
        speechReader.previewVoice(
            persona = persona,
            uiLang = state.value.lang,
            apiKey = getGeminiApiKey(),
        )
    }

    fun saveCoreIdentity(userName: String, agentName: String, tradingStyle: String, riskRule: String) {
        val updated = state.value.aiPersona.copy(
            userName = userName.trim(),
            agentName = agentName.trim().ifBlank { state.value.aiPersona.agentName },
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
            memoryEngine.updateKnowledgeGraphFromTurn(clean, state.value.activeDisplaySymbol)
            refreshMemoryStats()
            val q = state.value.memorySearchQuery
            if (q.isNotBlank()) searchArchivalMemory(q)
            val msg = when (state.value.lang) {
                AppLang.TH -> "บันทึกเข้า Archival Memory (768d) แล้ว"
                AppLang.EN -> "Archived to Long-Term Memory (768d)"
                AppLang.ZH -> "已保存至长期档案记忆 (768d)"
                AppLang.VI -> "Đã lưu vào bộ nhớ lưu trữ (768d)"
                AppLang.ID -> "Disimpan ke Memori Arsip (768d)"
            }
            onToast(msg)
        }
    }

    fun searchArchivalMemory(query: String) {
        val seq = ++memorySearchSeq
        val clean = query.trim()
        state.update { it.copy(memorySearchQuery = query, memorySearching = clean.isNotEmpty()) }
        if (clean.isEmpty()) {
            state.update { it.copy(memorySearchResults = emptyList(), memorySearching = false) }
            return
        }
        scope.launch {
            val hits = memoryEngine.searchMemoryInteractive(clean, limit = 10)
            if (seq != memorySearchSeq) return@launch
            state.update { it.copy(memorySearchResults = hits, memorySearching = false) }
        }
    }

    fun deleteArchivalFact(id: Long) {
        scope.launch {
            val deleted = memoryEngine.deleteFact(id)
            if (deleted) {
                state.update { st ->
                    st.copy(
                        archivalFactsPreview = st.archivalFactsPreview.filterNot { it.id == id },
                        memorySearchResults = st.memorySearchResults.filterNot { it.id == id },
                    )
                }
                refreshMemoryStats()
                val msg = when (state.value.lang) {
                    AppLang.TH -> "ลบความจำรายการ #$id แล้ว"
                    AppLang.EN -> "Deleted archival fact #$id"
                    AppLang.ZH -> "已删除记忆条目 #$id"
                    AppLang.VI -> "Đã xóa mục ký ức #$id"
                    AppLang.ID -> "Fakta arsip #$id dihapus"
                }
                onToast(msg)
            }
        }
    }

    fun deleteGraphEdge(id: Long) {
        scope.launch {
            val removed = memoryEngine.deleteGraphRelation(id)
            if (removed) {
                state.update { st ->
                    st.copy(graphEdgesPreview = st.graphEdgesPreview.filterNot { it.id == id })
                }
                refreshMemoryStats()
                val msg = when (state.value.lang) {
                    AppLang.TH -> "ลบความสัมพันธ์กราฟ #$id แล้ว"
                    AppLang.EN -> "Deleted graph relation #$id"
                    AppLang.ZH -> "已删除图关系 #$id"
                    AppLang.VI -> "Đã xóa quan hệ đồ thị #$id"
                    AppLang.ID -> "Relasi grafik #$id dihapus"
                }
                onToast(msg)
            }
        }
    }

    fun downloadLocalOnnxModel() {
        scope.launch {
            onToast(if (state.value.lang == AppLang.TH) "เริ่มดาวน์โหลด EmbeddingGemma 2 Q4 (~205 MB)..." else "Downloading EmbeddingGemma 2 Q4 (~205 MB)...")
            PlatformOnnxRuntime.downloadAndLoadModel()
            refreshMemoryStats()
        }
    }

    fun deleteLocalOnnxModel() {
        PlatformOnnxRuntime.deleteModelFiles()
        refreshMemoryStats()
        onToast(if (state.value.lang == AppLang.TH) "ลบไฟล์ EmbeddingGemma 2 แล้ว" else "Removed EmbeddingGemma 2 model files")
    }

    fun reembedMemoryNow() {
        scope.launch {
            val count = memoryEngine.backfillEmbeddings()
            refreshMemoryStats()
            onToast(if (state.value.lang == AppLang.TH) "อัปเดต Vector ($count รายการ)" else "Re-embedded $count facts")
        }
    }

    fun runManualSleepCycle() {
        if (state.value.sleepCycleRunning) return
        state.update { it.copy(sleepCycleRunning = true) }
        scope.launch {
            val (ok, msg) = memoryEngine.performSleepCycle(keepRecent = 4) { consolidationPrompt ->
                val key = getGeminiApiKey()
                if (key.isNotBlank()) {
                    market.askGeminiAutoDirect(
                        apiKey = key,
                        systemInstruction = "Return strictly valid JSON only for trading memory consolidation.",
                        prompt = consolidationPrompt,
                        langCode = state.value.lang.code,
                        tier = StandaloneMarketClient.GeminiTaskTier.DEEP_QUANT,
                    ).text
                } else null
            }
            val recentWorking = memoryEngine.loadRecentWorking(30)
            state.update { st ->
                st.copy(
                    sleepCycleRunning = false,
                    chatMessages = recentWorking.map { row ->
                        ChatMessageItem("db-${row.id}", row.role, row.content, "", row.providerUsed, row.modelUsed)
                    },
                )
            }
            refreshMemoryStats()
            onToast(if (ok) "Sleep Cycle: $msg" else msg)
        }
    }

    fun startLiveVoiceCall() {
        speechReader.stop()
        scope.launch {
            val cur = state.value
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
                apiKey = getGeminiApiKey(),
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
        val next = !state.value.autoReadReplies
        LocalPrefs.putString(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, VoiceAutoReadHelper.encodeAutoReadPref(next))
        if (!next) {
            speechReader.stop()
        }
        state.update { it.copy(autoReadReplies = next) }
        val lang = state.value.lang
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
        onToast(msg)
    }

    fun toggleReadMessageAloud(messageId: String, content: String) {
        if (state.value.voiceLive.active) {
            voiceSession.stop()
        }
        val cur = state.value
        speechReader.speakMessageSummary(
            messageId = messageId,
            content = content,
            apiKey = getGeminiApiKey(),
            uiLang = cur.lang,
            persona = cur.aiPersona,
        )
    }

    private fun handleCompletedVoiceTurn(userText: String, aiText: String, modelUsed: String) {
        scope.launch {
            val cur = state.value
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
                state.update { it.copy(chatMessages = it.chatMessages + newMsgs) }
                refreshMemoryStats()
            }
        }
    }

    fun sendQuantMessage(text: String) {
        val prompt = text.trim()
        if (prompt.isEmpty() || state.value.chatSending) return
        AppLog.i(LogTags.QUANT, "sendQuantMessage | symbol=${state.value.activeSymbol} tf=${state.value.activeTimeframe} model=${state.value.liveSession.model} prompt='${prompt.take(120)}'")
        val userMsg = ChatMessageItem(id = "u-${currentTimeMillis()}", role = "user", content = prompt, createdAt = "")
        state.update {
            it.copy(
                quantSubTab = QuantSubTab.CHAT,
                quantChatOpen = true,
                chatMessages = it.chatMessages + userMsg,
                chatSending = true,
            )
        }

        scope.launch {
            val cur = state.value
            val apiKey = getGeminiApiKey()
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

            val recalledMemory = memoryEngine.recallMemory(prompt, cur.activeDisplaySymbol)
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

            val geminiRes = if (apiKey.isNotBlank()) {
                market.askGeminiAutoDirect(
                    apiKey = apiKey,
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
                buildOnDeviceQuantReply(cur, isTh, rsi, sup, res, toolTraces, geminiRes?.errorDetail, apiKey.isNotBlank())
            }

            memoryEngine.storeWorkingTurn("assistant", reply.content, reply.modelUsed, reply.providerUsed)
            memoryEngine.updateSafeTradingPreferencesFromUser(prompt, cur.activeDisplaySymbol, cur.activeTimeframe)
            memoryEngine.updateKnowledgeGraphFromTurn("$prompt ${reply.content.take(260)}", cur.activeDisplaySymbol)
            if (prompt.contains("จำไว้") || prompt.contains("remember", ignoreCase = true) || prompt.contains("บันทึก")) {
                memoryEngine.archiveFact("User note (${cur.activeDisplaySymbol}): $prompt", sourceRole = "user", importance = 0.92f)
            }

            val latestTpm = market.getTpmStatus(cur.liveSession.pulseIntervalSec)
            state.update { st ->
                st.copy(
                    chatMessages = st.chatMessages + reply,
                    chatSending = false,
                    liveSession = st.liveSession.copy(tpm = latestTpm),
                )
            }
            refreshMemoryStats()

            val afterState = state.value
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
                    apiKey = getGeminiApiKey(),
                    uiLang = afterState.lang,
                    persona = afterState.aiPersona,
                )
            }

            if (memoryEngine.shouldAutoTriggerSleepCycle() && !state.value.sleepCycleRunning) {
                scope.launch {
                    memoryEngine.performSleepCycle { consolidationPrompt ->
                        val sleepKey = getGeminiApiKey()
                        if (sleepKey.isNotBlank()) {
                            market.askGeminiAutoDirect(
                                apiKey = sleepKey,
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
        hasApiKey: Boolean = false,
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
            hasApiKey -> if (isTh) {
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
        val next = ChatTranscriptHelper.togglePinnedId(state.value.pinnedChatMessageIds, messageId)
        LocalPrefs.putString("pinned_chat_ids_v1", ChatTranscriptHelper.encodePinnedIds(next))
        state.update { it.copy(pinnedChatMessageIds = next) }
        val s = stringsFor(state.value.lang)
        onToast(if (messageId in next) s.chatPinMsg else s.chatUnpinMsg)
    }

    fun notifyTranscriptCopied() {
        onToast(stringsFor(state.value.lang).chatTranscriptCopied)
    }

    fun clearQuantChat() {
        speechReader.stop()
        LocalPrefs.putString("pinned_chat_ids_v1", "")
        state.update { it.copy(chatMessages = emptyList(), pinnedChatMessageIds = emptySet(), quantChatOpen = false) }
        scope.launch {
            memoryEngine.clearWorkingChat()
            refreshMemoryStats()
        }
        onToast(if (state.value.lang == AppLang.TH) "เริ่มแชทใหม่แล้ว" else "Started new chat")
    }

    companion object {
        fun loadPersonaConfig(): AiPersonaConfig = AiPersonaConfig(
            agentName = LocalPrefs.getString("persona_agent_name", "PersonalAIBot").ifBlank { "PersonalAIBot" },
            userName = LocalPrefs.getString("persona_user_name", ""),
            voiceName = GeminiVoiceCatalog.sanitize(LocalPrefs.getString("persona_voice", "Fola")),
            gender = LocalPrefs.getString("persona_gender", "male").let { if (it in setOf("male", "female", "neutral")) it else "male" },
            politeness = LocalPrefs.getString("persona_politeness", "khrap").let { if (it in setOf("khrap", "kha", "casual")) it else "khrap" },
            aiLanguage = LocalPrefs.getString("persona_ai_lang", "auto").ifBlank { "auto" },
            tradingStyle = LocalPrefs.getString("persona_trading_style", "SMC / ICT 15m").ifBlank { "SMC / ICT 15m" },
            riskRule = LocalPrefs.getString("persona_risk_rule", "Max 1% risk/trade").ifBlank { "Max 1% risk/trade" },
        )
    }
}
