package com.personalaibot.trading.state

import kotlin.math.abs

/**
 * Pure carry-cost accrual (`8h` crypto funding + `22:00 UTC` FX/metals rollover w/ `3x` Wed)
 * and post-loss streak cooldown / recovery-ramp guard helpers extracted from
 * [QuantPortfolioAccounting] (Wave 88, Cycle 503).
 */
internal object QuantCarryAndRecoveryAccounting {
    const val CRYPTO_FUNDING_INTERVAL_MS = 28_800_000L
    const val CRYPTO_FUNDING_BPS_PER_INTERVAL = 1.0
    const val FX_ROLLOVER_UTC_HOUR = 22
    const val FX_SWAP_BPS_PER_NIGHT = 0.6
    const val METALS_SWAP_BPS_PER_NIGHT = 0.8
    private const val CARRY_ROLLOVER_OFFSET_MS = FX_ROLLOVER_UTC_HOUR * 3_600_000L

    const val DEFAULT_POST_LOSS_STREAK_THRESHOLD = 3
    const val DEFAULT_POST_LOSS_COOLDOWN_MS = 30L * 60_000L
    const val DEFAULT_RECOVERY_RISK_MULTIPLIER = 0.5
    const val DEFAULT_RECOVERY_WINS_REQUIRED = 1
    private const val RECOVERY_BREAKEVEN_EPS = 1e-9

    private fun floorDivLong(a: Long, b: Long): Long {
        val q = a / b
        val r = a % b
        return if (r != 0L && (a xor b) < 0L) q - 1L else q
    }

    fun resolveCarryAssetClass(rawSymbol: String): String = QuantRiskGuards.resolveLiquidityAssetClass(rawSymbol)

    fun countCryptoFundingEvents(fromMs: Long, toMs: Long): Long {
        if (toMs <= fromMs) return 0L
        return maxOf(0L, floorDivLong(toMs, CRYPTO_FUNDING_INTERVAL_MS) - floorDivLong(fromMs, CRYPTO_FUNDING_INTERVAL_MS))
    }

    fun countOvernightRolloverUnits(fromMs: Long, toMs: Long): Long {
        if (toMs <= fromMs) return 0L
        val startDay = floorDivLong(fromMs - CARRY_ROLLOVER_OFFSET_MS, QuantRiskGuards.MS_PER_UTC_DAY) + 1L
        val endDay = floorDivLong(toMs - CARRY_ROLLOVER_OFFSET_MS, QuantRiskGuards.MS_PER_UTC_DAY)
        if (endDay < startDay) return 0L
        val totalDays = endDay - startDay + 1L
        val fullWeeks = totalDays / 7L
        val rem = (totalDays % 7L).toInt()
        var units = fullWeeks * 9L
        for (i in 0 until rem) {
            val d = startDay + fullWeeks * 7L + i.toLong()
            val dow = (((d + 4L) % 7L) + 7L) % 7L // 1970-01-01 = Thu(4), Wed = 3
            units += if (dow == 3L) 3L else 1L
        }
        return units
    }

