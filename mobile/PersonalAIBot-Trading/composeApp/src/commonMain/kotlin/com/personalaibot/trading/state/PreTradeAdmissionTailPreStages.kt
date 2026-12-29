package com.personalaibot.trading.state

/**
 * Tail Optional Pre-Stage Guard Runner (`1v..1ac`: Drawdown Velocity through Fill Latency).
 * Extracted from [QuantPreTradeAdmissionLatePreStages] in Wave 101 Cycle 571
 * (mirrors Web `order-admission-tail-prestages.ts`, strict acyclic DAG, zero new Strings).
 */
internal data class TailPreStagesOutcome(
    val rejectedStage: String?,
    val reason: String?,
    val combinedMultiplier: Double,
    val anySupplied: Boolean,
    val anyExempted: Boolean,
    val drawdownVelocityBand: String? = null,
    val sessionLiquidityBand: String? = null,
    val basisDeviationBand: String? = null,
    val fundingCarryBand: String? = null,
    val orderBookImbalanceBand: String? = null,
    val gapShockBand: String? = null,
    val quoteStalenessBand: String? = null,
    val fillLatencyBand: String? = null,
)

internal object QuantPreTradeAdmissionTailPreStages {

    fun evaluateTailPreStages(
        input: PreTradeAdmissionInput,
        evaluated: MutableList<String>,
    ): TailPreStagesOutcome {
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
            input.drawdownVelocity != null ||
                input.sessionLiquidity != null ||
                input.basisDeviation != null ||
                input.fundingCarry != null ||
                input.orderBookImbalance != null ||
                input.gapShock != null ||
                input.quoteStaleness != null ||
                input.fillLatency != null

        fun makeOutcome(rejectedStage: String?, reason: String?): TailPreStagesOutcome =
            TailPreStagesOutcome(
                rejectedStage = rejectedStage,
                reason = reason,
                combinedMultiplier =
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
                    drawdownVelocityExempted ||
                        sessionLiquidityExempted ||
                        basisDeviationExempted ||
                        fundingCarryExempted ||
                        orderBookImbalanceExempted ||
                        gapShockExempted ||
                        quoteStalenessExempted ||
                        fillLatencyExempted,
                drawdownVelocityBand = drawdownVelocityBand,
                sessionLiquidityBand = sessionLiquidityBand,
                basisDeviationBand = basisDeviationBand,
                fundingCarryBand = fundingCarryBand,
                orderBookImbalanceBand = orderBookImbalanceBand,
                gapShockBand = gapShockBand,
                quoteStalenessBand = quoteStalenessBand,
                fillLatencyBand = fillLatencyBand,
            )

        fun reject(stage: String, reason: String?): TailPreStagesOutcome = makeOutcome(stage, reason)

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
