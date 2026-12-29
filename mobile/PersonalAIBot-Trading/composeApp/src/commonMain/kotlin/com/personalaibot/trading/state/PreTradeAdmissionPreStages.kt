package com.personalaibot.trading.state

internal data class OptionalPreStagesOutcome(
    val rejectedStage: String?,
    val reason: String?,
    val combinedMultiplier: Double,
    val anySupplied: Boolean,
    val anyExempted: Boolean,
    val pvbFinalNotionalUsd: Double?,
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
)

/**
 * Optional Pre-Stage Guard Runner (`1b..1m`: Macro-Event Blackout through Signal-Freshness).
 * Extracted from [QuantPreTradeAdmission] — zero caller changes, zero new Strings fields.
 */
internal object QuantPreTradeAdmissionPreStages {

    fun evaluateOptionalPreStages(
        input: PreTradeAdmissionInput,
        evaluated: MutableList<String>,
    ): OptionalPreStagesOutcome {
        var eventBlackoutBand: String? = null
        var eventBlackoutMult = 1.0
        var eventBlackoutExempted = false
        var rolloverAuctionBand: String? = null
        var rolloverMult = 1.0
        var rolloverExempted = false
        var spreadVelocityBand: String? = null
        var spreadVelocityMult = 1.0
        var spreadVelocityExempted = false
        var regimeFlipBand: String? = null
        var regimeFlipMult = 1.0
        var regimeFlipExempted = false
        var volTargetBand: String? = null
        var volTargetMult = 1.0
        var volTargetExempted = false
        var portfolioVolBudgetBand: String? = null
        var portfolioVolBudgetMult = 1.0
        var portfolioVolBudgetExempted = false
        var pvbFinalNotionalUsd: Double? = null
        var adaptiveKellyBand: String? = null
        var adaptiveKellyMult = 1.0
        var adaptiveKellyExempted = false
        var lossStreakBand: String? = null
        var lossStreakMult = 1.0
        var lossStreakExempted = false
        var weekendGapBand: String? = null
        var weekendGapMult = 1.0
        var weekendGapExempted = false
        var slippageBudgetBand: String? = null
        var slippageBudgetMult = 1.0
        var slippageBudgetExempted = false
        var marginBufferBand: String? = null
        var marginBufferMult = 1.0
        var marginBufferExempted = false
        var signalFreshnessBand: String? = null
        var signalFreshnessMult = 1.0
        var signalFreshnessExempted = false
        var profitLockBand: String? = null
        var profitLockMult = 1.0
        var profitLockExempted = false
        var orderChurnBand: String? = null
        var orderChurnMult = 1.0
        var orderChurnExempted = false
        var positionHoldBand: String? = null
        var positionHoldMult = 1.0
        var positionHoldExempted = false
        var atrShockBand: String? = null
        var atrShockMult = 1.0
        var atrShockExempted = false
        var directionalBetaBand: String? = null
        var directionalBetaMult = 1.0
        var directionalBetaExempted = false
        var volumeParticipationBand: String? = null
        var volumeParticipationMult = 1.0
        var volumeParticipationExempted = false
        var sectorClusterBand: String? = null
        var sectorClusterMult = 1.0
        var sectorClusterExempted = false
        var tailCvarBand: String? = null
        var tailCvarMult = 1.0
        var tailCvarExempted = false
        var drawdownVelocityBand: String? = null
        var drawdownVelocityMult = 1.0
        var drawdownVelocityExempted = false
        var sessionLiquidityBand: String? = null
        var sessionLiquidityMult = 1.0
        var sessionLiquidityExempted = false

        val anySupplied =
            input.macroEvents.isNotEmpty() ||
                input.rolloverAuction != null ||
                input.spreadVelocity != null ||
                input.regimeFlip != null ||
                input.volTarget != null ||
                input.portfolioVolBudget != null ||
                input.adaptiveKelly != null ||
                input.lossStreak != null ||
                input.weekendGap != null ||
                input.slippageBudget != null ||
                input.marginBuffer != null ||
                input.signalFreshness != null ||
                input.profitLock != null ||
                input.orderChurn != null ||
                input.positionHold != null ||
                input.atrShock != null ||
                input.directionalBeta != null ||
                input.volumeParticipation != null ||
                input.sectorCluster != null ||
                input.tailCvar != null ||
                input.drawdownVelocity != null ||
                input.sessionLiquidity != null

        fun makeOutcome(rejectedStage: String?, reason: String?): OptionalPreStagesOutcome =
            OptionalPreStagesOutcome(
                rejectedStage = rejectedStage,
                reason = reason,
                combinedMultiplier =
                    eventBlackoutMult *
                        rolloverMult *
                        spreadVelocityMult *
                        regimeFlipMult *
                        volTargetMult *
                        portfolioVolBudgetMult *
                        adaptiveKellyMult *
                        lossStreakMult *
                        weekendGapMult *
                        slippageBudgetMult *
                        marginBufferMult *
                        signalFreshnessMult *
                        profitLockMult *
                        orderChurnMult *
                        positionHoldMult *
                        atrShockMult *
                        directionalBetaMult *
                        volumeParticipationMult *
                        sectorClusterMult *
                        tailCvarMult *
                        drawdownVelocityMult *
                        sessionLiquidityMult,
                anySupplied = anySupplied,
                anyExempted =
                    eventBlackoutExempted ||
                        rolloverExempted ||
                        spreadVelocityExempted ||
                        regimeFlipExempted ||
                        volTargetExempted ||
                        portfolioVolBudgetExempted ||
                        adaptiveKellyExempted ||
                        lossStreakExempted ||
                        weekendGapExempted ||
                        slippageBudgetExempted ||
                        marginBufferExempted ||
                        signalFreshnessExempted ||
                        profitLockExempted ||
                        orderChurnExempted ||
                        positionHoldExempted ||
                        atrShockExempted ||
                        directionalBetaExempted ||
                        volumeParticipationExempted ||
                        sectorClusterExempted ||
                        tailCvarExempted ||
                        drawdownVelocityExempted ||
                        sessionLiquidityExempted,
                pvbFinalNotionalUsd = pvbFinalNotionalUsd,
                eventBlackoutBand = eventBlackoutBand,
                rolloverAuctionBand = rolloverAuctionBand,
                spreadVelocityBand = spreadVelocityBand,
                regimeFlipBand = regimeFlipBand,
                volTargetBand = volTargetBand,
                portfolioVolBudgetBand = portfolioVolBudgetBand,
                adaptiveKellyBand = adaptiveKellyBand,
                lossStreakBand = lossStreakBand,
                weekendGapBand = weekendGapBand,
                slippageBudgetBand = slippageBudgetBand,
                marginBufferBand = marginBufferBand,
                signalFreshnessBand = signalFreshnessBand,
                profitLockBand = profitLockBand,
                orderChurnBand = orderChurnBand,
                positionHoldBand = positionHoldBand,
                atrShockBand = atrShockBand,
                directionalBetaBand = directionalBetaBand,
                volumeParticipationBand = volumeParticipationBand,
                sectorClusterBand = sectorClusterBand,
                tailCvarBand = tailCvarBand,
                drawdownVelocityBand = drawdownVelocityBand,
                sessionLiquidityBand = sessionLiquidityBand,
            )

        fun reject(stage: String, reason: String?): OptionalPreStagesOutcome = makeOutcome(stage, reason)

        // 1b. Macro-Event Blackout Window (only evaluated when macroEvents are supplied — preserves 9-stage callers)
        if (input.macroEvents.isNotEmpty()) {
            evaluated.add("MACRO_EVENT_BLACKOUT")
            val evtGuard = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
                EventBlackoutGuardInput(
                    nowMs = input.nowMs,
                    events = input.macroEvents,
                    baseRiskMultiplier = 1.0,
                    taperMultiplier = input.eventBlackoutTaperMultiplier,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            eventBlackoutBand = evtGuard.band
            eventBlackoutMult = evtGuard.riskMultiplier
            eventBlackoutExempted = evtGuard.exemptedExit
            if (!evtGuard.allowed) return reject("MACRO_EVENT_BLACKOUT", evtGuard.reason)
        }

        // 1c. Session-Open Auction & Daily FX Rollover Illiquidity Guard (only when rolloverAuction is supplied)
        val rollInput = input.rolloverAuction
        if (rollInput != null) {
            evaluated.add("ROLLOVER_AUCTION")
            val rollGuard = QuantRolloverAuctionGuard.evaluateRolloverAuctionGuard(
                rollInput.copy(
                    nowMs = input.nowMs,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            rolloverAuctionBand = rollGuard.band
            rolloverMult = rollGuard.riskMultiplier
            rolloverExempted = rollGuard.exemptedExit
            if (!rollGuard.allowed) return reject("ROLLOVER_AUCTION", rollGuard.reason)
        }

        // 1d. Spread-Expansion Velocity Spike Guard (only when spreadVelocity is supplied)
        val svInput = input.spreadVelocity
        if (svInput != null) {
            evaluated.add("SPREAD_VELOCITY")
            val svGuard = QuantSpreadVelocityGuard.evaluateSpreadVelocityGuard(
                svInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            spreadVelocityBand = svGuard.band
            spreadVelocityMult = svGuard.riskMultiplier
            spreadVelocityExempted = svGuard.exemptedExit
            if (!svGuard.allowed) return reject("SPREAD_VELOCITY", svGuard.reason)
        }

        // 1e. Intraday Regime-Flip Whipsaw Cooldown Guard (only when regimeFlip is supplied)
        val rfInput = input.regimeFlip
        if (rfInput != null) {
            evaluated.add("REGIME_FLIP")
            val rfGuard = QuantRegimeFlipGuard.evaluateRegimeFlipGuard(
                rfInput.copy(
                    nowMs = input.nowMs,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            regimeFlipBand = rfGuard.band
            regimeFlipMult = rfGuard.riskMultiplier
            regimeFlipExempted = rfGuard.exemptedExit
            if (!rfGuard.allowed) return reject("REGIME_FLIP", rfGuard.reason)
        }

        // 1f. Dynamic Volatility-Target Leverage Scaler (only when volTarget is supplied)
        val vtInput = input.volTarget
        if (vtInput != null) {
            evaluated.add("VOL_TARGET")
            val vtGuard = QuantVolTargetScaler.evaluateVolTargetScaler(
                vtInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            volTargetBand = vtGuard.band
            volTargetMult = vtGuard.riskMultiplier
            volTargetExempted = vtGuard.exemptedExit
            if (!vtGuard.allowed) return reject("VOL_TARGET", vtGuard.reason)
        }

        // 1g. Correlation-Adjusted Portfolio Volatility Budget Guard (only when portfolioVolBudget is supplied)
        val pvbInput = input.portfolioVolBudget
        if (pvbInput != null) {
            evaluated.add("PORTFOLIO_VOL_BUDGET")
            val pvbGuard = QuantPortfolioVolBudget.evaluatePortfolioVolBudget(
                pvbInput.copy(
                    equity = input.equity,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            portfolioVolBudgetBand = pvbGuard.band
            portfolioVolBudgetMult = pvbGuard.riskMultiplier
            portfolioVolBudgetExempted = pvbGuard.exemptedExit
            if (!pvbGuard.allowed) return reject("PORTFOLIO_VOL_BUDGET", pvbGuard.reason)
            if (!pvbGuard.exemptedExit) pvbFinalNotionalUsd = pvbGuard.finalNotionalUsd
        }

        // 1h. Drawdown-Adaptive Kelly Fractional Decay Guard (only when adaptiveKelly is supplied)
        val akInput = input.adaptiveKelly
        if (akInput != null) {
            evaluated.add("ADAPTIVE_KELLY")
            val akGuard = QuantAdaptiveKellyGuard.evaluateAdaptiveKellyDecay(
                akInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            adaptiveKellyBand = akGuard.band
            adaptiveKellyMult = akGuard.riskMultiplier
            adaptiveKellyExempted = akGuard.exemptedExit
            if (!akGuard.allowed) return reject("ADAPTIVE_KELLY", akGuard.reason)
        }

        // 1i. Consecutive-Loss Cool-Off & Recovery Ramp Guard (only when lossStreak is supplied)
        val lsInput = input.lossStreak
        if (lsInput != null) {
            evaluated.add("LOSS_STREAK")
            val lsGuard = QuantLossStreakRecoveryGuard.evaluateLossStreakRecovery(
                lsInput.copy(
                    nowMs = input.nowMs,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            lossStreakBand = lsGuard.band
            lossStreakMult = lsGuard.riskMultiplier
            lossStreakExempted = lsGuard.exemptedExit
            if (!lsGuard.allowed) return reject("LOSS_STREAK", lsGuard.reason)
        }

        // 1j. Weekend-Gap & Pre-Close Illiquidity Guard (only when weekendGap is supplied)
        val wgInput = input.weekendGap
        if (wgInput != null) {
            evaluated.add("WEEKEND_GAP")
            val wgGuard = QuantWeekendGapGuard.evaluateWeekendGapGuard(
                wgInput.copy(
                    symbol = input.symbol,
                    nowMs = input.nowMs,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            weekendGapBand = wgGuard.band
            weekendGapMult = wgGuard.riskMultiplier
            weekendGapExempted = wgGuard.exemptedExit
            if (!wgGuard.allowed) return reject("WEEKEND_GAP", wgGuard.reason)
        }

        // 1k. Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard (only when slippageBudget is supplied)
        val sbInput = input.slippageBudget
        if (sbInput != null) {
            evaluated.add("SLIPPAGE_BUDGET")
            val sbGuard = QuantSlippageBudgetGuard.evaluateSlippageBudgetGuard(
                sbInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            slippageBudgetBand = sbGuard.band
            slippageBudgetMult = sbGuard.riskMultiplier
            slippageBudgetExempted = sbGuard.exemptedExit
            if (!sbGuard.allowed) return reject("SLIPPAGE_BUDGET", sbGuard.reason)
        }

        // 1l. Margin-Utilization & Liquidation-Buffer Guard (only when marginBuffer is supplied)
        val mbInput = input.marginBuffer
        if (mbInput != null) {
            evaluated.add("MARGIN_BUFFER")
            val mbGuard = QuantMarginBufferGuard.evaluateMarginBufferGuard(
                mbInput.copy(
                    equityUsd = input.equity,
                    entryPrice = input.entryPrice,
                    stopLossPrice = input.stopLossPrice,
                    side = input.side,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            marginBufferBand = mbGuard.band
            marginBufferMult = mbGuard.riskMultiplier
            marginBufferExempted = mbGuard.exemptedExit
            if (!mbGuard.allowed) return reject("MARGIN_BUFFER", mbGuard.reason)
        }

        // 1m. Signal-Freshness & Stale-TTL Decay Guard (only when signalFreshness is supplied)
        val sfInput = input.signalFreshness
        if (sfInput != null) {
            evaluated.add("SIGNAL_FRESHNESS")
            val sfGuard = QuantSignalFreshnessGuard.evaluateSignalFreshnessGuard(
                sfInput.copy(
                    nowMs = input.nowMs.toDouble(),
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            signalFreshnessBand = sfGuard.band
            signalFreshnessMult = sfGuard.riskMultiplier
            signalFreshnessExempted = sfGuard.exemptedExit
            if (!sfGuard.allowed) return reject("SIGNAL_FRESHNESS", sfGuard.reason)
        }


        // 1n. Intraday Profit-Lock & Daily-Target Ratchet Guard (only when profitLock is supplied)
        val plInput = input.profitLock
        if (plInput != null) {
            evaluated.add("PROFIT_LOCK")
            val plGuard = QuantProfitLockGuard.evaluateProfitLockGuard(
                plInput.copy(
                    dailyStartEquity = input.dailyStartEquity,
                    currentEquity = input.equity,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            profitLockBand = plGuard.band
            profitLockMult = plGuard.riskMultiplier
            profitLockExempted = plGuard.exemptedExit
            if (!plGuard.allowed) return reject("PROFIT_LOCK", plGuard.reason)
        }

        // 1o. Symbol-Churn & Overtrading-Frequency Guard (only when orderChurn is supplied)
        val ocInput = input.orderChurn
        if (ocInput != null) {
            evaluated.add("ORDER_CHURN")
            val ocGuard = QuantOrderChurnGuard.evaluateOrderChurnGuard(
                ocInput.copy(
                    symbol = input.symbol,
                    nowMs = input.nowMs.toDouble(),
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            orderChurnBand = ocGuard.band
            orderChurnMult = ocGuard.riskMultiplier
            orderChurnExempted = ocGuard.exemptedExit
            if (!ocGuard.allowed) return reject("ORDER_CHURN", ocGuard.reason)
        }

        // 1p. Max-Hold-Duration & Stale-Position Auto-Decay Guard (only when positionHold is supplied)
        val phInput = input.positionHold
        if (phInput != null) {
            evaluated.add("POSITION_HOLD")
            val phGuard = QuantPositionHoldGuard.evaluatePositionHoldGuard(
                phInput.copy(
                    symbol = input.symbol,
                    side = input.side,
                    nowMs = input.nowMs.toDouble(),
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            positionHoldBand = phGuard.band
            positionHoldMult = phGuard.riskMultiplier
            positionHoldExempted = phGuard.exemptedExit
            if (!phGuard.allowed) return reject("POSITION_HOLD", phGuard.reason)
        }

        // 1q. Intraday-Volatility Spike & ATR-Expansion Shock Guard (only when atrShock is supplied)
        val atrInput = input.atrShock
        if (atrInput != null) {
            evaluated.add("ATR_SHOCK")
            val atrGuard = QuantAtrShockGuard.evaluateAtrShockGuard(
                atrInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            atrShockBand = atrGuard.band
            atrShockMult = atrGuard.riskMultiplier
            atrShockExempted = atrGuard.exemptedExit
            if (!atrGuard.allowed) return reject("ATR_SHOCK", atrGuard.reason)
        }

        // 1r. Exposure-Skew & Net-Directional Beta Cap Guard (only when directionalBeta is supplied)
        val dbInput = input.directionalBeta
        if (dbInput != null) {
            evaluated.add("DIRECTIONAL_BETA")
            val dbGuard = QuantDirectionalBetaGuard.evaluateDirectionalBetaGuard(
                dbInput.copy(
                    equity = input.equity,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            directionalBetaBand = dbGuard.band
            directionalBetaMult = dbGuard.riskMultiplier
            directionalBetaExempted = dbGuard.exemptedExit
            if (!dbGuard.allowed) return reject("DIRECTIONAL_BETA", dbGuard.reason)
        }

        // 1s. Liquidity-Depth & Volume-Participation Cap Guard (only when volumeParticipation is supplied)
        val vpInput = input.volumeParticipation
        if (vpInput != null) {
            evaluated.add("VOLUME_PARTICIPATION")
            val vpGuard = QuantVolumeParticipationGuard.evaluateVolumeParticipationGuard(
                vpInput.copy(
                    orderNotionalUsd = input.proposedNotionalUsd,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            volumeParticipationBand = vpGuard.band
            volumeParticipationMult = vpGuard.riskMultiplier
            volumeParticipationExempted = vpGuard.exemptedExit
            if (!vpGuard.allowed) return reject("VOLUME_PARTICIPATION", vpGuard.reason)
        }

        // 1t. Correlation-Cluster & Sector-Concentration Guard (only when sectorCluster is supplied)
        val scInput = input.sectorCluster
        if (scInput != null) {
            evaluated.add("SECTOR_CLUSTER")
            val scGuard = QuantSectorClusterGuard.evaluateSectorClusterGuard(
                scInput.copy(
                    equity = input.equity,
                    candidateNotionalUsd = input.proposedNotionalUsd,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            sectorClusterBand = scGuard.band
            sectorClusterMult = scGuard.riskMultiplier
            sectorClusterExempted = scGuard.exemptedExit
            if (!scGuard.allowed) return reject("SECTOR_CLUSTER", scGuard.reason)
        }

        // 1u. Tail-Risk CVaR / Expected-Shortfall Sizing Guard (only when tailCvar is supplied)
        val tcInput = input.tailCvar
        if (tcInput != null) {
            evaluated.add("TAIL_CVAR")
            val tcGuard = QuantTailCvarGuard.evaluateTailCvarGuard(
                tcInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            tailCvarBand = tcGuard.band
            tailCvarMult = tcGuard.riskMultiplier
            tailCvarExempted = tcGuard.exemptedExit
            if (!tcGuard.allowed) return reject("TAIL_CVAR", tcGuard.reason)
        }

        // 1v. Intraday Drawdown-Velocity & Equity-Slope Shock Guard (only when drawdownVelocity is supplied)
        val dvInput = input.drawdownVelocity
        if (dvInput != null) {
            evaluated.add("DRAWDOWN_VELOCITY")
            val dvGuard = DrawdownVelocityGuard.evaluate(
                dvInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            drawdownVelocityBand = dvGuard.band
            drawdownVelocityMult = dvGuard.riskMultiplier
            drawdownVelocityExempted = dvGuard.exemptedExit
            if (!dvGuard.allowed) return reject("DRAWDOWN_VELOCITY", dvGuard.reason)
        }

        // 1w. Session-Liquidity & Off-Hours Rollover Guard (only when sessionLiquidity is supplied)
        val slInput = input.sessionLiquidity
        if (slInput != null) {
            evaluated.add("SESSION_LIQUIDITY")
            val slGuard = SessionLiquidityGuard.evaluate(
                slInput.copy(
                    nowMs = input.nowMs.toDouble(),
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            sessionLiquidityBand = slGuard.band
            sessionLiquidityMult = slGuard.riskMultiplier
            sessionLiquidityExempted = slGuard.exemptedExit
            if (!slGuard.allowed) return reject("SESSION_LIQUIDITY", slGuard.reason)
        }

        return makeOutcome(null, null)
    }
}
