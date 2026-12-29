package com.personalaibot.trading.state

/**
 * Late Optional Pre-Stage Guard Runner (`1l..1w`: Margin Buffer through Session Liquidity).
 * Extracted from [QuantPreTradeAdmissionPreStages] in Wave 93 Cycle 529
 * (mirrors Web `order-admission-late-prestages.ts`, strict acyclic DAG, zero new Strings).
 */
internal data class LatePreStagesOutcome(
    val rejectedStage: String?,
    val reason: String?,
    val combinedMultiplier: Double,
    val anySupplied: Boolean,
    val anyExempted: Boolean,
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
    val quoteStalenessBand: String? = null,
    val fillLatencyBand: String? = null,
)

internal object QuantPreTradeAdmissionLatePreStages {

    fun evaluateLatePreStages(
        input: PreTradeAdmissionInput,
        evaluated: MutableList<String>,
    ): LatePreStagesOutcome {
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
        var basisDeviationBand: String? = null
        var basisDeviationMult = 1.0
        var basisDeviationExempted = false
        var fundingCarryBand: String? = null
        var fundingCarryMult = 1.0
        var fundingCarryExempted = false
        var orderBookImbalanceBand: String? = null
        var orderBookImbalanceMult = 1.0
        var orderBookImbalanceExempted = false
        var gapShockBand: String? = null
        var gapShockMult = 1.0
        var gapShockExempted = false
        var quoteStalenessBand: String? = null
        var quoteStalenessMult = 1.0
        var quoteStalenessExempted = false
        var fillLatencyBand: String? = null
        var fillLatencyMult = 1.0
        var fillLatencyExempted = false

        val anySupplied =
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
                input.sessionLiquidity != null ||
                input.basisDeviation != null ||
                input.fundingCarry != null ||
                input.orderBookImbalance != null ||
                input.gapShock != null ||
                input.quoteStaleness != null ||
                input.fillLatency != null

        fun makeOutcome(rejectedStage: String?, reason: String?): LatePreStagesOutcome =
            LatePreStagesOutcome(
                rejectedStage = rejectedStage,
                reason = reason,
                combinedMultiplier =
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
                        sessionLiquidityMult *
                        basisDeviationMult *
                        fundingCarryMult *
                        orderBookImbalanceMult *
                        gapShockMult *
                        quoteStalenessMult *
                        fillLatencyMult,
                anySupplied = anySupplied,
                anyExempted =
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
                        sessionLiquidityExempted ||
                        basisDeviationExempted ||
                        fundingCarryExempted ||
                        orderBookImbalanceExempted ||
                        gapShockExempted ||
                        quoteStalenessExempted ||
                        fillLatencyExempted,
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
                basisDeviationBand = basisDeviationBand,
                fundingCarryBand = fundingCarryBand,
                orderBookImbalanceBand = orderBookImbalanceBand,
                gapShockBand = gapShockBand,
                quoteStalenessBand = quoteStalenessBand,
                fillLatencyBand = fillLatencyBand,
            )

        fun reject(stage: String, reason: String?): LatePreStagesOutcome = makeOutcome(stage, reason)

        // 1l. Margin-Utilization & Liquidation-Buffer Guard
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

        // 1m. Signal-Freshness & Stale-TTL Decay Guard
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

        // 1n. Intraday Profit-Lock & Daily-Target Ratchet Guard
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

        // 1o. Symbol-Churn & Overtrading-Frequency Guard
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

        // 1p. Max-Hold-Duration & Stale-Position Auto-Decay Guard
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

        // 1q. Intraday-Volatility Spike & ATR-Expansion Shock Guard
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

        // 1r. Exposure-Skew & Net-Directional Beta Cap Guard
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

        // 1s. Liquidity-Depth & Volume-Participation Cap Guard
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

        // 1t. Correlation-Cluster & Sector-Concentration Guard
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

        // 1u. Tail-Risk CVaR / Expected-Shortfall Sizing Guard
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

        // 1v. Intraday Drawdown-Velocity & Equity-Slope Shock Guard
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

        // 1w. Session-Liquidity & Off-Hours Rollover Guard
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

        // 1x. Basis-Deviation & Mark-vs-Last Dislocation Guard
        val bdInput = input.basisDeviation
        if (bdInput != null) {
            evaluated.add("BASIS_DEVIATION")
            val bdGuard = BasisDeviationGuard.evaluate(
                bdInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            basisDeviationBand = bdGuard.band
            basisDeviationMult = bdGuard.riskMultiplier
            basisDeviationExempted = bdGuard.exemptedExit
            if (!bdGuard.allowed) return reject("BASIS_DEVIATION", bdGuard.reason)
        }

        // 1y. Funding-Rate Carry & Borrow-Cost Guard
        val fcInput = input.fundingCarry
        if (fcInput != null) {
            evaluated.add("FUNDING_CARRY")
            val fcGuard = FundingCarryGuard.evaluate(
                fcInput.copy(
                    side = input.side,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            fundingCarryBand = fcGuard.band
            fundingCarryMult = fcGuard.riskMultiplier
            fundingCarryExempted = fcGuard.exemptedExit
            if (!fcGuard.allowed) return reject("FUNDING_CARRY", fcGuard.reason)
        }

        // 1z. Order-Book Depth & Bid/Ask Imbalance Guard
        val obInput = input.orderBookImbalance
        if (obInput != null) {
            evaluated.add("ORDERBOOK_IMBALANCE")
            val obGuard = OrderBookImbalanceGuard.evaluate(
                obInput.copy(
                    side = input.side,
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            orderBookImbalanceBand = obGuard.band
            orderBookImbalanceMult = obGuard.riskMultiplier
            orderBookImbalanceExempted = obGuard.exemptedExit
            if (!obGuard.allowed) return reject("ORDERBOOK_IMBALANCE", obGuard.reason)
        }

        // 1aa. Liquidity-Gap & Price-Jump Shock Guard
        val gsInput = input.gapShock
        if (gsInput != null) {
            evaluated.add("GAP_SHOCK")
            val gsGuard = GapShockGuard.evaluate(
                gsInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            gapShockBand = gsGuard.band
            gapShockMult = gsGuard.riskMultiplier
            gapShockExempted = gsGuard.exemptedExit
            if (!gsGuard.allowed) return reject("GAP_SHOCK", gsGuard.reason)
        }

        // 1ab. Cross-Venue Quote-Staleness & Drift Guard
        val qsInput = input.quoteStaleness
        if (qsInput != null) {
            evaluated.add("QUOTE_STALENESS")
            val qsGuard = QuoteStalenessGuard.evaluate(
                qsInput.copy(
                    nowMs = input.nowMs.toDouble(),
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            quoteStalenessBand = qsGuard.band
            quoteStalenessMult = qsGuard.riskMultiplier
            quoteStalenessExempted = qsGuard.exemptedExit
            if (!qsGuard.allowed) return reject("QUOTE_STALENESS", qsGuard.reason)
        }

        // 1ac. Fill-Latency & Execution-Slippage Anomaly Guard
        val flInput = input.fillLatency
        if (flInput != null) {
            evaluated.add("FILL_LATENCY")
            val flGuard = FillLatencyGuard.evaluate(
                flInput.copy(
                    baseRiskMultiplier = 1.0,
                    isReduceOnly = input.isReduceOnly,
                    isStopExit = input.isStopExit,
                ),
            )
            fillLatencyBand = flGuard.band
            fillLatencyMult = flGuard.riskMultiplier
            fillLatencyExempted = flGuard.exemptedExit
            if (!flGuard.allowed) return reject("FILL_LATENCY", flGuard.reason)
        }

        return makeOutcome(null, null)
    }
}
