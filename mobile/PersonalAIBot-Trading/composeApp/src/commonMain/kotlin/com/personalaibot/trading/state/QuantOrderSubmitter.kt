package com.personalaibot.trading.state

import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs

/**
 * Pure paper-order admission, margin/correlation checks, precision rounding,
 * slippage application, and position creation extracted from `QuantPaperEngine.kt` (Cycle 399).
 */
internal object QuantOrderSubmitter {
    fun submitPaperOrder(
        portfolio: PaperPortfolioState,
        killSwitchOn: Boolean,
        displaySymbol: String,
        action: String,
        price: Double,
        notionalUsd: Double,
        tpPct: Double?,
        slPct: Double?,
        positionId: String,
        maxPositionNotionalUsd: Double = QuantPaperEngine.MAX_NOTIONAL_USD,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        openedAtMs: Long = 0L,
        enforceConsecutiveLossBreaker: Boolean = false,
        maxConsecutiveLosses: Int = QuantPaperEngine.DEFAULT_MAX_CONSECUTIVE_LOSSES,
        consecutiveLossCooldownMs: Long = QuantPaperEngine.DEFAULT_COOLDOWN_MS,
        enforceCorrelationGuard: Boolean = false,
        maxGrossExposurePct: Double = QuantPaperEngine.DEFAULT_MAX_GROSS_EXPOSURE_PCT,
        maxClusterExposurePct: Double = QuantPaperEngine.DEFAULT_MAX_CLUSTER_EXPOSURE_PCT,
        maxSameSideClusterPositions: Int = QuantPaperEngine.DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS,
        enableLiquiditySlippage: Boolean = false,
        bid: Double? = null,
        ask: Double? = null,
        spreadBps: Double? = null,
        prevClose: Double? = null,
        openPrice: Double? = null,
        minutesSinceOpen: Double? = null,
        quoteTimestampMs: Long? = null,
        timeframe: String? = null,
        enforceInstrumentPrecision: Boolean = false,
        enforceMarginGuard: Boolean = false,
        requestedLeverage: Double? = null,
    ): OrderSubmitOutcome {
        if (killSwitchOn) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio,
                rejectCode = "KILL_SWITCH",
                rejectReason = "Blocked by Master Kill Switch",
            )
        }
        if (quoteTimestampMs != null && timeframe != null && openedAtMs > 0L) {
            val qf = QuantRiskGuards.evaluateQuoteFreshnessGuard(timeframe = timeframe, quoteTimestampMs = quoteTimestampMs, nowMs = openedAtMs)
            if (!qf.allowed) {
                val msg = when (qf.reason) {
                    "MISSING_QUOTE_TIMESTAMP" -> "BLOCKED: Missing quote timestamp for $displaySymbol ($timeframe)"
                    "FUTURE_QUOTE_CLOCK_SKEW" -> "BLOCKED: Future clock skew on quote for $displaySymbol"
                    else -> "BLOCKED: Stale quote ${(qf.ageMs ?: 0L) / 1000L}s exceeds ${qf.maxAgeMs / 1000L}s $timeframe cap"
                }
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = qf.reason ?: "STALE_QUOTE_REJECTED",
                    rejectReason = msg,
                )
            }
        }
        if (bid != null || ask != null || spreadBps != null || (prevClose != null && openPrice != null)) {
            val sg = QuantRiskGuards.evaluateSpreadAndGapGuard(
                symbol = displaySymbol,
                bid = bid,
                ask = ask,
                spreadBps = spreadBps,
                prevClose = prevClose,
                openPrice = openPrice,
                minutesSinceOpen = minutesSinceOpen,
            )
            if (!sg.allowed) {
                val msg = when (sg.reason) {
                    "INVALID_QUOTE_SPREAD" -> "BLOCKED: Invalid or crossed quote spread for $displaySymbol"
                    "EXCESSIVE_SPREAD_CAP" -> "BLOCKED: Spread ${formatPrice(sg.spreadBps ?: 0.0, 1)}bp exceeds ${formatPrice(sg.maxSpreadBps, 1)}bp ${sg.assetClass} cap"
                    else -> "BLOCKED: Market-open gap ${formatPrice(sg.openGapBps ?: 0.0, 1)}bp exceeds ${formatPrice(sg.maxOpenGapBps, 1)}bp ${sg.assetClass} cap"
                }
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = sg.reason ?: "EXCESSIVE_SPREAD_CAP",
                    rejectReason = msg,
                )
            }
        }
        if (enforceConsecutiveLossBreaker) {
            val closed = portfolio.journal.recentClosedTrades
            val consec = QuantRiskGuards.countConsecutiveLosses(closed.map { it.netPnlUsd })
            val lastLossMs = closed.firstOrNull { it.netPnlUsd < -1e-9 }?.closedAtMs ?: 0L
            val cb = QuantRiskGuards.evaluateCircuitBreaker(
                equity = portfolio.equity,
                dailyStartEquity = portfolio.dailyStartEquity,
                dailyLossLimitUsd = dailyLossLimitUsd,
                consecutiveLosses = consec,
                maxConsecutiveLosses = maxConsecutiveLosses,
                lastLossAtMs = lastLossMs,
                nowMs = openedAtMs,
                cooldownMs = consecutiveLossCooldownMs,
            )
            if (cb.blocked) {
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = cb.reason ?: "CIRCUIT_BREAKER",
                    rejectReason = if (cb.reason == "DAILY_LOSS_LIMIT") {
                        "BLOCKED: Daily loss limit reached"
                    } else {
                        "BLOCKED: Consecutive-loss cooldown ($consec losses)"
                    },
                )
            }
        }
        val safeMaxPos = if (maxPositionNotionalUsd.isFinite()) {
            maxPositionNotionalUsd.coerceIn(QuantPaperEngine.MIN_NOTIONAL_USD, 100_000.0)
        } else {
            QuantPaperEngine.MAX_NOTIONAL_USD
        }
        if (enforceInstrumentPrecision) {
            val spec = QuantInstrumentPrecision.resolveSpec(displaySymbol)
            if (!notionalUsd.isFinite() || !price.isFinite() || price <= 0.0 || notionalUsd <= 0.0) {
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = "INVALID_ORDER_PARAMS",
                    rejectReason = "BLOCKED: Invalid order price or notional for $displaySymbol",
                )
            }
            if (notionalUsd + 1e-9 < spec.minNotionalUsd) {
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = "MIN_NOTIONAL_VIOLATION",
                    rejectReason = "BLOCKED: Order $${formatPrice(notionalUsd, 2)} below $${formatPrice(spec.minNotionalUsd, 2)} min notional",
                )
            }
        }
        if (notionalUsd.isFinite() && notionalUsd > safeMaxPos) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio,
                rejectCode = "MAX_POSITION_NOTIONAL",
                rejectReason = "BLOCKED: Order $${formatPrice(notionalUsd, 0)} exceeds max position cap $${formatPrice(safeMaxPos, 0)}",
            )
        }
        val cleanNotional = if (enforceInstrumentPrecision) {
            notionalUsd.coerceAtMost(safeMaxPos)
        } else {
            (if (notionalUsd.isFinite()) notionalUsd else QuantPaperEngine.MIN_NOTIONAL_USD)
                .coerceIn(QuantPaperEngine.MIN_NOTIONAL_USD, safeMaxPos)
        }
        val effectiveSlPct = (slPct ?: 1.5).coerceAtLeast(0.1)
        val estRiskUsd = cleanNotional * (effectiveSlPct / 100.0)
        val effectiveHud = QuantPaperEngine.computeRiskHud(
            equity = portfolio.equity,
            highWaterMark = portfolio.highWaterMark,
            dailyStartEquity = portfolio.dailyStartEquity,
            existingRuleName = portfolio.riskHud.ruleName,
            dailyLossLimitUsd = dailyLossLimitUsd,
        )
        val strictDailyHeadroom = minOf(portfolio.riskHud.dailyHeadroom, effectiveHud.dailyHeadroom)
        val strictMaxHeadroom = minOf(portfolio.riskHud.maxHeadroom, effectiveHud.maxHeadroom)
        if (
            strictDailyHeadroom <= 0.0 ||
            strictMaxHeadroom <= 0.0 ||
            estRiskUsd > strictDailyHeadroom ||
            estRiskUsd > strictMaxHeadroom
        ) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio.copy(riskHud = effectiveHud),
                rejectCode = "PROP_RISK_GATE",
                rejectReason = "BLOCKED by Prop Risk Gate: Est. risk $${formatPrice(estRiskUsd, 0)} exceeds remaining headroom",
            )
        }
        if (enforceMarginGuard) {
            val mg = QuantMarginGuard.evaluateMarginLiquidationGuard(
                equity = portfolio.equity,
                symbol = displaySymbol,
                proposedNotionalUsd = cleanNotional,
                positions = portfolio.positions.map { MarginPositionInput(symbol = it.symbol, notionalUsd = abs(it.marketValue)) },
                requestedLeverage = requestedLeverage,
            )
            if (!mg.allowed) {
                val msg = when (mg.reason) {
                    "LEVERAGE_CAP_EXCEEDED" ->
                        "BLOCKED: Requested leverage exceeds ${formatPrice(mg.maxLeverage, 0)}x ${mg.assetClass} cap"
                    "MARGIN_CALL_ACTIVE" ->
                        "BLOCKED: Active margin call (equity $${formatPrice(portfolio.equity, 0)} <= maint $${formatPrice(mg.maintenanceMarginUsd, 0)})"
                    "INSUFFICIENT_FREE_MARGIN" ->
                        "BLOCKED: Free margin $${formatPrice(mg.freeMarginUsd, 0)} below required $${formatPrice(mg.requiredInitialMarginUsd, 0)}"
                    else ->
                        "BLOCKED: Margin guard rejected order (${mg.reason}) for $displaySymbol"
                }
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = mg.reason ?: "INSUFFICIENT_FREE_MARGIN",
                    rejectReason = msg,
                )
            }
        }
        val totalExposure = portfolio.positions.sumOf { it.marketValue }
        if (totalExposure + cleanNotional > portfolio.equity * QuantPaperEngine.MAX_EXPOSURE_MULTIPLIER) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio,
                rejectCode = "MAX_EXPOSURE",
                rejectReason = "BLOCKED: Total open exposure exceeds 2x equity cap",
            )
        }
        if (enforceCorrelationGuard) {
            val sideStr = if (action.equals("buy", ignoreCase = true)) "long" else "short"
            val cg = QuantRiskGuards.evaluatePortfolioCorrelationGuard(
                equity = portfolio.equity,
                symbol = displaySymbol,
                side = sideStr,
                proposedNotionalUsd = cleanNotional,
                positions = portfolio.positions.map {
                    PortfolioExposurePosition(symbol = it.symbol, side = it.side, notionalUsd = abs(it.marketValue))
                },
                maxGrossExposurePct = maxGrossExposurePct,
                maxClusterExposurePct = maxClusterExposurePct,
                maxSameSideClusterPositions = maxSameSideClusterPositions,
            )
            if (!cg.allowed) {
                val msg = when (cg.reason) {
                    "PORTFOLIO_GROSS_EXPOSURE_CAP" ->
                        "BLOCKED: Portfolio gross exposure $${formatPrice(cg.projectedGrossExposureUsd, 0)} exceeds $${formatPrice(cg.maxGrossExposureUsd, 0)} cap"
                    "CORRELATED_EXPOSURE_CAP" ->
                        "BLOCKED: Correlated ${cg.targetCluster} ${sideStr.uppercase()} $${formatPrice(cg.projectedClusterExposureUsd, 0)} exceeds $${formatPrice(cg.maxClusterExposureUsd, 0)} cap"
                    else ->
                        "BLOCKED: Already holding ${cg.sameSideClusterPositions} correlated ${cg.targetCluster} ${sideStr.uppercase()} position(s)"
                }
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = cg.reason ?: "CORRELATED_EXPOSURE_CAP",
                    rejectReason = msg,
                )
            }
        }

        val rawPrice = price.coerceAtLeast(0.0001)
        val slippedPrice = if (enableLiquiditySlippage) {
            QuantRiskGuards.applySlippageToFillPrice(rawPrice, action, QuantRiskGuards.resolveAssetSlippageBps(displaySymbol))
        } else rawPrice
        val safePrice: Double
        val qty: Double
        val finalNotional: Double
        if (enforceInstrumentPrecision) {
            val prec = QuantInstrumentPrecision.normalizeOrderPrecision(displaySymbol, cleanNotional / slippedPrice, slippedPrice)
            if (!prec.allowed) {
                return OrderSubmitOutcome(
                    accepted = false,
                    state = portfolio,
                    rejectCode = prec.reason ?: "LOT_STEP_BELOW_MIN",
                    rejectReason = "BLOCKED: Order precision rejected (${prec.reason}) for $displaySymbol",
                )
            }
            safePrice = prec.roundedPrice
            qty = prec.roundedQuantity
            finalNotional = prec.notionalUsd
        } else {
            safePrice = slippedPrice
            qty = cleanNotional / safePrice
            finalNotional = cleanNotional
        }
        val entryFee = finalNotional * QuantPaperEngine.TAKER_FEE_RATE
        val isBuy = action.equals("buy", ignoreCase = true)
        val rawTp = tpPct?.let { if (isBuy) safePrice * (1.0 + it / 100.0) else safePrice * (1.0 - it / 100.0) }
        val rawSl = slPct?.let { if (isBuy) safePrice * (1.0 - it / 100.0) else safePrice * (1.0 + it / 100.0) }
        val tp = if (enforceInstrumentPrecision) rawTp?.let { QuantInstrumentPrecision.roundPriceToTick(displaySymbol, it) } else rawTp
        val sl = if (enforceInstrumentPrecision) rawSl?.let { QuantInstrumentPrecision.roundPriceToTick(displaySymbol, it) } else rawSl

        val pos = PositionItem(
            id = positionId,
            symbol = displaySymbol,
            side = if (isBuy) "long" else "short",
            quantity = qty,
            marketValue = finalNotional,
            averageEntryPrice = safePrice,
            currentPrice = safePrice,
            takeProfit = tp,
            stopLoss = sl,
            unrealizedPnl = 0.0,
            unrealizedPnlPct = 0.0,
            openedAtMs = openedAtMs.coerceAtLeast(0L),
        )
        val nextCash = portfolio.cash - entryFee
        val nextPositions = listOf(pos) + portfolio.positions
        val nextUnreal = nextPositions.sumOf { it.unrealizedPnl }
        val nextEquity = nextCash + nextUnreal
        val nextHwm = maxOf(portfolio.highWaterMark, nextEquity)
        val nextState = portfolio.copy(
            cash = nextCash,
            equity = nextEquity,
            unrealizedPnl = nextUnreal,
            highWaterMark = nextHwm,
            positions = nextPositions,
            journal = portfolio.journal.copy(totalTrades = portfolio.journal.totalTrades + 1),
            riskHud = QuantPaperEngine.computeRiskHud(nextEquity, nextHwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
        )
        return OrderSubmitOutcome(
            accepted = true,
            state = nextState,
            createdPosition = pos,
            entryFeeUsd = entryFee,
        )
    }
}
