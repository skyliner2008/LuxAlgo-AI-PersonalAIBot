package com.personalaibot.trading.state

data class PreTradeAdmissionInput(
    val symbol: String,
    val side: String,
    val timeframe: String,
    val entryPrice: Double,
    val stopLossPrice: Double,
    val takeProfitPrice: Double,
    val proposedNotionalUsd: Double,
    val equity: Double,
    val dailyStartEquity: Double,
    val intradayHighWaterMark: Double,
    val dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
    val baseRiskPerTradePct: Double,
    val sessionStartMs: Long,
    val nowMs: Long,
    val quoteTimestampMs: Long?,
    val bid: Double? = null,
    val ask: Double? = null,
    val spreadBps: Double? = null,
    val prevClose: Double? = null,
    val openPrice: Double? = null,
    val minutesSinceOpen: Double? = null,
    val positions: List<PortfolioExposurePosition> = emptyList(),
    val recentIntents: List<OrderIntentRecord> = emptyList(),
    val clientIntentId: String? = null,
    val newsEventTimestampsMs: List<Long> = emptyList(),
    val blackoutBufferMs: Long = QuantSessionBlackoutGuard.DEFAULT_NEWS_BLACKOUT_BUFFER_MS,
    val dailyTradeTimestampsMs: List<Long> = emptyList(),
    val maxDailyTrades: Int = QuantSessionBlackoutGuard.DEFAULT_MAX_DAILY_TRADES,
    val profitTargetPct: Double? = QuantSessionBlackoutGuard.DEFAULT_DAILY_PROFIT_TARGET_PCT,
    val atrValue: Double? = null,
    val atrMultiplier: Double = QuantAtrStopRrGuard.DEFAULT_ATR_STOP_MULTIPLIER,
    val minRrRatio: Double = QuantAtrStopRrGuard.DEFAULT_MIN_NET_RR,
    val roundTripFeeBps: Double = QuantAtrStopRrGuard.DEFAULT_ROUND_TRIP_FEE_BPS,
    val roundTripSlippageBps: Double? = null,
    val maxStopPct: Double = QuantAtrStopRrGuard.MAX_STOP_DISTANCE_PCT,
    val autoClampStop: Boolean = false,
    val requestedLeverage: Double? = null,
    val isReduceOnly: Boolean = false,
)

data class PreTradeAdmissionResult(
    val allowed: Boolean,
    val rejectedStage: String?,
    val reason: String?,
    val evaluatedStages: List<String>,
    val effectiveRiskMultiplier: Double,
    val effectiveRiskPerTradePct: Double,
    val effectiveStopPrice: Double,
    val netRr: Double,
    val exemptedReduceOnly: Boolean,
)

/**
 * Unified Pre-Trade Order-Admission Pipeline Aggregator.
 * Executes all 9 risk, session, execution-quality, and portfolio guards in strict
 * deterministic priority order and short-circuits on the first blocking violation.
 * Exact parity with Web `packages/llm-router/src/order-admission.ts`.
 */
internal object QuantPreTradeAdmission {