    fun computeCarryCostUsd(
        symbol: String,
        side: String,
        notionalUsd: Double,
        fromMs: Long,
        toMs: Long,
        cryptoFundingBpsPerInterval: Double = CRYPTO_FUNDING_BPS_PER_INTERVAL,
        fxSwapBpsPerNight: Double = FX_SWAP_BPS_PER_NIGHT,
        metalsSwapBpsPerNight: Double = METALS_SWAP_BPS_PER_NIGHT,
    ): CarryCostResult {
        val assetClass = resolveCarryAssetClass(symbol)
        val notional = if (notionalUsd.isFinite()) maxOf(0.0, notionalUsd) else 0.0
        if (notional <= 0.0 || toMs <= fromMs) {
            return CarryCostResult(assetClass, 0L, 0L, 0.0, 0.0, 0.0)
        }
        val s = side.trim().lowercase()
        val isLong = s == "buy" || s == "long"
        return when (assetClass) {
            "crypto" -> {
                val events = countCryptoFundingEvents(fromMs, toMs)
                val bps = if (cryptoFundingBpsPerInterval.isFinite()) cryptoFundingBpsPerInterval else CRYPTO_FUNDING_BPS_PER_INTERVAL
                val rateBps = if (isLong) bps else -bps
                val cost = notional * events.toDouble() * (rateBps / 10_000.0)
                CarryCostResult(assetClass, events, events, rateBps, cost, -cost)
            }
            "fx" -> {
                val units = countOvernightRolloverUnits(fromMs, toMs)
                val rateBps = if (fxSwapBpsPerNight.isFinite()) fxSwapBpsPerNight else FX_SWAP_BPS_PER_NIGHT
                val cost = notional * units.toDouble() * (rateBps / 10_000.0)
                CarryCostResult(assetClass, units, units, rateBps, cost, -cost)
            }
            "metals" -> {
                val units = countOvernightRolloverUnits(fromMs, toMs)
                val rateBps = if (metalsSwapBpsPerNight.isFinite()) metalsSwapBpsPerNight else METALS_SWAP_BPS_PER_NIGHT
                val cost = notional * units.toDouble() * (rateBps / 10_000.0)
                CarryCostResult(assetClass, units, units, rateBps, cost, -cost)
            }
            else -> CarryCostResult(assetClass, 0L, 0L, 0.0, 0.0, 0.0)
        }
    }

