package com.personalaibot.trading.state

import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.RiskHudSnapshot
import kotlin.math.abs

data class ClosedTradeOutcome(
    val closedAtMs: Long,
    val netPnlUsd: Double,
)

data class PostLossRecoveryGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val mode: String,
    val consecutiveLosses: Int,
    val inCooldown: Boolean,
    val inRecoveryRamp: Boolean,
    val cooldownRemainingMs: Long,
    val riskMultiplier: Double,
    val winsSinceStreak: Int,
    val lastLossAtMs: Long,
    val utcDayIndex: Long,
    val exemptedReduceOnly: Boolean,
)

data class CarryCostResult(
    val assetClass: String,
    val events: Long,
    val carryUnits: Long,
    val rateBpsApplied: Double,
    val carryCostUsd: Double,
    val signedCashDeltaUsd: Double,
)

data class CarryApplyOutcome(
    val state: PaperPortfolioState,
    val nextCarryAtMs: Long,
    val totalCashDeltaUsd: Double,
)

data class PaperPortfolioState(
    val cash: Double = 100_000.0,
    val equity: Double = 100_000.0,
    val unrealizedPnl: Double = 0.0,
    val highWaterMark: Double = 100_000.0,
    val dailyStartEquity: Double = 100_000.0,
    val realizedWins: Int = 0,
    val realizedLosses: Int = 0,
    val grossWinUsd: Double = 0.0,
    val grossLossUsd: Double = 0.0,
    val positions: List<PositionItem> = emptyList(),
    val journal: JournalSnapshot = JournalSnapshot(),
    val riskHud: RiskHudSnapshot = RiskHudSnapshot(),
)

data class OrderSubmitOutcome(
    val accepted: Boolean,
    val state: PaperPortfolioState,
    val createdPosition: PositionItem? = null,
    val entryFeeUsd: Double = 0.0,
    val rejectCode: String? = null,
    val rejectReason: String? = null,
)

data class MarkToMarketOutcome(
    val state: PaperPortfolioState,
    val triggeredCloses: List<Pair<String, String>>,
    val scaledOutIds: List<String> = emptyList(),
    val updatedRatchetHighWaterById: Map<String, Double> = emptyMap(),
    val ratchetActionsById: Map<String, String> = emptyMap(),
)

data class ClosePositionOutcome(
    val closed: Boolean,
    val state: PaperPortfolioState,
    val closedPosition: PositionItem? = null,
    val realizedNetPnlUsd: Double = 0.0,
    val exitFeeUsd: Double = 0.0,
)

/**
 * Pure portfolio mark-to-market accounting, closed-trade ledger, carry accrual,
 * and post-loss streak recovery guard (extracted from QuantPaperEngine & QuantRiskGuards, Cycle 358).
 */
internal object QuantPortfolioAccounting {
    const val CRYPTO_FUNDING_INTERVAL_MS = QuantCarryAndRecoveryAccounting.CRYPTO_FUNDING_INTERVAL_MS
    const val CRYPTO_FUNDING_BPS_PER_INTERVAL = QuantCarryAndRecoveryAccounting.CRYPTO_FUNDING_BPS_PER_INTERVAL
    const val FX_ROLLOVER_UTC_HOUR = QuantCarryAndRecoveryAccounting.FX_ROLLOVER_UTC_HOUR
    const val FX_SWAP_BPS_PER_NIGHT = QuantCarryAndRecoveryAccounting.FX_SWAP_BPS_PER_NIGHT
    const val METALS_SWAP_BPS_PER_NIGHT = QuantCarryAndRecoveryAccounting.METALS_SWAP_BPS_PER_NIGHT

    const val DEFAULT_POST_LOSS_STREAK_THRESHOLD = QuantCarryAndRecoveryAccounting.DEFAULT_POST_LOSS_STREAK_THRESHOLD
    const val DEFAULT_POST_LOSS_COOLDOWN_MS = QuantCarryAndRecoveryAccounting.DEFAULT_POST_LOSS_COOLDOWN_MS
    const val DEFAULT_RECOVERY_RISK_MULTIPLIER = QuantCarryAndRecoveryAccounting.DEFAULT_RECOVERY_RISK_MULTIPLIER
    const val DEFAULT_RECOVERY_WINS_REQUIRED = QuantCarryAndRecoveryAccounting.DEFAULT_RECOVERY_WINS_REQUIRED

