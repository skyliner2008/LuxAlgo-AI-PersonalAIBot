package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.memory.FiveLayerMemoryEngine
import com.personalaibot.trading.memory.PlatformOnnxRuntime
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Manages 5-Layer Memory lifecycle, vector backfill, ONNX EmbeddingGemma 2 downloads,
 * graph/fact curation, and manual Sleep Cycle consolidation.
 * Extracted from [QuantSessionCoordinator] (Wave 88, Cycle 504).
 */
internal class QuantMemoryController(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val memoryEngine: FiveLayerMemoryEngine,
    private val getGeminiApiKey: () -> String,
    private val onToast: (String) -> Unit,
) {
    private var memorySearchSeq: Long = 0L

    fun initFiveLayerMemory() {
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

    fun backfillAndRefresh() {
        scope.launch {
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

    fun archiveCustomTradingFact(fact: String) {
        val clean = fact.trim()
        if (clean.isEmpty()) return
        scope.launch {
            memoryEngine.archiveFact(clean, sourceRole = "user", importance = 0.9f)
            memoryEngine.updateKnowledgeGraphFromTurn(clean, state.value.activeDisplaySymbol)
            refreshMemoryStats()
            val q = state.value.memorySearchQuery
            if (q.isNotBlank()) searchArchivalMemory(q)
            onToast(QuantPromptAndReplyBuilder.factArchivedToast(state.value.lang))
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
                onToast(QuantPromptAndReplyBuilder.factDeletedToast(state.value.lang, id))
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
                onToast(QuantPromptAndReplyBuilder.edgeDeletedToast(state.value.lang, id))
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
}
