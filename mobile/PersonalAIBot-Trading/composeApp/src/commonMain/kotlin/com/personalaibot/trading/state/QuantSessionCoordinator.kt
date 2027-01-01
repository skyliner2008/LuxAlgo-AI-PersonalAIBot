package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.memory.FiveLayerMemoryEngine
import com.personalaibot.trading.memory.GeminiCloudEmbeddingProvider
import com.personalaibot.trading.model.AiPersonaConfig
import com.personalaibot.trading.model.ChatMessageItem
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.ToolTraceItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.storage.LocalPrefsBackupCodec
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.ChatTranscriptHelper
import com.personalaibot.trading.voice.GeminiLiveSpeechReader
import com.personalaibot.trading.voice.GeminiLiveVoiceSession
import com.personalaibot.trading.voice.VoiceAutoReadHelper
import kotlinx.coroutines.CancellationException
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
    private val memoryController = QuantMemoryController(scope, market, state, memoryEngine, getGeminiApiKey, onToast)

    private val voiceSession = GeminiLiveVoiceSession(
        scope = scope,
        onTurnCompleted = { userText, aiText, modelUsed, _ ->
            handleCompletedVoiceTurn(userText, aiText, modelUsed)
        },
        onTokensUsed = { delta ->
            if (delta > 0) {
                market.recordExternalTokens(delta)
                state.update { st ->
                    st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
                }
            }
        },
    )

    private val speechReader = GeminiLiveSpeechReader(
        scope = scope,
        onTokensUsed = { delta ->
            if (delta > 0) {
                market.recordExternalTokens(delta)
                state.update { st ->
                    st.copy(liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)))
                }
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
        memoryController.initFiveLayerMemory()
    }

    fun backfillAndRefresh() = memoryController.backfillAndRefresh()

    fun refreshMemoryStats() = memoryController.refreshMemoryStats()

    fun saveAiPersona(persona: AiPersonaConfig) {
        val clean = LocalPrefsBackupCodec.sanitizePersona(persona)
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
        onToast(QuantPromptAndReplyBuilder.personaSavedToast(state.value.lang, clean.agentName, clean.voiceName))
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

    fun archiveCustomTradingFact(fact: String) = memoryController.archiveCustomTradingFact(fact)

    fun searchArchivalMemory(query: String) = memoryController.searchArchivalMemory(query)

    fun deleteArchivalFact(id: Long) = memoryController.deleteArchivalFact(id)

    fun deleteGraphEdge(id: Long) = memoryController.deleteGraphEdge(id)

    fun downloadLocalOnnxModel() = memoryController.downloadLocalOnnxModel()

    fun deleteLocalOnnxModel() = memoryController.deleteLocalOnnxModel()

    fun reembedMemoryNow() = memoryController.reembedMemoryNow()

    fun runManualSleepCycle() = memoryController.runManualSleepCycle()

    fun startLiveVoiceCall() {
        speechReader.stop()
        scope.launch {
            val cur = state.value
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val personaDirective = persona.buildPersonaDirective(cur.lang)
            val rsi = cur.intelSummary.tvRsi ?: SeedMarketData.computeRsi14(cur.bars)
            val (sup, res) = SeedMarketData.computeSupportResistance(cur.bars)
            val recalledMemory = memoryEngine.recallMemory(
                "${cur.activeDisplaySymbol} ${cur.activeTimeframe} trading strategy",
                cur.activeDisplaySymbol,
            )
            val voiceSysInstruction = QuantPromptAndReplyBuilder.buildVoiceSystemInstruction(
                cur = cur,
                personaDirective = personaDirective,
                targetLang = targetLang,
                rsi = rsi,
                sup = sup,
                res = res,
                recalledMemory = recalledMemory,
            )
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
        val clean = text.trim()
        if (clean.isEmpty()) return
        voiceSession.sendSpokenTextPrompt(clean)
    }

    fun toggleAutoReadReplies() {
        val next = !state.value.autoReadReplies
        LocalPrefs.putString(VoiceAutoReadHelper.PREF_KEY_AUTO_READ, VoiceAutoReadHelper.encodeAutoReadPref(next))
        if (!next) {
            speechReader.stop()
        }
        state.update { it.copy(autoReadReplies = next) }
        onToast(QuantPromptAndReplyBuilder.autoReadToggleToast(state.value.lang, next))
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
            try {
            val cur = state.value
            val apiKey = getGeminiApiKey()
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val isTh = targetLang == AppLang.TH
            val personaDirective = persona.buildPersonaDirective(cur.lang)
            val rsi = cur.intelSummary.tvRsi ?: SeedMarketData.computeRsi14(cur.bars)
            val (sup, res) = SeedMarketData.computeSupportResistance(cur.bars)
            val recalledMemory = memoryEngine.recallMemory(prompt, cur.activeDisplaySymbol)
            memoryEngine.storeWorkingTurn("user", prompt)
            val (sysInstruction, contextData) = QuantPromptAndReplyBuilder.buildChatPromptBundle(
                cur = cur,
                personaDirective = personaDirective,
                targetLang = targetLang,
                rsi = rsi,
                sup = sup,
                res = res,
                recalledMemory = recalledMemory,
            )
            val taskTier = market.classifyTaskTier(prompt)
            val toolTraces = QuantPromptAndReplyBuilder.buildQuantToolTraces(cur, rsi)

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
                QuantPromptAndReplyBuilder.buildOnDeviceQuantReply(cur, isTh, rsi, sup, res, toolTraces, geminiRes?.errorDetail, apiKey.isNotBlank())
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
            } catch (e: CancellationException) {
                state.update { it.copy(chatSending = false) }
                throw e
            } catch (e: Exception) {
                AppLog.e(LogTags.QUANT, "sendQuantMessage failed: ${e.message}", e)
                state.update { it.copy(chatSending = false) }
                onToast(e.message ?: "Quant error")
            }
        }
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
        fun loadPersonaConfig(): AiPersonaConfig = LocalPrefsBackupCodec.sanitizePersona(
            AiPersonaConfig(
                agentName = LocalPrefs.getString("persona_agent_name", "PersonalAIBot"),
                userName = LocalPrefs.getString("persona_user_name", ""),
                voiceName = LocalPrefs.getString("persona_voice", "Fola"),
                gender = LocalPrefs.getString("persona_gender", "male"),
                politeness = LocalPrefs.getString("persona_politeness", "khrap"),
                aiLanguage = LocalPrefs.getString("persona_ai_lang", "auto"),
                tradingStyle = LocalPrefs.getString("persona_trading_style", "SMC / ICT 15m"),
                riskRule = LocalPrefs.getString("persona_risk_rule", "Max 1% risk/trade"),
            ),
        )
    }
}