    /** Exact parity with Web `resolveCarryAssetClass`. */
    fun resolveCarryAssetClass(rawSymbol: String): String =
        QuantCarryAndRecoveryAccounting.resolveCarryAssetClass(rawSymbol)

    /** Counts 8h UTC funding boundaries (`00:00`, `08:00`, `16:00 UTC`) strictly in `(fromMs, toMs]`. */
    fun countCryptoFundingEvents(fromMs: Long, toMs: Long): Long =
        QuantCarryAndRecoveryAccounting.countCryptoFundingEvents(fromMs, toMs)

    /** Counts `22:00 UTC` rollover nights strictly in `(fromMs, toMs]` with `3x` triple-Wednesday swap in O(1). */
    fun countOvernightRolloverUnits(fromMs: Long, toMs: Long): Long =
        QuantCarryAndRecoveryAccounting.countOvernightRolloverUnits(fromMs, toMs)

    /** Exact parity with Web `computeCarryCostUsd` (`carryCostUsd > 0` debits cash). */
    fun computeCarryCostUsd(
        symbol: String,
        side: String,
        notionalUsd: Double,
        fromMs: Long,
        toMs: Long,
        cryptoFundingBpsPerInterval: Double = CRYPTO_FUNDING_BPS_PER_INTERVAL,
        fxSwapBpsPerNight: Double = FX_SWAP_BPS_PER_NIGHT,
        metalsSwapBpsPerNight: Double = METALS_SWAP_BPS_PER_NIGHT,
    ): CarryCostResult = QuantCarryAndRecoveryAccounting.computeCarryCostUsd(
        symbol = symbol,
        side = side,
        notionalUsd = notionalUsd,
        fromMs = fromMs,
        toMs = toMs,
        cryptoFundingBpsPerInterval = cryptoFundingBpsPerInterval,
        fxSwapBpsPerNight = fxSwapBpsPerNight,
        metalsSwapBpsPerNight = metalsSwapBpsPerNight,
    )

    /** Opt-in portfolio carry accrual keeping exact `equity == cash + unrealizedPnl` reconciliation. */
    fun applyCarryCosts(
        portfolio: PaperPortfolioState,
        nowMs: Long,
        lastCarryAtMs: Long,
    ): CarryApplyOutcome = QuantCarryAndRecoveryAccounting.applyCarryCosts(portfolio, nowMs, lastCarryAtMs)

    /** Exact <= 1e-6 parity with Web `evaluatePostLossRecoveryGuard`. */
    fun evaluatePostLossRecoveryGuard(
        trades: List<ClosedTradeOutcome>,
        nowMs: Long,
        lossStreakThreshold: Int = DEFAULT_POST_LOSS_STREAK_THRESHOLD,
        cooldownMs: Long = DEFAULT_POST_LOSS_COOLDOWN_MS,
        recoveryRiskMultiplier: Double = DEFAULT_RECOVERY_RISK_MULTIPLIER,
        winsToExitRecovery: Int = DEFAULT_RECOVERY_WINS_REQUIRED,
        isReduceOnly: Boolean = false,
    ): PostLossRecoveryGuardResult = QuantCarryAndRecoveryAccounting.evaluatePostLossRecoveryGuard(
        trades = trades,
        nowMs = nowMs,
        lossStreakThreshold = lossStreakThreshold,
        cooldownMs = cooldownMs,
        recoveryRiskMultiplier = recoveryRiskMultiplier,
        winsToExitRecovery = winsToExitRecovery,
        isReduceOnly = isReduceOnly,
    )

