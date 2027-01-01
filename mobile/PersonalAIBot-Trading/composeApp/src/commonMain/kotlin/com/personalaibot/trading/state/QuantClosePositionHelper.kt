package com.personalaibot.trading.state

import com.personalaibot.trading.model.ClosedTradeRecord
import kotlin.math.abs

/**
 * Single-fee position closing & closed-trade ledger accounting extracted from
 * [QuantPortfolioAccounting] (Wave 156, Cycle 846) — zero API/behavior drift.
 */
internal object QuantClosePositionHelper {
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
