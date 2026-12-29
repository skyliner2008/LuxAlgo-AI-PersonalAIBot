package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.AgentStageItem
import com.personalaibot.trading.model.LiveInsightItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.formatPrice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Live Pulse execution, Gemini Free-Tier Auto-Router settings/ping, and
 * 4-Agent Run formatting helpers extracted from [AutoBotExecutionCoordinator] in Cycle 519.
 */
internal class AutoBotPulseAndSettingsController(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val getGeminiApiKey: () -> String,
    private val setGeminiApiKey: (String) -> Unit,
    private val onComputeQuantConfluence: (TradingUiState) -> QuantConfluenceResult,
    private val onBackfillMemory: () -> Unit,
    private val onToast: (String) -> Unit,
) {
    suspend fun executeSinglePulse() {
        if (state.value.pulseRunning) return
        state.update { it.copy(pulseRunning = true) }
        val cur = state.value
        val isTh = cur.lang == AppLang.TH
        val q = onComputeQuantConfluence(cur)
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

        val apiKey = getGeminiApiKey()
        if (apiKey.isNotBlank()) {
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val res = market.askGeminiAutoDirect(
                apiKey = apiKey,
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
        state.update { st ->
            st.copy(
                pulseRunning = false,
                liveInsights = listOf(insight) + st.liveInsights.take(24),
                liveSession = st.liveSession.copy(
                    pulseCount = st.liveSession.pulseCount + 1,
                    tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec),
                ),
            )
        }
        onToast("${insight.symbol} ${insight.bias.uppercase()} (${insight.confidence}%)")
    }

    fun testGeminiConnection(apiKeyInput: String, onResult: (Boolean, String) -> Unit) {
        val keyToTest = apiKeyInput.trim().ifEmpty { getGeminiApiKey().trim() }
        AppLog.i(LogTags.GEMINI, "testGeminiConnection clicked | router=AutoFreeTier key=${maskSecret(keyToTest)}")
        if (keyToTest.isEmpty()) {
            onResult(false, if (state.value.lang == AppLang.TH) "กรุณาวาง GEMINI_API_KEY ก่อนทดสอบ" else "Please paste GEMINI_API_KEY first")
            return
        }
        scope.launch {
            val res = market.askGeminiAutoDirect(
                apiKey = keyToTest,
                systemInstruction = "Reply with OK in 2 words.",
                prompt = "Ping",
                langCode = state.value.lang.code,
                tier = StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE,
            )
            state.update { it.copy(liveSession = it.liveSession.copy(tpm = market.getTpmStatus(it.liveSession.pulseIntervalSec))) }
            if (res.text != null) {
                AppLog.i(LogTags.GEMINI, "testGeminiConnection SUCCESS | ${res.providerUsed}/${res.modelUsed} (${res.tokensUsed} tok)")
                onResult(true, "✓ Auto Router OK: ${res.modelUsed} (${res.tokensUsed} tok)")
            } else {
                AppLog.e(LogTags.GEMINI, "testGeminiConnection FAILED | ${res.errorDetail}")
                onResult(false, res.errorDetail ?: "Connection failed")
            }
        }
    }

    fun saveGeminiSettings(tpmCap: Int, apiKey: String) {
        val cleanTpm = tpmCap.coerceAtLeast(5_000)
        if (apiKey.isNotBlank()) {
            val trimmed = apiKey.trim()
            setGeminiApiKey(trimmed)
            LocalPrefs.putString("gemini_api_key", trimmed)
        }
        val currentKey = getGeminiApiKey()
        LocalPrefs.putString("live_model", "auto")
        LocalPrefs.putString("tpm_cap", cleanTpm.toString())
        market.setTpmLimit(cleanTpm)
        AppLog.i(LogTags.APP, "saveGeminiSettings | router=AutoFreeTier tpmCap=$cleanTpm key=${maskSecret(currentKey)}")

        state.update { cur ->
            cur.copy(
                liveSession = cur.liveSession.copy(
                    connected = currentKey.isNotBlank(),
                    provider = if (currentKey.isNotBlank()) "gemini-auto" else "local-quant",
                    model = "Auto Free-Tier",
                    transport = "auto-router",
                    hasApiKey = currentKey.isNotBlank(),
                    tpm = market.getTpmStatus(cur.liveSession.pulseIntervalSec),
                ),
            )
        }
        onBackfillMemory()
        onToast(
            if (currentKey.isNotBlank()) "Saved Auto Free-Tier Router ($cleanTpm TPM)"
            else "Saved ($cleanTpm TPM · Local Quant Mode)",
        )
    }

    companion object {
        fun formatCorrelationBlockSummary(
            cg: PortfolioCorrelationGuardResult,
            bias: String,
            isTh: Boolean,
        ): String = when (cg.reason) {
            "PORTFOLIO_GROSS_EXPOSURE_CAP" ->
                if (isTh) "บล็อก: สัดส่วนพอร์ตรวม $${formatPrice(cg.projectedGrossExposureUsd, 0)} เกินเพดาน $${formatPrice(cg.maxGrossExposureUsd, 0)}"
                else "Blocked: Gross exposure $${formatPrice(cg.projectedGrossExposureUsd, 0)} exceeds $${formatPrice(cg.maxGrossExposureUsd, 0)} cap"
            "CORRELATED_EXPOSURE_CAP" ->
                if (isTh) "บล็อก: ความเสี่ยงกลุ่ม ${cg.targetCluster} ${bias.uppercase()} $${formatPrice(cg.projectedClusterExposureUsd, 0)} เกินเพดาน $${formatPrice(cg.maxClusterExposureUsd, 0)}"
                else "Blocked: Correlated ${cg.targetCluster} ${bias.uppercase()} $${formatPrice(cg.projectedClusterExposureUsd, 0)} exceeds $${formatPrice(cg.maxClusterExposureUsd, 0)} cap"
            else ->
                if (isTh) "บล็อก: ถือสินทรัพย์กลุ่มเดียวกัน (${cg.targetCluster} ${bias.uppercase()}) อยู่แล้ว — ป้องกันความเสี่ยงซ้อนทับ"
                else "Blocked: Already holding correlated ${cg.targetCluster} ${bias.uppercase()} position — avoiding stacked risk"
        }

        fun buildFourAgentRunItem(
            isTh: Boolean,
            symbol: String,
            activePrice: Double,
            usedProv: String,
            usedModel: String,
            finalAct: String,
            bias: String,
            conf: Int,
            riskOk: Boolean,
            notionalUsd: Double,
            estRiskUsd: Double,
            slPrice: Double,
            analystSummary: String,
            execSummary: String,
            postExec: TradingUiState,
        ): AgentRunItem = AgentRunItem(
            id = "run-${currentTimeMillis()}",
            startedAt = if (isTh) "เมื่อสักครู่" else "just now",
            symbol = symbol,
            providerUsed = usedProv,
            modelUsed = usedModel,
            finalAction = finalAct,
            orderSummary = "${finalAct.uppercase()} ${bias.uppercase()} ($conf%) @ ${formatPrice(activePrice)}",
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
    }
}
