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
    val isStopExit: Boolean = false,
    val macroEvents: List<MacroEventWindowInput> = emptyList(),
    val eventBlackoutTaperMultiplier: Double = QuantEventBlackoutGuard.DEFAULT_TAPER_MULTIPLIER,
    val rolloverAuction: RolloverAuctionGuardInput? = null,
    val spreadVelocity: SpreadVelocityGuardInput? = null,
    val regimeFlip: RegimeFlipGuardInput? = null,
    val volTarget: VolTargetScalerInput? = null,
    val portfolioVolBudget: PortfolioVolBudgetInput? = null,
    val adaptiveKelly: AdaptiveKellyInput? = null,
    val lossStreak: LossStreakInput? = null,
    val weekendGap: WeekendGapInput? = null,
    val slippageBudget: SlippageBudgetInput? = null,
    val marginBuffer: MarginBufferInput? = null,
    val signalFreshness: SignalFreshnessInput? = null,
    val profitLock: ProfitLockInput? = null,
    val orderChurn: OrderChurnInput? = null,
    val positionHold: PositionHoldInput? = null,
    val atrShock: AtrShockInput? = null,
    val directionalBeta: DirectionalBetaInput? = null,
    val volumeParticipation: VolumeParticipationInput? = null,
    val sectorCluster: SectorClusterInput? = null,
    val tailCvar: TailCvarInput? = null,
    val drawdownVelocity: DrawdownVelocityGuard.Input? = null,
    val sessionLiquidity: SessionLiquidityGuard.Input? = null,
    val basisDeviation: BasisDeviationGuard.Input? = null,
    val fundingCarry: FundingCarryGuard.Input? = null,
    val orderBookImbalance: OrderBookImbalanceGuard.Input? = null,
    val gapShock: GapShockGuard.Input? = null,
    val carryCost: CarryCostGuardInput? = null,
    val depthImpact: DepthImpactGuardInput? = null,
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
    val eventBlackoutBand: String? = null,
    val rolloverAuctionBand: String? = null,
    val spreadVelocityBand: String? = null,
    val regimeFlipBand: String? = null,
    val volTargetBand: String? = null,
    val portfolioVolBudgetBand: String? = null,
    val adaptiveKellyBand: String? = null,
    val lossStreakBand: String? = null,
    val weekendGapBand: String? = null,
    val slippageBudgetBand: String? = null,
    val marginBufferBand: String? = null,
    val signalFreshnessBand: String? = null,
    val profitLockBand: String? = null,
    val orderChurnBand: String? = null,
    val positionHoldBand: String? = null,
    val atrShockBand: String? = null,
    val directionalBetaBand: String? = null,
    val volumeParticipationBand: String? = null,
    val sectorClusterBand: String? = null,
    val tailCvarBand: String? = null,
    val drawdownVelocityBand: String? = null,
    val sessionLiquidityBand: String? = null,
    val basisDeviationBand: String? = null,
    val fundingCarryBand: String? = null,
    val orderBookImbalanceBand: String? = null,
    val gapShockBand: String? = null,
    val carryBand: String? = null,
    val depthImpactBand: String? = null,
    val finalOrderNotionalUsd: Double = 0.0,
)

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
            carryBand = carryBand,
            depthImpactBand = depthImpactBand,
            finalOrderNotionalUsd = finalOrderNotionalUsd,
        )
    }

    /**
     * Composite Admission Calibration Helper combining Walk-Forward IS/OOS overfit-decay,
     * rolling-N-trade ECMA regime filter, and 4-agent signal confidence calibration into
     * one deterministic multiplier with strict fail-closed `0x` precedence and `reduceOnly`
     * exit exemption. Exact `<= 1e-6` parity with Web `packages/llm-router/src/calibrated-risk.ts`.
     */
    fun computeCalibratedRiskMultiplier(input: CalibratedRiskInput): CalibratedRiskResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }

        val walkForward = QuantWalkForwardGuard.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = input.inSampleRMultiples,
            outOfSampleRMultiples = input.outOfSampleRMultiples,
            baseRiskMultiplier = safeBase,
            minIsSamples = input.minIsSamples,
            minOosSamples = input.minOosSamples,
            minDecayRatio = input.minDecayRatio,
            taperMultiplier = input.wfTaperMultiplier,
            blockOnNegativeOos = input.blockOnNegativeOos,
        )

        val ecma = QuantWalkForwardGuard.evaluateEquityCurveMaFilter(
            equityCurve = input.equityCurve,
            windowTrades = input.ecmaWindowTrades,
            baseRiskMultiplier = walkForward.riskMultiplier,
            taperMultiplier = input.ecmaTaperMultiplier,
            priorBelowMa = input.priorBelowMa,
            isReduceOnly = input.isReduceOnly,
        )

        val confidence = QuantConfidenceCalibration.evaluateSignalConfidenceCalibration(
            proposedSide = input.proposedSide,
            rawConfidence = input.rawConfidence,
            votes = input.votes,
            regimeAlignment = input.regimeAlignment,
            mtfAlignment = input.mtfAlignment,
            minEntryConfidence = input.minEntryConfidence,
            taperUpperConfidence = input.taperUpperConfidence,
            taperMultiplier = input.confidenceTaperMultiplier,
            isReduceOnly = input.isReduceOnly,
        )

        // Reduce-only exits must never be blocked or zeroed out by entry-only calibration/decay guards.
        if (input.isReduceOnly) {
            return CalibratedRiskResult(
                allowed = true,
                effectiveRiskMultiplier = 1.0,
                baseRiskMultiplier = safeBase,
                taperApplied = false,
                exemptedReduceOnly = true,
                blockingStage = null,
                blockingReason = null,
                activeReasons = emptyList(),
                walkForward = walkForward,
                ecma = ecma,
                confidence = confidence,
            )
        }

        val blockingStage: String?
        val blockingReason: String?
        when {
            !walkForward.allowNewEntries -> {
                blockingStage = "WALK_FORWARD"
                blockingReason = walkForward.reason
            }
            !confidence.allowAutoEntry -> {
                blockingStage = "CONFIDENCE_CALIBRATION"
                blockingReason = confidence.reason
            }
            safeBase <= 0.0 -> {
                blockingStage = "BASE_RISK"
                blockingReason = "ZERO_BASE_RISK_MULTIPLIER"
            }
            else -> {
                blockingStage = null
                blockingReason = null
            }
        }

        val effectiveRiskMultiplier = if (blockingStage != null) 0.0 else ecma.riskMultiplier * confidence.riskMultiplier
        val activeReasons = buildList {
            walkForward.reason?.let(::add)
            ecma.reason?.let(::add)
            confidence.reason?.let(::add)
            if (blockingStage == "BASE_RISK" && blockingReason != null) add(blockingReason)
        }

        return CalibratedRiskResult(
            allowed = blockingStage == null && effectiveRiskMultiplier > 0.0,
            effectiveRiskMultiplier = effectiveRiskMultiplier,
            baseRiskMultiplier = safeBase,
            taperApplied = blockingStage == null && (walkForward.taperApplied || ecma.taperApplied || confidence.taperApplied),
            exemptedReduceOnly = false,
            blockingStage = blockingStage,
            blockingReason = blockingReason,
            activeReasons = activeReasons,
            walkForward = walkForward,
            ecma = ecma,
            confidence = confidence,
        )
    }
}

