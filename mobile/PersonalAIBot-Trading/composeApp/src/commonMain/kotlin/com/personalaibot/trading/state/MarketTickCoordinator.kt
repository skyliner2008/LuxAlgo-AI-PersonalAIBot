package com.personalaibot.trading.state

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.IntelSummarySnapshot
import com.personalaibot.trading.model.PineSignal
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.formatPrice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Coordinates live quote/alert evaluation, paper-position mark-to-market ticks,
 * active-symbol Intel 360° snapshot refresh, and local Pine strategy evaluations.
 * Extracted from `TradingStore.kt` (Cycle 362) to keep the store cleanly `< 900` lines.
 */
internal class MarketTickCoordinator(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val state: MutableStateFlow<TradingUiState>,
    private val currentPaperPortfolioState: (TradingUiState) -> PaperPortfolioState,
    private val applyPaperPortfolioState: (PaperPortfolioState, DecisionMark?) -> Unit,
    private val onClosePosition: (String, String) -> Unit,
    private val onPersistAlerts: (List<PriceAlertItem>) -> Unit,
    private val onToast: (String) -> Unit,
) {
    private fun buildSymbolPriceMap(cur: TradingUiState): Map<String, Double> = buildMap {
        cur.watchlist.forEach {
            put(it.displayTitle.uppercase(), it.price)
            put(it.symbol.uppercase(), it.price)
        }
        put(cur.activeDisplaySymbol.uppercase(), cur.activePrice)
        put(cur.activeSymbol.uppercase(), cur.activePrice)
    }

    fun updatePositionsMarkToMarket() {
        val cur = state.value
        if (cur.positions.isEmpty()) return
        val priceBySym = buildSymbolPriceMap(cur)
        val mtm = QuantPaperEngine.markToMarket(
            portfolio = currentPaperPortfolioState(cur),
            priceBySymbolUpper = priceBySym,
            dailyLossLimitUsd = cur.riskGuardrails.maxDailyLossUsd,
        )
        applyPaperPortfolioState(mtm.state, null)
        mtm.triggeredCloses.forEach { (id, reason) -> onClosePosition(id, reason) }
    }

    fun evaluatePriceAlerts() {
        val cur = state.value
        val priceBySym = buildSymbolPriceMap(cur)
        val outcome = AlertMutationsCoordinator.evaluateTriggers(cur.alerts, priceBySym)
        val fired = outcome.firedAlert ?: return
        AppLog.i(LogTags.TRADE, "Price Alert TRIGGERED | ${fired.symbol} ${fired.condition} ${fired.targetPrice}")
        state.update { it.copy(alerts = outcome.nextAlerts) }
        onPersistAlerts(outcome.nextAlerts)
        onToast("ALERT TRIGGERED: ${fired.note}")
    }

    fun refreshIntelForActiveSymbol() {
        val cur = state.value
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
        state.update {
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
                state.update { st ->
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
        val cur = state.value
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
        state.update {
            it.copy(
                latestPineSignal = sig,
                decisionMarks = (it.decisionMarks + mark).takeLast(30),
            )
        }
        onToast("${action.uppercase()} ${cur.activeDisplaySymbol} @ ${formatPrice(last.close)} — $reason")
    }
}
