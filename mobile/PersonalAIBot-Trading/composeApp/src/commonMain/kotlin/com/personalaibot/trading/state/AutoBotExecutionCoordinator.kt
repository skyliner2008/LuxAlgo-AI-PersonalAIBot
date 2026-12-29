package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.QuantSubTab
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.WatchlistScannerHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * Coordinates Auto-Bot loop, Watchlist Opportunity Scanner, Co-Pilot Proposals,
 * 4-Agent Risk-Gated Execution Cycle, Live Pulse, and Gemini Auto-Router settings.
 * Extracted from `TradingStore` in Cycle 299 (Phase-2 Decomposition).
 */
internal class AutoBotExecutionCoordinator(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val getGeminiApiKey: () -> String,
    private val setGeminiApiKey: (String) -> Unit,
    private val onComputeQuantConfluence: (TradingUiState) -> QuantConfluenceResult,
    private val onSubmitOrder: (
        action: String,
        notionalUsd: Double,
        tpPct: Double?,
        slPct: Double?,
        overrideDisplaySymbol: String?,
        overridePrice: Double?,
    ) -> Boolean,
    private val onOpenSymbolOnChart: (WatchlistItem) -> Unit,
    private val onBackfillMemory: () -> Unit,
    private val onToast: (String) -> Unit,
) {
    private var pulseJob: Job? = null
    private var autoBotJob: Job? = null
    private var watchlistScanSeq = 0L

    private val pulseAndSettings = AutoBotPulseAndSettingsController(
        scope = scope,
        market = market,
        state = state,
        getGeminiApiKey = getGeminiApiKey,
        setGeminiApiKey = setGeminiApiKey,
        onComputeQuantConfluence = onComputeQuantConfluence,
        onBackfillMemory = onBackfillMemory,
        onToast = onToast,
    )

    fun cancelJobs() {
        autoBotJob?.cancel()
        pulseJob?.cancel()
    }

    fun setAutonomyMode(mode: String) {
        val cur = state.value
        val isTh = cur.lang == AppLang.TH
        if (cur.killSwitchOn && mode != "paused") {
            onToast(if (isTh) "ปุ่ม Kill Switch เปิดอยู่ — ปลดล็อกใน เมนู ก่อนเปิดบอท" else "Kill Switch is ON — disarm in Menu first")
            return
        }
        LocalPrefs.putString("autonomy_mode", mode)
        AppLog.i(LogTags.QUANT, "Autonomy mode changed -> ${mode.uppercase()} (autoBotRunning=${cur.autoBotRunning})")
        if (mode == "paused") {
            cancelJobs()
            state.update {
                it.copy(
                    autonomyMode = "paused",
                    autoBotRunning = false,
                    pendingProposal = null,
                    liveSession = it.liveSession.copy(pulseEnabled = false),
                )
            }
            onToast(if (isTh) "โหมด หยุดพัก: ระงับบอทและการสแกนอัตโนมัติแล้ว" else "Paused: Auto-Bot & scanning halted")
        } else {
            state.update { it.copy(autonomyMode = mode) }
            val msg = when (mode) {
                "full-auto" -> if (isTh) "โหมด Full-Auto: รัน 4 เอเจนต์จะส่งออเดอร์ผ่านด่านความเสี่ยงอัตโนมัติ" else "Full-Auto: 4-Agent pipeline will auto-execute within Risk Gate"
                else -> if (isTh) "โหมด Co-Pilot: บอทจะวิเคราะห์และส่งแผนเทรดให้คุณกดยืนยันก่อน" else "Co-Pilot: Bot proposes trade plans for your approval"
            }
            onToast(msg)
        }
    }

    fun toggleAutoBotLoop(enabled: Boolean) {
        val cur = state.value
        val isTh = cur.lang == AppLang.TH
        if (enabled && (cur.autonomyMode == "paused" || cur.killSwitchOn)) {
            onToast(if (isTh) "เปลี่ยนจากโหมด หยุดพัก เป็น Co-Pilot หรือ Full-Auto ก่อนเปิดสแกนอัตโนมัติ" else "Switch from Paused to Co-Pilot or Full-Auto first")
            return
        }
        autoBotJob?.cancel()
        state.update {
            it.copy(
                autoBotRunning = enabled,
                liveSession = it.liveSession.copy(pulseEnabled = enabled),
            )
        }
        AppLog.i(LogTags.QUANT, "Auto-Bot continuous loop -> $enabled (mode=${cur.autonomyMode})")
        if (enabled) {
            autoBotJob = scope.launch {
                while (isActive && state.value.autoBotRunning && state.value.autonomyMode != "paused" && !state.value.killSwitchOn) {
                    executeSinglePulse()
                    runFourAgentCycleInternal(forceExecute = false, silentToast = true)
                    val waitSec = maxOf(market.getTpmStatus(30).recommendedPulseIntervalSec, 30)
                    AppLog.d(LogTags.QUANT, "Auto-Bot loop sleeping ${waitSec}s before next cycle")
                    delay(waitSec * 1000L)
                }
            }
            onToast(
                if (isTh) "เปิดสแกนบอทอัตโนมัติแล้ว (${cur.autonomyMode.uppercase()} · ทุก 30 วิ)"
                else "Auto-Bot loop started (${cur.autonomyMode.uppercase()} · every 30s)",
            )
        } else {
            onToast(if (isTh) "ปิดสแกนอัตโนมัติแล้ว" else "Auto-Bot loop stopped")
        }
    }

    fun approvePendingProposal() {
        val proposal = state.value.pendingProposal ?: return
        val isTh = state.value.lang == AppLang.TH
        AppLog.i(LogTags.TRADE, "User APPROVED Co-Pilot proposal | ${proposal.displaySymbol} ${proposal.side.uppercase()} @ ${proposal.entryPrice}")
        val executed = onSubmitOrder(
            proposal.side,
            proposal.notionalUsd,
            proposal.tpPct,
            proposal.slPct,
            proposal.displaySymbol,
            proposal.entryPrice,
        )
        state.update { st ->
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
        val proposal = state.value.pendingProposal ?: return
        val isTh = state.value.lang == AppLang.TH
        AppLog.i(LogTags.QUANT, "User REJECTED Co-Pilot proposal | ${proposal.displaySymbol} ${proposal.side.uppercase()}")
        state.update { st ->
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
        onToast(if (isTh) "ข้ามแผนเทรด ${proposal.displaySymbol} แล้ว" else "Skipped ${proposal.displaySymbol} proposal")
    }

    fun scanWatchlistOpportunities() {
        if (state.value.scannerRunning) return
        val seq = ++watchlistScanSeq
        val snapshot = state.value
        val targets = WatchlistScannerHelper.selectTargets(snapshot.watchlist)
        val tf = snapshot.activeTimeframe
        val eq = snapshot.equity
        scope.launch {
            state.update { it.copy(scannerRunning = true) }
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
                state.update {
                    it.copy(
                        scannerRunning = false,
                        opportunityFeed = ranked,
                        lastOpportunityScanMs = scannedAt,
                    )
                }
                val toast = when (state.value.lang) {
                    AppLang.TH -> "สแกนแล้ว ${ranked.size} สินทรัพย์ • พบโอกาส $actionable รายการ"
                    AppLang.EN -> "Scanned ${ranked.size} assets • $actionable actionable setup(s)"
                    AppLang.ZH -> "已扫描 ${ranked.size} 个品种 • 发现 $actionable 个机会"
                    AppLang.VI -> "Đã quét ${ranked.size} mã • $actionable cơ hội"
                    AppLang.ID -> "Memindai ${ranked.size} aset • $actionable peluang"
                }
                onToast(toast)
            } catch (e: Exception) {
                if (seq == watchlistScanSeq) {
                    state.update { it.copy(scannerRunning = false) }
                    AppLog.w(LogTags.QUANT, "scanWatchlistOpportunities failed: ${e.message}")
                }
            }
        }
    }

    fun openOpportunityOnChart(op: SignalOpportunityItem) {
        val item = state.value.watchlist.find { it.symbol.equals(op.symbol, ignoreCase = true) } ?: return
        onOpenSymbolOnChart(item)
    }

    fun proposeFromOpportunity(op: SignalOpportunityItem) {
        val proposal = WatchlistScannerHelper.buildProposalFromOpportunity(op, currentTimeMillis()) ?: return
        state.update {
            it.copy(
                pendingProposal = proposal,
                quantSubTab = QuantSubTab.AUTOBOT,
            )
        }
        val sideText = proposal.side.uppercase()
        val msg = when (state.value.lang) {
            AppLang.TH -> "สร้างแผน Co-Pilot: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.EN -> "Proposal ready: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.ZH -> "已生成建议：$sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.VI -> "Đề xuất sẵn sàng: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
            AppLang.ID -> "Proposal siap: $sideText ${proposal.displaySymbol} (${proposal.confidence}%)"
        }
        onToast(msg)
    }

    fun runFourAgentCycle(forceExecute: Boolean = false) {
        scope.launch {
            runFourAgentCycleInternal(forceExecute = forceExecute, silentToast = false)
        }
    }

    private suspend fun runFourAgentCycleInternal(forceExecute: Boolean, silentToast: Boolean) {
        val cur = state.value
        if (cur.cycleRunning) return
        val isTh = cur.lang == AppLang.TH
        state.update { it.copy(cycleRunning = true) }

        val q = onComputeQuantConfluence(cur)
        val bias = q.bias
        val conf = q.confidence
        val tpPct = q.tpPct
        val slPct = q.slPct
        val rawNotionalUsd = q.notionalUsd
        val tpPrice = if (bias == "long") cur.activePrice * (1.0 + tpPct / 100.0) else cur.activePrice * (1.0 - tpPct / 100.0)
        val slPrice = if (bias == "long") cur.activePrice * (1.0 - slPct / 100.0) else cur.activePrice * (1.0 + slPct / 100.0)

        val duplicateSameSide = cur.positions.any {
            it.symbol.equals(cur.activeDisplaySymbol, ignoreCase = true) && it.side == bias
        }
        val corrGuard = if (bias == "neutral") null else QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = cur.equity,
            symbol = cur.activeDisplaySymbol,
            side = bias,
            proposedNotionalUsd = rawNotionalUsd,
            positions = cur.positions.map {
                PortfolioExposurePosition(symbol = it.symbol, side = it.side, notionalUsd = abs(it.marketValue))
            },
        )
        val corrBlocked = corrGuard != null && !corrGuard.allowed && !duplicateSameSide
        val liveAdmission = AutoBotLiveAdmissionHelper.evaluate(
            cur = cur,
            bias = bias,
            notionalUsd = rawNotionalUsd,
            slPct = slPct,
            tpPct = tpPct,
            atrPct = q.atrPct,
            nowMs = currentTimeMillis(),
        )
        val admissionBlocked = liveAdmission != null && !liveAdmission.allowed && !duplicateSameSide && !corrBlocked
        val notionalUsd = liveAdmission?.adjustedNotionalUsd ?: rawNotionalUsd
        val estRiskUsd = liveAdmission?.adjustedRiskUsd ?: (notionalUsd * (slPct / 100.0))
        val admitTaperSuffix = if (liveAdmission != null) AutoBotLiveAdmissionHelper.formatTaperSuffix(liveAdmission) else ""
        val riskOk = bias != "neutral" &&
            !cur.killSwitchOn &&
            !duplicateSameSide &&
            !corrBlocked &&
            !admissionBlocked &&
            cur.riskHud.dailyHeadroom > estRiskUsd &&
            cur.riskHud.maxHeadroom > estRiskUsd

        var aiNote: String? = null
        var usedModel = "on-device-4-agent"
        var usedProv = "local-quant"
        val apiKey = getGeminiApiKey()
        if (apiKey.isNotBlank()) {
            val persona = cur.aiPersona
            val targetLang = persona.resolvedLanguage(cur.lang)
            val gRes = market.askGeminiAutoDirect(
                apiKey = apiKey,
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

        var nextProposal: TradeProposalItem? = state.value.pendingProposal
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
            corrBlocked -> {
                finalAct = "blocked"
                execSummary = AutoBotPulseAndSettingsController.formatCorrelationBlockSummary(corrGuard!!, bias, isTh)
                nextProposal = null
            }
            admissionBlocked -> {
                finalAct = "blocked"
                execSummary = AutoBotLiveAdmissionHelper.formatBlockSummary(liveAdmission!!, isTh)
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
                val executed = onSubmitOrder(if (bias == "long") "buy" else "sell", notionalUsd, tpPct, slPct, null, null)
                finalAct = if (executed) "executed" else "blocked"
                execSummary = if (executed) {
                    if (isTh) {
                        "Full-Auto เปิดออเดอร์จำลอง ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)$admitTaperSuffix"
                    } else {
                        "Full-Auto executed paper ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (ATR TP +${formatPrice(tpPct, 1)}% / SL -${formatPrice(slPct, 1)}%)$admitTaperSuffix"
                    }
                } else {
                    if (isTh) "คำสั่งไม่ผ่านด่านความเสี่ยง Prop Risk Gate" else "Order rejected by Prop Risk Gate"
                }
                nextProposal = null
            }
            else -> {
                finalAct = "proposed"
                execSummary = if (isTh) {
                    "Co-Pilot สร้างแผน ${bias.uppercase()} ขนาด $${formatPrice(notionalUsd, 0)} (R:R 2:1)$admitTaperSuffix รอคุณกดยืนยันด้านบน"
                } else {
                    "Co-Pilot prepared ${bias.uppercase()} $${formatPrice(notionalUsd, 0)} (2:1 R:R)$admitTaperSuffix — awaiting your approval"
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

        val postExec = state.value
        val run = AutoBotPulseAndSettingsController.buildFourAgentRunItem(
            isTh = isTh,
            symbol = cur.activeDisplaySymbol,
            activePrice = cur.activePrice,
            usedProv = usedProv,
            usedModel = usedModel,
            finalAct = finalAct,
            bias = bias,
            conf = conf,
            riskOk = riskOk,
            notionalUsd = notionalUsd,
            estRiskUsd = estRiskUsd,
            slPrice = slPrice,
            analystSummary = analystSummary,
            execSummary = execSummary,
            postExec = postExec,
        )
        state.update { st ->
            st.copy(
                agentRuns = listOf(run) + st.agentRuns.take(14),
                pendingProposal = nextProposal,
                cycleRunning = false,
                liveSession = st.liveSession.copy(tpm = market.getTpmStatus(st.liveSession.pulseIntervalSec)),
            )
        }
        AppLog.i(LogTags.QUANT, "4-Agent Cycle finished | ${run.symbol} -> ${run.orderSummary} (autonomy=${cur.autonomyMode}, score=${q.score}, notional=$notionalUsd, proposal=${nextProposal != null})")
        if (!silentToast) {
            onToast("4-Agent: ${run.orderSummary}")
        }
    }

    fun triggerLivePulseNow(toggleLoop: Boolean? = null) {
        if (toggleLoop != null) {
            toggleAutoBotLoop(toggleLoop)
            return
        }
        scope.launch { executeSinglePulse() }
    }

    private suspend fun executeSinglePulse() = pulseAndSettings.executeSinglePulse()
    fun testGeminiConnection(apiKeyInput: String, onResult: (Boolean, String) -> Unit) =
        pulseAndSettings.testGeminiConnection(apiKeyInput, onResult)
    fun saveGeminiSettings(tpmCap: Int, apiKey: String) =
        pulseAndSettings.saveGeminiSettings(tpmCap, apiKey)
}