data class CalibratedRiskInput(
    val proposedSide: String,
    val rawConfidence: Double,
    val votes: List<AgentVoteInput>,
    val inSampleRMultiples: List<Double>,
    val outOfSampleRMultiples: List<Double>,
    val equityCurve: List<Double>,
    val baseRiskMultiplier: Double = 1.0,
    val regimeAlignment: String? = null,
    val mtfAlignment: String? = null,
    val priorBelowMa: Boolean = false,
    val ecmaWindowTrades: Int = QuantWalkForwardGuard.DEFAULT_ECMA_WINDOW_TRADES,
    val ecmaTaperMultiplier: Double = QuantWalkForwardGuard.DEFAULT_ECMA_TAPER_MULTIPLIER,
    val minIsSamples: Int = QuantWalkForwardGuard.DEFAULT_MIN_IS_SAMPLES,
    val minOosSamples: Int = QuantWalkForwardGuard.DEFAULT_MIN_OOS_SAMPLES,
    val minDecayRatio: Double = QuantWalkForwardGuard.DEFAULT_MIN_DECAY_RATIO,
    val wfTaperMultiplier: Double = QuantWalkForwardGuard.DEFAULT_TAPER_MULTIPLIER,
    val blockOnNegativeOos: Boolean = true,
    val minEntryConfidence: Double = QuantConfidenceCalibration.DEFAULT_MIN_ENTRY_CONFIDENCE,
    val taperUpperConfidence: Double = QuantConfidenceCalibration.DEFAULT_TAPER_UPPER_CONFIDENCE,
    val confidenceTaperMultiplier: Double = QuantConfidenceCalibration.DEFAULT_TAPER_MULTIPLIER,
    val isReduceOnly: Boolean = false,
)

data class CalibratedRiskResult(
    val allowed: Boolean,
    val effectiveRiskMultiplier: Double,
    val baseRiskMultiplier: Double,
    val taperApplied: Boolean,
    val exemptedReduceOnly: Boolean,
    val blockingStage: String?,
    val blockingReason: String?,
    val activeReasons: List<String>,
    val walkForward: WalkForwardDecayResult,
    val ecma: EquityCurveMaResult,
    val confidence: ConfidenceCalibrationResult,
)