    fun markToMarket(
        portfolio: PaperPortfolioState,
        priceBySymbolUpper: Map<String, Double>,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        trailingAtrBySymbolUpper: Map<String, Double> = emptyMap(),
        enablePartialTp1Runner: Boolean = false,
        partialScaledIds: Set<String> = emptySet(),
        maxHoldMs: Long? = null,
        nowMs: Long? = null,
        timeStopMinProgressR: Double? = null,
        enableTrailingRatchet: Boolean = false,
        ratchetInitialStopById: Map<String, Double> = emptyMap(),
        ratchetHighWaterById: Map<String, Double> = emptyMap(),
        ratchetTickSizeBySymbolUpper: Map<String, Double> = emptyMap(),
    ): MarkToMarketOutcome {
        if (portfolio.positions.isEmpty()) {
            return MarkToMarketOutcome(portfolio, emptyList())
        }
        var nextCash = portfolio.cash
        var nextWins = portfolio.realizedWins
        var nextLosses = portfolio.realizedLosses
        var nextGrossWin = portfolio.grossWinUsd
        var nextGrossLoss = portfolio.grossLossUsd
        var nextClosedCount = portfolio.journal.closedTrades
        var nextNetPnl = portfolio.journal.netPnl
        val scaledOutIds = mutableListOf<String>()
        val updatedRatchetHwm = mutableMapOf<String, Double>()
        val ratchetActions = mutableMapOf<String, String>()
        val triggered = mutableListOf<Pair<String, String>>()
        val updated = portfolio.positions.map { p ->
            val symUpper = p.symbol.uppercase()
            val px = priceBySymbolUpper[symUpper] ?: p.currentPrice
            val atrForSym = trailingAtrBySymbolUpper[symUpper]
            var ratchetBreakevenLocked = false
            var effectiveStop = if (enableTrailingRatchet && atrForSym != null && atrForSym > 0.0 && p.stopLoss != null) {
                val initStop = ratchetInitialStopById[p.id] ?: p.stopLoss
                val hwm = ratchetHighWaterById[p.id] ?: p.averageEntryPrice
                val ratchet = QuantTrailingStopRatchet.evaluateTrailingStopRatchet(
                    TrailingStopRatchetInput(
                        side = p.side,
                        entryPrice = p.averageEntryPrice,
                        initialStopPrice = initStop,
                        currentStopPrice = p.stopLoss,
                        highWaterPrice = hwm,
                        currentPrice = px,
                        atrValue = atrForSym,
                        tickSize = ratchetTickSizeBySymbolUpper[symUpper],
                    ),
                )
                updatedRatchetHwm[p.id] = ratchet.nextHighWaterPrice
                ratchetActions[p.id] = ratchet.action
                ratchetBreakevenLocked = ratchet.breakevenLocked
                if (ratchet.updated) {
                    if (p.side == "long") maxOf(p.stopLoss, ratchet.nextStopPrice) else minOf(p.stopLoss, ratchet.nextStopPrice)
                } else {
                    p.stopLoss
                }
            } else if (atrForSym != null && atrForSym > 0.0) {
                QuantPaperEngine.computeDynamicStopUpdate(
                    side = p.side,
                    entryPrice = p.averageEntryPrice,
                    currentPrice = px,
                    currentStopLoss = p.stopLoss,
                    atrValue = atrForSym,
                ).nextStopLoss
            } else {
                p.stopLoss
            }
            var activeQty = p.quantity
            val hitTp2 = p.takeProfit?.let { tp -> if (p.side == "long") px >= tp else px <= tp } == true
            val hitSlInitial = effectiveStop?.let { sl -> if (p.side == "long") px <= sl else px >= sl } == true
            if (enablePartialTp1Runner && p.id !in partialScaledIds && p.takeProfit != null && !hitTp2 && !hitSlInitial) {
                val tp1 = QuantPaperEngine.computePartialTp1Level(p.side, p.averageEntryPrice, p.takeProfit, QuantPaperEngine.PARTIAL_TP_FRACTION)
                val hitTp1 = if (p.side == "long") px >= tp1 else px <= tp1
                if (hitTp1) {
                    val (tp1Qty, runnerQty) = QuantPaperEngine.splitQuantityForPartialTp(activeQty, QuantPaperEngine.PARTIAL_TP_FRACTION)
                    if (tp1Qty > 1e-8 && runnerQty > 1e-8) {
                        val tp1Diff = if (p.side == "long") px - p.averageEntryPrice else p.averageEntryPrice - px
                        val tp1Gross = tp1Diff * tp1Qty
                        val entryFee1 = (tp1Qty * p.averageEntryPrice) * QuantPaperEngine.TAKER_FEE_RATE
                        val exitFee1 = (tp1Qty * px) * QuantPaperEngine.TAKER_FEE_RATE
                        nextCash += (tp1Gross - exitFee1)
                        val roundTripNet1 = tp1Gross - entryFee1 - exitFee1
                        nextNetPnl += roundTripNet1
                        nextClosedCount += 1
                        when {
                            roundTripNet1 > 1e-9 -> {
                                nextWins += 1
                                nextGrossWin += roundTripNet1
                            }
                            roundTripNet1 < -1e-9 -> {
                                nextLosses += 1
                                nextGrossLoss += abs(roundTripNet1)
                            }
                        }
                        val beStop = QuantPaperEngine.computeBreakevenRunnerStop(p.side, p.averageEntryPrice, QuantPaperEngine.BREAKEVEN_RUNNER_BUFFER_BPS)
                        effectiveStop = if (effectiveStop != null) {
                            if (p.side == "long") maxOf(effectiveStop, beStop) else minOf(effectiveStop, beStop)
                        } else {
                            beStop
                        }
                        activeQty = runnerQty
                        scaledOutIds += p.id
                    }
                }
            }
            val diff = if (p.side == "long") px - p.averageEntryPrice else p.averageEntryPrice - px
            val pnl = diff * activeQty
            val pnlPct = if (p.averageEntryPrice > 0.0) (diff / p.averageEntryPrice) * 100.0 else 0.0
            val hitSl = effectiveStop?.let { sl -> if (p.side == "long") px <= sl else px >= sl } == true
            if (hitTp2) {
                triggered.add(p.id to "TP HIT")
            } else if (hitSl) {
                triggered.add(
                    p.id to if (p.id in scaledOutIds || p.id in partialScaledIds || ratchetBreakevenLocked) "BE STOP HIT" else "SL HIT",
                )
            } else if (maxHoldMs != null && nowMs != null) {
                val riskPerUnit = effectiveStop?.let { abs(p.averageEntryPrice - it) }?.takeIf { it.isFinite() && it > 1e-9 }
                val unrealizedR = riskPerUnit?.let { diff / it }
                val timeStop = QuantRiskGuards.evaluateTimeStopExit(
                    openedAtMs = p.openedAtMs,
                    nowMs = nowMs,
                    maxHoldMs = maxHoldMs,
                    unrealizedR = unrealizedR,
                    minProgressR = timeStopMinProgressR,
                )
                if (timeStop.shouldExit) triggered.add(p.id to "TIME_STOP")
            }
            p.copy(
                quantity = activeQty,
                currentPrice = px,
                marketValue = activeQty * px,
                stopLoss = effectiveStop,
                unrealizedPnl = pnl,
                unrealizedPnlPct = pnlPct,
            )
        }
        val unreal = updated.sumOf { it.unrealizedPnl }
        val eq = nextCash + unreal
        val hwm = maxOf(portfolio.highWaterMark, eq)
        val curDdUsd = (hwm - eq).coerceAtLeast(0.0)
        val curDdPct = if (hwm > 0.0) (curDdUsd / hwm) * 100.0 else 0.0
        val winRate = if (nextClosedCount > 0) nextWins.toDouble() / nextClosedCount.toDouble() else portfolio.journal.winRate
        val pf = if (scaledOutIds.isNotEmpty()) {
            if (nextGrossLoss > 0.0) nextGrossWin / nextGrossLoss else if (nextGrossWin > 0.0) 3.0 else null
        } else {
            portfolio.journal.profitFactor
        }
        val nextState = portfolio.copy(
            cash = nextCash,
            realizedWins = nextWins,
            realizedLosses = nextLosses,
            grossWinUsd = nextGrossWin,
            grossLossUsd = nextGrossLoss,
            positions = updated,
            unrealizedPnl = unreal,
            equity = eq,
            highWaterMark = hwm,
            journal = portfolio.journal.copy(
                closedTrades = nextClosedCount,
                netPnl = nextNetPnl,
                winRate = winRate,
                profitFactor = pf,
                maxDrawdownUsd = maxOf(portfolio.journal.maxDrawdownUsd, curDdUsd),
                maxDrawdownPct = maxOf(portfolio.journal.maxDrawdownPct, curDdPct),
            ),
            riskHud = QuantPaperEngine.computeRiskHud(eq, hwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
        )
        return MarkToMarketOutcome(nextState, triggered, scaledOutIds, updatedRatchetHwm, ratchetActions)
    }

    /**
     * Closes an open position with exact single-fee accounting:
     * - Cash receives `unrealizedPnl - exitFee` (entry fee was already deducted from cash on open — zero double-count).
     * - Journal & Win/Loss statistics record the full round-trip net P&L (`unrealizedPnl - entryFee - exitFee`)
     *   so `journal.netPnl` reconciles identically with `equity - startingCapital` when flat.
     */
    fun closePaperPosition(
        portfolio: PaperPortfolioState,
        posId: String,
        closeReason: String = "MANUAL",
        closedAtMs: Long = 0L,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
    ): ClosePositionOutcome {
        val pos = portfolio.positions.find { it.id == posId }
            ?: return ClosePositionOutcome(closed = false, state = portfolio)

        val entryNotional = pos.quantity * pos.averageEntryPrice
        val entryFee = entryNotional * QuantPaperEngine.TAKER_FEE_RATE
        val exitFee = (pos.quantity * pos.currentPrice) * QuantPaperEngine.TAKER_FEE_RATE
        val cashDelta = pos.unrealizedPnl - exitFee
        val roundTripNetPnl = pos.unrealizedPnl - entryFee - exitFee
        val returnPct = if (entryNotional > 0.0) (roundTripNetPnl / entryNotional) * 100.0 else 0.0

        var nextWins = portfolio.realizedWins
        var nextLosses = portfolio.realizedLosses
        var nextGrossWin = portfolio.grossWinUsd
        var nextGrossLoss = portfolio.grossLossUsd
        // Match Web @luxalgo/journal-core metrics.ts: exact breakeven (within sub-nanodollar float noise) is NOT a win.
        when {
            roundTripNetPnl > 1e-9 -> {
                nextWins += 1
                nextGrossWin += roundTripNetPnl
            }
            roundTripNetPnl < -1e-9 -> {
                nextLosses += 1
                nextGrossLoss += abs(roundTripNetPnl)
            }
        }

        val closedTotal = portfolio.journal.closedTrades + 1
        val nextNetPnl = portfolio.journal.netPnl + roundTripNetPnl
        val winRate = if (closedTotal > 0) nextWins.toDouble() / closedTotal.toDouble() else null
        val pf = if (nextGrossLoss > 0.0) nextGrossWin / nextGrossLoss else if (nextGrossWin > 0.0) 3.0 else null
        val edge = if (closedTotal >= 3 && winRate != null) {
            ((winRate * 60.0) + ((pf ?: 1.0).coerceAtMost(3.0) / 3.0 * 40.0)).coerceIn(0.0, 100.0)
        } else null

        val nextCash = portfolio.cash + cashDelta
        val nextPositions = portfolio.positions.filterNot { it.id == posId }
        val nextUnreal = nextPositions.sumOf { it.unrealizedPnl }
        val nextEquity = nextCash + nextUnreal
        val nextHwm = maxOf(portfolio.highWaterMark, nextEquity)
        val curDdUsd = (nextHwm - nextEquity).coerceAtLeast(0.0)
        val curDdPct = if (nextHwm > 0.0) (curDdUsd / nextHwm) * 100.0 else 0.0

        val record = ClosedTradeRecord(
            id = "${pos.id}-$closedTotal",
            symbol = pos.symbol,
            side = pos.side,
            quantity = pos.quantity,
            entryPrice = pos.averageEntryPrice,
            exitPrice = pos.currentPrice,
            netPnlUsd = roundTripNetPnl,
            returnPct = returnPct,
            closeReason = closeReason,
            feesUsd = entryFee + exitFee,
            closedAtMs = closedAtMs,
            openedAtMs = pos.openedAtMs.coerceAtLeast(0L),
        )
        val nextLedger = (listOf(record) + portfolio.journal.recentClosedTrades).take(QuantPaperEngine.MAX_CLOSED_LEDGER_SIZE)

        val nextState = portfolio.copy(
            cash = nextCash,
            equity = nextEquity,
            unrealizedPnl = nextUnreal,
            highWaterMark = nextHwm,
            realizedWins = nextWins,
            realizedLosses = nextLosses,
            grossWinUsd = nextGrossWin,
            grossLossUsd = nextGrossLoss,
            positions = nextPositions,
            riskHud = QuantPaperEngine.computeRiskHud(nextEquity, nextHwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
            journal = portfolio.journal.copy(
                closedTrades = closedTotal,
                wins = nextWins,
                netPnl = nextNetPnl,
                winRate = winRate,
                profitFactor = pf,
                edgeScore = edge,
                maxDrawdownUsd = maxOf(portfolio.journal.maxDrawdownUsd, curDdUsd),
                maxDrawdownPct = maxOf(portfolio.journal.maxDrawdownPct, curDdPct),
                recentClosedTrades = nextLedger,
            ),
        )
        return ClosePositionOutcome(
            closed = true,
            state = nextState,
            closedPosition = pos,
            realizedNetPnlUsd = roundTripNetPnl,
            exitFeeUsd = exitFee,
        )
    }
}
