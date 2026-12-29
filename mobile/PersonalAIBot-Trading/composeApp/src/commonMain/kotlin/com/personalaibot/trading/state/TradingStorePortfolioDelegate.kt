package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.stringsFor
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.Json

/**
 * Paper portfolio ledger, persistence, order execution, Prop Risk Gate guardrails,
 * and Kill Switch state management extracted from [TradingStore] in Cycle 519.
 */
internal class TradingStorePortfolioDelegate(
    private val json: Json,
    private val state: MutableStateFlow<TradingUiState>,
    private val onCancelAutoBotJobs: () -> Unit,
    private val onToast: (String) -> Unit,
) {
    private var realizedWins = 0
    private var realizedLosses = 0
    private var grossWinUsd = 0.0
    private var grossLossUsd = 0.0
    private var highWaterMarkUsd = 100_000.0
    private var dailyStartEquityUsd = 100_000.0

    fun currentPaperPortfolioState(cur: TradingUiState = state.value): PaperPortfolioState =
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

    fun applyPaperPortfolioState(next: PaperPortfolioState, extraMark: DecisionMark? = null) {
        realizedWins = next.realizedWins
        realizedLosses = next.realizedLosses
        grossWinUsd = next.grossWinUsd
        grossLossUsd = next.grossLossUsd
        highWaterMarkUsd = next.highWaterMark
        dailyStartEquityUsd = next.dailyStartEquity
        state.update {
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

    private fun persistPaperPortfolio() {
        val cur = state.value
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

    fun restorePaperPortfolio() {
        val saved = TradingStorePrefsCodec.loadPaperPortfolio(json) ?: return
        realizedWins = saved.realizedWins
        realizedLosses = saved.realizedLosses
        grossWinUsd = saved.grossWinUsd
        grossLossUsd = saved.grossLossUsd
        highWaterMarkUsd = saved.highWaterMark.coerceAtLeast(100_000.0)
        dailyStartEquityUsd = saved.dailyStartEquity.coerceAtLeast(1.0)
        val unreal = saved.positions.sumOf { it.unrealizedPnl }
        val eq = saved.cash + unreal
        state.update {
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

    fun computeQuantConfluence(cur: TradingUiState): QuantConfluenceResult =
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
        val cur = state.value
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
            onToast(toast)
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
        onToast("EXECUTED ${action.uppercase()} $targetDisplay @ ${formatPrice(pos.averageEntryPrice)} ($${formatPrice(pos.marketValue, 0)})")
        AppLog.i(LogTags.TRADE, "submitOrder EXECUTED | $action $targetSymbol @ ${formatPrice(pos.averageEntryPrice)} notional=${pos.marketValue} fee=${formatPrice(outcome.entryFeeUsd, 2)} tp=${pos.takeProfit} sl=${pos.stopLoss}")
        return true
    }

    fun closePosition(posId: String, closeReason: String = "MANUAL") {
        val cur = state.value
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
        onToast("$closeReason ${pos.symbol}: ${formatSignedMoney(pnl)}")
    }

    fun resetPaperPortfolio() {
        applyPaperPortfolioState(PaperPortfolioState())
        persistPaperPortfolio()
        onToast(if (state.value.lang == AppLang.TH) "รีเซ็ตพอร์ตจำลองเป็น $100,000 แล้ว" else "Paper portfolio reset to $100,000")
    }

    fun saveRiskGuardrails(config: RiskGuardrailsConfig) {
        val clean = QuantPaperEngine.sanitizeGuardrails(config)
        TradingStorePrefsCodec.persistRiskGuardrails(json, clean)
        if (clean.killSwitchArmed) {
            onCancelAutoBotJobs()
            LocalPrefs.putString("autonomy_mode", "paused")
        }
        state.update { cur ->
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
        val s = stringsFor(state.value.lang)
        onToast("${s.botRiskTitle}: $${formatPrice(clean.maxDailyLossUsd, 0)} / $${formatPrice(clean.maxPositionNotionalUsd, 0)} / ${formatPrice(clean.riskPerTradePct, 2)}%")
    }

    fun toggleKillSwitch() {
        val next = !state.value.killSwitchOn
        AppLog.w(LogTags.APP, "Kill Switch toggled -> $next")
        val updatedCfg = state.value.riskGuardrails.copy(killSwitchArmed = next)
        TradingStorePrefsCodec.persistRiskGuardrails(json, updatedCfg)
        if (next) {
            onCancelAutoBotJobs()
            LocalPrefs.putString("autonomy_mode", "paused")
        }
        state.update {
            it.copy(
                killSwitchOn = next,
                riskGuardrails = updatedCfg,
                autonomyMode = if (next) "paused" else it.autonomyMode,
                autoBotRunning = if (next) false else it.autoBotRunning,
                pendingProposal = if (next) null else it.pendingProposal,
                liveSession = if (next) it.liveSession.copy(pulseEnabled = false) else it.liveSession,
            )
        }
        onToast(if (next) "MASTER KILL SWITCH ARMED" else "Kill Switch Disarmed")
    }
}
