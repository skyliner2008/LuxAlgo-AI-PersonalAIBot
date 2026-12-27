package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.model.AgentRunItem
import com.personalaibot.trading.model.AgentStageItem
import com.personalaibot.trading.model.LiveInsightItem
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
        val notionalUsd = q.notionalUsd
        val tpPrice = if (bias == "long") cur.activePrice * (1.0 + tpPct / 100.0) else cur.activePrice * (1.0 - tpPct / 100.0)
        val slPrice = if (bias == "long") cur.activePrice * (1.0 - slPct / 100.0) else cur.activePrice * (1.0 + slPct / 100.0)
        val estRiskUsd = notionalUsd * (slPct / 100.0)

        val duplicateSameSide = cur.positions.any {
            it.symbol.equals(cur.activeDisplaySymbol, ignoreCase = true) && it.side == bias
        }
        val corrGuard = if (bias == "neutral") null else QuantPaperEngine.evaluatePortfolioCorrelationGuard(
            equity = cur.equity,
            symbol = cur.activeDisplaySymbol,
            side = bias,
            proposedNotionalUsd = notionalUsd,
            positions = cur.positions.map {
                PortfolioExposurePosition(symbol = it.symbol, side = it.side, notionalUsd = abs(it.marketValue))
            },
        )
        val corrBlocked = corrGuard != null && !corrGuard.allowed && !duplicateSameSide
        val riskOk = bias != "neutral" &&
            !cur.killSwitchOn &&
            !duplicateSameSide &&
            !corrBlocked &&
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
                val cg = corrGuard!!
                execSummary = when (cg.reason) {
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

        val postExec = state.value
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

    private suspend fun executeSinglePulse() {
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
}