    fun evaluatePreTradeAdmission(input: PreTradeAdmissionInput): PreTradeAdmissionResult {
        val evaluated = mutableListOf<String>()
        fun reject(
            stage: String,
            reason: String?,
            stopPrice: Double = input.stopLossPrice,
            netRr: Double = 0.0,
        ): PreTradeAdmissionResult = PreTradeAdmissionResult(
            allowed = false,
            rejectedStage = stage,
            reason = reason,
            evaluatedStages = evaluated,
            effectiveRiskMultiplier = 0.0,
            effectiveRiskPerTradePct = 0.0,
            effectiveStopPrice = stopPrice,
            netRr = netRr,
            exemptedReduceOnly = false,
        )

        // 1. Session Blackout
        evaluated.add("SESSION_BLACKOUT")
        val blackout = QuantSessionBlackoutGuard.evaluateSessionBlackoutGuard(
            symbol = input.symbol,
            nowMs = input.nowMs,
            newsEventTimestampsMs = input.newsEventTimestampsMs,
            blackoutBufferMs = input.blackoutBufferMs,
            isReduceOnly = input.isReduceOnly,
        )
        if (!blackout.allowed) return reject("SESSION_BLACKOUT", blackout.reason)

        // 2. Daily Trade Cap & Profit-Target Lockout
        evaluated.add("DAILY_ACTIVITY_LOCK")
        val dailyLock = QuantSessionBlackoutGuard.evaluateDailyTradeCapAndProfitLock(
            equity = input.equity,
            dailyStartEquity = input.dailyStartEquity,
            dailyTradeTimestampsMs = input.dailyTradeTimestampsMs,
            nowMs = input.nowMs,
            maxDailyTrades = input.maxDailyTrades,
            profitTargetPct = input.profitTargetPct,
            isReduceOnly = input.isReduceOnly,
        )
        if (!dailyLock.allowed) return reject("DAILY_ACTIVITY_LOCK", dailyLock.reason)

        // Reduce-only exits bypass entry-only gates so open risk can always be closed cleanly.
        if (input.isReduceOnly) {
            return PreTradeAdmissionResult(
                allowed = true,
                rejectedStage = null,
                reason = null,
                evaluatedStages = evaluated,
                effectiveRiskMultiplier = 1.0,
                effectiveRiskPerTradePct = 0.0,
                effectiveStopPrice = input.stopLossPrice,
                netRr = 0.0,
                exemptedReduceOnly = blackout.exemptedReduceOnly || dailyLock.exemptedReduceOnly,
            )
        }

        // 3. Quote Freshness
        evaluated.add("QUOTE_FRESHNESS")
        val freshness = QuantRiskGuards.evaluateQuoteFreshnessGuard(
            timeframe = input.timeframe,
            quoteTimestampMs = input.quoteTimestampMs,
            nowMs = input.nowMs,
        )
        if (!freshness.allowed) return reject("QUOTE_FRESHNESS", freshness.reason)

        // 4. Spread & Open-Gap Guard
        evaluated.add("SPREAD_GAP")
        val spread = QuantRiskGuards.evaluateSpreadAndGapGuard(
            symbol = input.symbol,
            bid = input.bid,
            ask = input.ask,
            spreadBps = input.spreadBps,
            prevClose = input.prevClose,
            openPrice = input.openPrice,
            minutesSinceOpen = input.minutesSinceOpen,
        )
        if (!spread.allowed) return reject("SPREAD_GAP", spread.reason)

        // 5. Order Rate-Limit & Duplicate-Intent Idempotency
        evaluated.add("RATE_LIMIT_IDEMPOTENCY")
        val rate = QuantRiskGuards.evaluateOrderRateLimitAndIdempotency(
            symbol = input.symbol,
            side = input.side,
            price = input.entryPrice,
            nowMs = input.nowMs,
            recentIntents = input.recentIntents,
            clientIntentId = input.clientIntentId,
        )
        if (!rate.allowed) return reject("RATE_LIMIT_IDEMPOTENCY", rate.reason)

        // 6. Dynamic ATR Stop-Floor / Cap & Minimum Net R:R Gate
        evaluated.add("ATR_STOP_RR")
        val stopRr = QuantAtrStopRrGuard.evaluateAtrStopAndMinRrGuard(
            symbol = input.symbol,
            side = input.side,
            entryPrice = input.entryPrice,
            stopLossPrice = input.stopLossPrice,
            takeProfitPrice = input.takeProfitPrice,
            atrValue = input.atrValue,
            atrMultiplier = input.atrMultiplier,
            minRrRatio = input.minRrRatio,
            roundTripFeeBps = input.roundTripFeeBps,
            roundTripSlippageBps = input.roundTripSlippageBps,
            maxStopPct = input.maxStopPct,
            autoClampStop = input.autoClampStop,
        )
        if (!stopRr.allowed) return reject("ATR_STOP_RR", stopRr.reason, stopRr.effectiveStopPrice, stopRr.netRr)

        // 7. Margin-Call & Liquidation-Buffer Guard
        evaluated.add("MARGIN_LIQUIDATION")
        val margin = QuantMarginGuard.evaluateMarginLiquidationGuard(
            equity = input.equity,
            symbol = input.symbol,
            proposedNotionalUsd = input.proposedNotionalUsd,
            positions = input.positions.map { MarginPositionInput(it.symbol, it.notionalUsd) },
            requestedLeverage = input.requestedLeverage,
        )
        if (!margin.allowed) return reject("MARGIN_LIQUIDATION", margin.reason, stopRr.effectiveStopPrice, stopRr.netRr)

        // 8. Portfolio Correlation & Gross Exposure Cap
        evaluated.add("CORRELATION_EXPOSURE")
        val corr = QuantRiskGuards.evaluatePortfolioCorrelationGuard(
            equity = input.equity,
            symbol = input.symbol,
            side = input.side,
            proposedNotionalUsd = input.proposedNotionalUsd,
            positions = input.positions,
        )
        if (!corr.allowed) return reject("CORRELATION_EXPOSURE", corr.reason, stopRr.effectiveStopPrice, stopRr.netRr)

        // 9. Intraday HWM Drawdown Risk Throttle (advisory multiplier — never rejects)
        evaluated.add("HWM_THROTTLE")
        val hwm = QuantRiskGuards.evaluateIntradayHwmThrottle(
            equity = input.equity,
            intradayHighWaterMark = input.intradayHighWaterMark,
            dailyLossLimitUsd = input.dailyLossLimitUsd,
            baseRiskPerTradePct = input.baseRiskPerTradePct,
            sessionStartMs = input.sessionStartMs,
            nowMs = input.nowMs,
        )

        return PreTradeAdmissionResult(
            allowed = true,
            rejectedStage = null,
            reason = null,
            evaluatedStages = evaluated,
            effectiveRiskMultiplier = hwm.riskMultiplier,
            effectiveRiskPerTradePct = hwm.effectiveRiskPerTradePct,
            effectiveStopPrice = stopRr.effectiveStopPrice,
            netRr = stopRr.netRr,
            exemptedReduceOnly = false,
        )
    }
}
