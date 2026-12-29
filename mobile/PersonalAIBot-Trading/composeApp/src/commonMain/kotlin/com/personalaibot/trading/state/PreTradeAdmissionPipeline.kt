package com.personalaibot.trading.state

/**
 * Unified Pre-Trade Order-Admission Pipeline Aggregator.
 * Executes all 9 core risk, session, execution-quality, and portfolio guards (plus optional
 * `MACRO_EVENT_BLACKOUT`, `ROLLOVER_AUCTION`, `SPREAD_VELOCITY`, `REGIME_FLIP`, `VOL_TARGET`,
 * `PORTFOLIO_VOL_BUDGET`, `ADAPTIVE_KELLY`, `LOSS_STREAK`, `WEEKEND_GAP`, `SLIPPAGE_BUDGET`, `MARGIN_BUFFER`, `SIGNAL_FRESHNESS`, `CARRY_COST`, and `DEPTH_IMPACT` stages — 23 stages full — when supplied)
 * in strict deterministic priority order and short-circuits on the first blocking violation. Exact parity with Web
 * `packages/llm-router/src/order-admission.ts`.
 */
internal object QuantPreTradeAdmission {

    fun evaluatePreTradeAdmission(input: PreTradeAdmissionInput): PreTradeAdmissionResult {
        val evaluated = mutableListOf<String>()
        var pre = OptionalPreStagesOutcome(
            rejectedStage = null,
            reason = null,
            combinedMultiplier = 1.0,
            anySupplied = false,
            anyExempted = false,
            pvbFinalNotionalUsd = null,
        )
        fun reject(
            stage: String,
            reason: String?,
            stopPrice: Double = input.stopLossPrice,
            netRr: Double = 0.0,
            carryBand: String? = null,
            depthImpactBand: String? = null,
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
            eventBlackoutBand = pre.eventBlackoutBand,
            rolloverAuctionBand = pre.rolloverAuctionBand,
            spreadVelocityBand = pre.spreadVelocityBand,
            regimeFlipBand = pre.regimeFlipBand,
            volTargetBand = pre.volTargetBand,
            portfolioVolBudgetBand = pre.portfolioVolBudgetBand,
            adaptiveKellyBand = pre.adaptiveKellyBand,
            lossStreakBand = pre.lossStreakBand,
            weekendGapBand = pre.weekendGapBand,
            slippageBudgetBand = pre.slippageBudgetBand,
            marginBufferBand = pre.marginBufferBand,
            signalFreshnessBand = pre.signalFreshnessBand,
            profitLockBand = pre.profitLockBand,
            orderChurnBand = pre.orderChurnBand,
            positionHoldBand = pre.positionHoldBand,
            atrShockBand = pre.atrShockBand,
            directionalBetaBand = pre.directionalBetaBand,
            volumeParticipationBand = pre.volumeParticipationBand,
            sectorClusterBand = pre.sectorClusterBand,
            tailCvarBand = pre.tailCvarBand,
            drawdownVelocityBand = pre.drawdownVelocityBand,
            sessionLiquidityBand = pre.sessionLiquidityBand,
            basisDeviationBand = pre.basisDeviationBand,
            fundingCarryBand = pre.fundingCarryBand,
            orderBookImbalanceBand = pre.orderBookImbalanceBand,
            gapShockBand = pre.gapShockBand,
            quoteStalenessBand = pre.quoteStalenessBand,
            fillLatencyBand = pre.fillLatencyBand,
            carryBand = carryBand,
            depthImpactBand = depthImpactBand,
            finalOrderNotionalUsd = 0.0,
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

        // 1b..1m. Optional Pre-Stage Guards (preserves 9-stage callers when omitted)
        pre = QuantPreTradeAdmissionPreStages.evaluateOptionalPreStages(input, evaluated)
        val preRejected = pre.rejectedStage
        if (preRejected != null) return reject(preRejected, pre.reason)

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
                exemptedReduceOnly = blackout.exemptedReduceOnly || dailyLock.exemptedReduceOnly || pre.anyExempted,
                eventBlackoutBand = pre.eventBlackoutBand,
                rolloverAuctionBand = pre.rolloverAuctionBand,
                spreadVelocityBand = pre.spreadVelocityBand,
                regimeFlipBand = pre.regimeFlipBand,
                volTargetBand = pre.volTargetBand,
                portfolioVolBudgetBand = pre.portfolioVolBudgetBand,
                adaptiveKellyBand = pre.adaptiveKellyBand,
                lossStreakBand = pre.lossStreakBand,
                weekendGapBand = pre.weekendGapBand,
                slippageBudgetBand = pre.slippageBudgetBand,
                marginBufferBand = pre.marginBufferBand,
                signalFreshnessBand = pre.signalFreshnessBand,
                profitLockBand = pre.profitLockBand,
                orderChurnBand = pre.orderChurnBand,
                positionHoldBand = pre.positionHoldBand,
                atrShockBand = pre.atrShockBand,
                directionalBetaBand = pre.directionalBetaBand,
                volumeParticipationBand = pre.volumeParticipationBand,
                sectorClusterBand = pre.sectorClusterBand,
                tailCvarBand = pre.tailCvarBand,
            drawdownVelocityBand = pre.drawdownVelocityBand,
            sessionLiquidityBand = pre.sessionLiquidityBand,
            basisDeviationBand = pre.basisDeviationBand,
            fundingCarryBand = pre.fundingCarryBand,
            orderBookImbalanceBand = pre.orderBookImbalanceBand,
            gapShockBand = pre.gapShockBand,
            quoteStalenessBand = pre.quoteStalenessBand,
            fillLatencyBand = pre.fillLatencyBand,
                carryBand = null,
                depthImpactBand = null,
                finalOrderNotionalUsd = input.proposedNotionalUsd,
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

        // 10. Funding-Rate & Overnight Swap Carry Guard (only evaluated when carryCost is supplied)
        var carryBand: String? = null
        var effectiveRiskMultiplier = hwm.riskMultiplier * pre.combinedMultiplier
        var effectiveRiskPerTradePct = if (pre.anySupplied) {
            input.baseRiskPerTradePct * effectiveRiskMultiplier
        } else {
            hwm.effectiveRiskPerTradePct
        }

        val carryInput = input.carryCost
        if (carryInput != null) {
            evaluated.add("CARRY_COST")
            val carry = QuantCarryCostGuard.evaluateCarryCostGuard(
                carryInput.copy(
                    baseRiskMultiplier = effectiveRiskMultiplier,
                    isReduceOnly = false,
                ),
            )
            carryBand = carry.band
            if (!carry.allowed) return reject("CARRY_COST", carry.reason, stopRr.effectiveStopPrice, stopRr.netRr, carryBand)
            effectiveRiskMultiplier = carry.riskMultiplier
            effectiveRiskPerTradePct = input.baseRiskPerTradePct * effectiveRiskMultiplier
        }

        // 11. Liquidity-Tier Orderbook Depth Impact Guard (only evaluated when depthImpact is supplied)
        var depthImpactBand: String? = null
        var finalOrderNotionalUsd = input.proposedNotionalUsd
        val depthInput = input.depthImpact
        if (depthInput != null) {
            evaluated.add("DEPTH_IMPACT")
            val depth = QuantDepthImpactGuard.evaluateDepthImpactGuard(
                depthInput.copy(
                    baseRiskMultiplier = effectiveRiskMultiplier,
                    isReduceOnly = false,
                ),
            )
            depthImpactBand = depth.band
            if (!depth.allowed) {
                return reject("DEPTH_IMPACT", depth.reason, stopRr.effectiveStopPrice, stopRr.netRr, carryBand, depthImpactBand)
            }
            finalOrderNotionalUsd = depth.finalNotionalUsd
            effectiveRiskMultiplier = depth.riskMultiplier
            effectiveRiskPerTradePct = input.baseRiskPerTradePct * effectiveRiskMultiplier
        }
        val pvbCap = pre.pvbFinalNotionalUsd
        if (pvbCap != null) {
            finalOrderNotionalUsd = minOf(finalOrderNotionalUsd, pvbCap)
        }

        return PreTradeAdmissionResult(
            allowed = true,
            rejectedStage = null,
            reason = null,
            evaluatedStages = evaluated,
            effectiveRiskMultiplier = effectiveRiskMultiplier,
            effectiveRiskPerTradePct = effectiveRiskPerTradePct,
            effectiveStopPrice = stopRr.effectiveStopPrice,
            netRr = stopRr.netRr,
            exemptedReduceOnly = false,
            eventBlackoutBand = pre.eventBlackoutBand,
            rolloverAuctionBand = pre.rolloverAuctionBand,
            spreadVelocityBand = pre.spreadVelocityBand,
            regimeFlipBand = pre.regimeFlipBand,
            volTargetBand = pre.volTargetBand,
            portfolioVolBudgetBand = pre.portfolioVolBudgetBand,
            adaptiveKellyBand = pre.adaptiveKellyBand,
            lossStreakBand = pre.lossStreakBand,
            weekendGapBand = pre.weekendGapBand,
            slippageBudgetBand = pre.slippageBudgetBand,
            marginBufferBand = pre.marginBufferBand,
            signalFreshnessBand = pre.signalFreshnessBand,
            profitLockBand = pre.profitLockBand,
            orderChurnBand = pre.orderChurnBand,
            positionHoldBand = pre.positionHoldBand,
            atrShockBand = pre.atrShockBand,
            directionalBetaBand = pre.directionalBetaBand,
            volumeParticipationBand = pre.volumeParticipationBand,
            sectorClusterBand = pre.sectorClusterBand,
            tailCvarBand = pre.tailCvarBand,
            drawdownVelocityBand = pre.drawdownVelocityBand,
            sessionLiquidityBand = pre.sessionLiquidityBand,
            basisDeviationBand = pre.basisDeviationBand,
            fundingCarryBand = pre.fundingCarryBand,
            orderBookImbalanceBand = pre.orderBookImbalanceBand,
            gapShockBand = pre.gapShockBand,
            quoteStalenessBand = pre.quoteStalenessBand,
            fillLatencyBand = pre.fillLatencyBand,
            carryBand = carryBand,
            depthImpactBand = depthImpactBand,
            finalOrderNotionalUsd = finalOrderNotionalUsd,
        )
    }

    /**
     * Delegates to [QuantCalibratedRisk.computeCalibratedRiskMultiplier] (extracted Cycle 551).
     */
    fun computeCalibratedRiskMultiplier(input: CalibratedRiskInput): CalibratedRiskResult =
        QuantCalibratedRisk.computeCalibratedRiskMultiplier(input)
}