    fun applyCarryCosts(
        portfolio: PaperPortfolioState,
        nowMs: Long,
        lastCarryAtMs: Long,
    ): CarryApplyOutcome {
        if (nowMs <= 0L) return CarryApplyOutcome(portfolio, lastCarryAtMs, 0.0)
        val fromMs = if (lastCarryAtMs > 0L) lastCarryAtMs else nowMs
        if (nowMs <= fromMs || portfolio.positions.isEmpty()) {
            return CarryApplyOutcome(portfolio, maxOf(fromMs, nowMs), 0.0)
        }
        var totalDelta = 0.0
        for (pos in portfolio.positions) {
            if (!pos.quantity.isFinite() || abs(pos.quantity) <= 1e-8) continue
            val markPx = if (pos.currentPrice.isFinite() && pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice
            val notional = abs(pos.quantity) * markPx
            totalDelta += computeCarryCostUsd(pos.symbol, pos.side, notional, fromMs, nowMs).signedCashDeltaUsd
        }
        val nextCash = portfolio.cash + totalDelta
        val nextEquity = nextCash + portfolio.unrealizedPnl
        val hwm = maxOf(portfolio.highWaterMark, nextEquity)
        val nextState = portfolio.copy(
            cash = nextCash,
            equity = nextEquity,
            highWaterMark = hwm,
            riskHud = QuantPaperEngine.computeRiskHud(nextEquity, hwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName),
        )
        return CarryApplyOutcome(nextState, nowMs, totalDelta)
    }

    fun evaluatePostLossRecoveryGuard(
        trades: List<ClosedTradeOutcome>,
        nowMs: Long,
        lossStreakThreshold: Int = DEFAULT_POST_LOSS_STREAK_THRESHOLD,
        cooldownMs: Long = DEFAULT_POST_LOSS_COOLDOWN_MS,
        recoveryRiskMultiplier: Double = DEFAULT_RECOVERY_RISK_MULTIPLIER,
        winsToExitRecovery: Int = DEFAULT_RECOVERY_WINS_REQUIRED,
        isReduceOnly: Boolean = false,
    ): PostLossRecoveryGuardResult {
        val safeNow = if (nowMs > 0L) nowMs else 0L
        val threshold = lossStreakThreshold.coerceAtLeast(1)
        val safeCooldownMs = cooldownMs.coerceAtLeast(0L)
        val safeMultiplier = if (recoveryRiskMultiplier.isFinite() && recoveryRiskMultiplier > 0.0 && recoveryRiskMultiplier <= 1.0) {
            recoveryRiskMultiplier
        } else {
            DEFAULT_RECOVERY_RISK_MULTIPLIER
        }
        val winsRequired = winsToExitRecovery.coerceAtLeast(1)
        val utcDayIndex = QuantRiskGuards.resolveUtcSessionDay(safeNow)

        val todayTrades = trades
            .filter {
                it.closedAtMs > 0L &&
                    it.closedAtMs <= safeNow &&
                    it.netPnlUsd.isFinite() &&
                    QuantRiskGuards.resolveUtcSessionDay(it.closedAtMs) == utcDayIndex
            }
            .sortedBy { it.closedAtMs }

        var runningLossStreak = 0
        var recoveryActive = false
        var winsSinceStreak = 0
        var lastLossAtMs = 0L
        var streakTriggeredAtMs = 0L

        for (t in todayTrades) {
            if (t.netPnlUsd < -RECOVERY_BREAKEVEN_EPS) {
                runningLossStreak += 1
                lastLossAtMs = t.closedAtMs
                if (runningLossStreak >= threshold) {
                    recoveryActive = true
                    streakTriggeredAtMs = t.closedAtMs
                    winsSinceStreak = 0
                }
            } else if (t.netPnlUsd > RECOVERY_BREAKEVEN_EPS) {
                runningLossStreak = 0
                if (recoveryActive) {
                    winsSinceStreak += 1
                    if (winsSinceStreak >= winsRequired) {
                        recoveryActive = false
                        streakTriggeredAtMs = 0L
                        winsSinceStreak = 0
                    }
                }
            }
        }

        if (!recoveryActive) {
            return PostLossRecoveryGuardResult(
                allowed = true,
                reason = null,
                mode = "NORMAL",
                consecutiveLosses = runningLossStreak,
                inCooldown = false,
                inRecoveryRamp = false,
                cooldownRemainingMs = 0L,
                riskMultiplier = 1.0,
                winsSinceStreak = 0,
                lastLossAtMs = lastLossAtMs,
                utcDayIndex = utcDayIndex,
                exemptedReduceOnly = false,
            )
        }

        val elapsed = if (streakTriggeredAtMs > 0L) (safeNow - streakTriggeredAtMs).coerceAtLeast(0L) else safeCooldownMs
        val inCooldown = runningLossStreak >= threshold && safeCooldownMs > 0L && elapsed < safeCooldownMs
        val remainingMs = if (inCooldown) safeCooldownMs - elapsed else 0L

        if (inCooldown) {
            return if (isReduceOnly) {
                PostLossRecoveryGuardResult(
                    allowed = true,
                    reason = null,
                    mode = "REDUCE_ONLY_EXEMPT",
                    consecutiveLosses = runningLossStreak,
                    inCooldown = true,
                    inRecoveryRamp = true,
                    cooldownRemainingMs = 0L,
                    riskMultiplier = 1.0,
                    winsSinceStreak = winsSinceStreak,
                    lastLossAtMs = lastLossAtMs,
                    utcDayIndex = utcDayIndex,
                    exemptedReduceOnly = true,
                )
            } else {
                PostLossRecoveryGuardResult(
                    allowed = false,
                    reason = "POST_LOSS_STREAK_COOLDOWN",
                    mode = "COOLDOWN",
                    consecutiveLosses = runningLossStreak,
                    inCooldown = true,
                    inRecoveryRamp = true,
                    cooldownRemainingMs = remainingMs,
                    riskMultiplier = 0.0,
                    winsSinceStreak = winsSinceStreak,
                    lastLossAtMs = lastLossAtMs,
                    utcDayIndex = utcDayIndex,
                    exemptedReduceOnly = false,
                )
            }
        }

        return PostLossRecoveryGuardResult(
            allowed = true,
            reason = null,
            mode = "RECOVERY_RAMP",
            consecutiveLosses = runningLossStreak,
            inCooldown = false,
            inRecoveryRamp = true,
            cooldownRemainingMs = 0L,
            riskMultiplier = safeMultiplier,
            winsSinceStreak = winsSinceStreak,
            lastLossAtMs = lastLossAtMs,
            utcDayIndex = utcDayIndex,
            exemptedReduceOnly = false,
        )
    }
}
