package com.personalaibot.trading.state

import kotlin.math.abs

enum class DynamicStopMode {
    UNCHANGED,
    BREAKEVEN,
    TRAILING,
}

data class DynamicStopUpdate(
    val nextStopLoss: Double?,
    val mode: DynamicStopMode,
)

data class SpreadAndGapGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val assetClass: String,
    val spreadBps: Double?,
    val maxSpreadBps: Double,
    val openGapBps: Double?,
    val maxOpenGapBps: Double,
    val inOpenGapWindow: Boolean,
)

data class IntradayHwmThrottleResult(
    val sessionUtcDay: Long,
    val previousSessionUtcDay: Long,
    val sessionReset: Boolean,
    val effectiveIntradayHwm: Double,
    val intradayDrawdownUsd: Double,
    val dailyLimitUsd: Double,
    val throttleTriggerUsd: Double,
    val drawdownPctOfDailyLimit: Double,
    val riskMultiplier: Double,
    val effectiveRiskPerTradePct: Double,
    val mode: String,
    val throttled: Boolean,
    val locked: Boolean,
)

data class QuoteFreshnessGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val timeframe: String,
    val ageMs: Long?,
    val maxAgeMs: Long,
)

data class TimeStopExitResult(
    val shouldExit: Boolean,
    val reason: String?,
    val heldMs: Long?,
    val maxHoldMs: Long?,
    val remainingMs: Long?,
    val progressExempt: Boolean,
)

data class RegimeHysteresisStepResult(
    val confirmedRegime: String,
    val candidateRegime: String,
    val candidateStreak: Int,
    val transitioned: Boolean,
    val whipsawSuppressed: Boolean,
)

data class RegimeHysteresisSequenceResult(
    val regimes: List<String>,
    val transitionsCount: Int,
    val whipsawSuppressedCount: Int,
    val finalRegime: String?,
)

data class QuantConfluenceResult(
    val bias: String,
    val confidence: Int,
    val score: Int,
    val rsi: Double,
    val macdHist: Double,
    val atrPct: Double,
    val slPct: Double,
    val tpPct: Double,
    val notionalUsd: Double,
    val support: Double,
    val resistance: Double,
    val breakdown: String,
)

/** Pure pre-trade risk guards, carry model, and 2-bar regime hysteresis (extracted from QuantPaperEngine, Cycle 330). */
internal object QuantRiskGuards {
    const val DEFAULT_MAX_CONSECUTIVE_LOSSES = 3
    const val DEFAULT_COOLDOWN_MS = 30L * 60_000L
    const val DEFAULT_MAX_GROSS_EXPOSURE_PCT = 100.0
    const val DEFAULT_MAX_CLUSTER_EXPOSURE_PCT = 35.0
    const val DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS = 1
    const val VOL_SCALE_TRIGGER_MULTIPLIER = 2.5
    const val VOL_SCALE_MIN_FACTOR = 0.25
    const val MAX_SPREAD_BPS_CRYPTO = 25.0
    const val MAX_SPREAD_BPS_FX = 15.0
    const val MAX_SPREAD_BPS_METALS = 15.0
    const val MAX_SPREAD_BPS_EQUITY = 20.0
    const val MAX_OPEN_GAP_BPS_CRYPTO = 150.0
    const val MAX_OPEN_GAP_BPS_FX = 40.0
    const val MAX_OPEN_GAP_BPS_METALS = 80.0
    const val MAX_OPEN_GAP_BPS_EQUITY = 120.0
    const val DEFAULT_OPEN_GAP_WINDOW_MINUTES = 15.0

    /** Exact parity with Web `resolveMaxSpreadBps` (25bp crypto / 15bp FX & metals / 20bp equity). */
    fun resolveMaxSpreadBps(rawSymbol: String): Double = when (resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> MAX_SPREAD_BPS_CRYPTO
        "fx" -> MAX_SPREAD_BPS_FX
        "metals" -> MAX_SPREAD_BPS_METALS
        else -> MAX_SPREAD_BPS_EQUITY
    }

    /** Exact parity with Web `resolveMaxOpenGapBps`. */
    fun resolveMaxOpenGapBps(rawSymbol: String): Double = when (resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> MAX_OPEN_GAP_BPS_CRYPTO
        "fx" -> MAX_OPEN_GAP_BPS_FX
        "metals" -> MAX_OPEN_GAP_BPS_METALS
        else -> MAX_OPEN_GAP_BPS_EQUITY
    }

    /** Exact parity with Web `computeBidAskSpreadBps`. */
    fun computeBidAskSpreadBps(bid: Double?, ask: Double?): Double? {
        if (bid == null || ask == null || !bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask <= 0.0 || bid > ask) {
            return null
        }
        val mid = (bid + ask) / 2.0
        return ((ask - bid) / mid) * 10_000.0
    }

    /** Exact parity with Web `computeOpenGapBps`. */
    fun computeOpenGapBps(prevClose: Double?, openPrice: Double?): Double? {
        if (prevClose == null || openPrice == null || !prevClose.isFinite() || !openPrice.isFinite() || prevClose <= 0.0 || openPrice <= 0.0) {
            return null
        }
        return (abs(openPrice - prevClose) / prevClose) * 10_000.0
    }

    /** Exact `<= 1e-6` parity with Web `evaluateSpreadAndGapGuard`. */
    fun evaluateSpreadAndGapGuard(
        symbol: String,
        bid: Double? = null,
        ask: Double? = null,
        spreadBps: Double? = null,
        prevClose: Double? = null,
        openPrice: Double? = null,
        minutesSinceOpen: Double? = null,
        maxSpreadBpsOverride: Double? = null,
        maxOpenGapBpsOverride: Double? = null,
        openGapWindowMinutes: Double = DEFAULT_OPEN_GAP_WINDOW_MINUTES,
    ): SpreadAndGapGuardResult {
        val assetClass = resolveLiquidityAssetClass(symbol)
        val maxSpreadBps = if (maxSpreadBpsOverride != null && maxSpreadBpsOverride.isFinite() && maxSpreadBpsOverride > 0.0) {
            maxSpreadBpsOverride
        } else resolveMaxSpreadBps(symbol)
        val maxOpenGapBps = if (maxOpenGapBpsOverride != null && maxOpenGapBpsOverride.isFinite() && maxOpenGapBpsOverride > 0.0) {
            maxOpenGapBpsOverride
        } else resolveMaxOpenGapBps(symbol)
        val windowMin = if (openGapWindowMinutes.isFinite() && openGapWindowMinutes >= 0.0) {
            openGapWindowMinutes
        } else DEFAULT_OPEN_GAP_WINDOW_MINUTES

        val hasBidAsk = bid != null && ask != null
        val bidAskSpread = if (hasBidAsk) computeBidAskSpreadBps(bid, ask) else null
        val explicitSpread = if (spreadBps != null && spreadBps.isFinite() && spreadBps >= 0.0) spreadBps else null
        val invalidBook = hasBidAsk && bidAskSpread == null
        val invalidExplicitSpread = spreadBps != null && explicitSpread == null
        val effectiveSpread = bidAskSpread ?: explicitSpread

        val openGapBps = computeOpenGapBps(prevClose, openPrice)
        val inOpenGapWindow = openGapBps != null && (
            minutesSinceOpen == null ||
                !minutesSinceOpen.isFinite() ||
                (minutesSinceOpen >= 0.0 && minutesSinceOpen <= windowMin)
            )

        val reason: String? = when {
            invalidBook || invalidExplicitSpread -> "INVALID_QUOTE_SPREAD"
            effectiveSpread != null && effectiveSpread > maxSpreadBps + 1e-9 -> "EXCESSIVE_SPREAD_CAP"
            inOpenGapWindow && openGapBps > maxOpenGapBps + 1e-9 -> "MARKET_OPEN_GAP_WIDENING"
            else -> null
        }

        return SpreadAndGapGuardResult(
            allowed = reason == null,
            reason = reason,
            assetClass = assetClass,
            spreadBps = effectiveSpread,
            maxSpreadBps = maxSpreadBps,
            openGapBps = openGapBps,
            maxOpenGapBps = maxOpenGapBps,
            inOpenGapWindow = inOpenGapWindow,
        )
    }

    const val INTRADAY_THROTTLE_TRIGGER_RATIO = QuantSessionTimingGuards.INTRADAY_THROTTLE_TRIGGER_RATIO
    const val INTRADAY_THROTTLE_RISK_MULTIPLIER = QuantSessionTimingGuards.INTRADAY_THROTTLE_RISK_MULTIPLIER
    const val MS_PER_UTC_DAY = QuantSessionTimingGuards.MS_PER_UTC_DAY
    const val STALE_QUOTE_MAX_AGE_1M_MS = QuantSessionTimingGuards.STALE_QUOTE_MAX_AGE_1M_MS
    const val STALE_QUOTE_MAX_AGE_15M_MS = QuantSessionTimingGuards.STALE_QUOTE_MAX_AGE_15M_MS
    const val STALE_QUOTE_MAX_AGE_1H_MS = QuantSessionTimingGuards.STALE_QUOTE_MAX_AGE_1H_MS
    const val DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS = QuantSessionTimingGuards.DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS
    const val DEFAULT_MAX_HOLD_1M_MS = QuantSessionTimingGuards.DEFAULT_MAX_HOLD_1M_MS
    const val DEFAULT_MAX_HOLD_15M_MS = QuantSessionTimingGuards.DEFAULT_MAX_HOLD_15M_MS
    const val DEFAULT_MAX_HOLD_1H_MS = QuantSessionTimingGuards.DEFAULT_MAX_HOLD_1H_MS
    const val DEFAULT_MAX_HOLD_4H_MS = QuantSessionTimingGuards.DEFAULT_MAX_HOLD_4H_MS
    const val DEFAULT_MAX_HOLD_1D_MS = QuantSessionTimingGuards.DEFAULT_MAX_HOLD_1D_MS
    const val DEFAULT_REGIME_CONFIRM_BARS = QuantSessionTimingGuards.DEFAULT_REGIME_CONFIRM_BARS

    fun resolveUtcSessionDay(timestampMs: Long): Long = QuantSessionTimingGuards.resolveUtcSessionDay(timestampMs)

    fun evaluateIntradayHwmThrottle(
        equity: Double, intradayHighWaterMark: Double, dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        baseRiskPerTradePct: Double, sessionStartMs: Long, nowMs: Long,
        triggerRatio: Double = INTRADAY_THROTTLE_TRIGGER_RATIO, throttleRiskMultiplier: Double = INTRADAY_THROTTLE_RISK_MULTIPLIER,
    ): IntradayHwmThrottleResult = QuantSessionTimingGuards.evaluateIntradayHwmThrottle(
        equity, intradayHighWaterMark, dailyLossLimitUsd, baseRiskPerTradePct, sessionStartMs, nowMs, triggerRatio, throttleRiskMultiplier,
    )

    fun resolveMaxQuoteAgeMs(timeframe: String): Long = QuantSessionTimingGuards.resolveMaxQuoteAgeMs(timeframe)

    fun evaluateQuoteFreshnessGuard(
        timeframe: String, quoteTimestampMs: Long?, nowMs: Long,
        maxFutureSkewMs: Long = DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS, maxAgeMsOverride: Long? = null,
    ): QuoteFreshnessGuardResult = QuantSessionTimingGuards.evaluateQuoteFreshnessGuard(
        timeframe, quoteTimestampMs, nowMs, maxFutureSkewMs, maxAgeMsOverride,
    )

    fun resolveDefaultMaxHoldMs(timeframe: String): Long = QuantSessionTimingGuards.resolveDefaultMaxHoldMs(timeframe)

    fun evaluateTimeStopExit(
        openedAtMs: Long?, nowMs: Long, maxHoldMs: Long?, unrealizedR: Double? = null, minProgressR: Double? = null,
    ): TimeStopExitResult = QuantSessionTimingGuards.evaluateTimeStopExit(openedAtMs, nowMs, maxHoldMs, unrealizedR, minProgressR)

    fun stepRegimeHysteresis(
        confirmedRegime: String, candidateRegime: String, candidateStreak: Int, observedRegime: String,
        confirmBars: Int = DEFAULT_REGIME_CONFIRM_BARS,
    ): RegimeHysteresisStepResult = QuantSessionTimingGuards.stepRegimeHysteresis(
        confirmedRegime, candidateRegime, candidateStreak, observedRegime, confirmBars,
    )

    fun resolveRegimeSequenceWithHysteresis(
        observedRegimes: List<String>, confirmBars: Int = DEFAULT_REGIME_CONFIRM_BARS,
    ): RegimeHysteresisSequenceResult = QuantSessionTimingGuards.resolveRegimeSequenceWithHysteresis(observedRegimes, confirmBars)

    /** Exact parity with Web `resolveLiquidityAssetClass`. */
    fun resolveLiquidityAssetClass(rawSymbol: String): String = when (resolveCorrelationCluster(rawSymbol)) {
        "CRYPTO_MAJOR" -> "crypto"
        "METALS" -> "metals"
        "FX_ANTI_USD", "FX_LONG_USD" -> "fx"
        else -> "equity"
    }

    /** Exact parity with Web `resolveAssetSlippageBps` (Crypto 3bp, Metals 2.5bp, FX 1bp, Equity 2bp). */
    fun resolveAssetSlippageBps(rawSymbol: String): Double = when (resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> 3.0
        "metals" -> 2.5
        "fx" -> 1.0
        else -> 2.0
    }

    /** Exact parity with Web `resolveBaselineAtrPct`. */
    fun resolveBaselineAtrPct(rawSymbol: String): Double = when (resolveLiquidityAssetClass(rawSymbol)) {
        "crypto" -> 1.8
        "metals" -> 0.9
        "fx" -> 0.5
        else -> 1.2
    }

    private val SIDE_HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")

    /** Exact parity with Web `applySlippageToFillPrice`. */
    fun applySlippageToFillPrice(price: Double, side: String, slippageBps: Double): Double {
        if (!price.isFinite() || price <= 0.0 || !slippageBps.isFinite() || slippageBps <= 0.0) return price
        val rate = slippageBps / 10_000.0
        val cleanSide = side.replace(SIDE_HIDDEN_CHARS_RE, "").trim().lowercase()
        val isBuy = cleanSide == "buy" || cleanSide == "long"
        return if (isBuy) price * (1.0 + rate) else price * (1.0 - rate)
    }

    const val MAX_SCALED_SLIPPAGE_BPS = 50.0
    const val DEFAULT_SPREAD_SLIPPAGE_WEIGHT = 0.5
    const val DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS = 100.0

    /** Exact parity with Web `computeScaledSlippage` (delegated to `QuantCorrelationAndOrderGuards`). */
    fun computeScaledSlippage(
        symbol: String,
        price: Double? = null,
        side: String? = null,
        spreadBps: Double? = null,
        baselineSpreadBps: Double? = null,
        orderNotionalUsd: Double? = null,
        rollingBarNotionalUsd: Double? = null,
        spreadWeight: Double = DEFAULT_SPREAD_SLIPPAGE_WEIGHT,
        impactCoeffBps: Double = DEFAULT_IMPACT_SLIPPAGE_COEFF_BPS,
        maxSlippageBps: Double = MAX_SCALED_SLIPPAGE_BPS,
    ): ScaledSlippageResult = QuantCorrelationAndOrderGuards.computeScaledSlippage(
        symbol, price, side, spreadBps, baselineSpreadBps, orderNotionalUsd, rollingBarNotionalUsd,
        spreadWeight, impactCoeffBps, maxSlippageBps,
    )

    /** Exact parity with Web `computeVolatilityScaleFactor`. */
    fun computeVolatilityScaleFactor(
        atrPct: Double,
        baselineAtrPct: Double,
        triggerMultiplier: Double = VOL_SCALE_TRIGGER_MULTIPLIER,
        minScale: Double = VOL_SCALE_MIN_FACTOR,
    ): Double {
        if (!atrPct.isFinite() || !baselineAtrPct.isFinite() || !triggerMultiplier.isFinite() || !minScale.isFinite()) {
            return 1.0
        }
        if (atrPct <= 0.0 || baselineAtrPct <= 0.0 || triggerMultiplier <= 0.0) return 1.0
        val ratio = atrPct / baselineAtrPct
        if (ratio <= triggerMultiplier) return 1.0
        return (triggerMultiplier / ratio).coerceIn(minScale, 1.0)
    }

    /** Exact parity with Web `resolveCorrelationCluster`. */
    fun resolveCorrelationCluster(rawSymbol: String): String =
        QuantCorrelationAndOrderGuards.resolveCorrelationCluster(rawSymbol)

    /** Exact parity with Web `evaluatePortfolioCorrelationGuard`. */
    fun evaluatePortfolioCorrelationGuard(
        equity: Double,
        symbol: String,
        side: String,
        proposedNotionalUsd: Double,
        positions: List<PortfolioExposurePosition>,
        maxGrossExposurePct: Double = DEFAULT_MAX_GROSS_EXPOSURE_PCT,
        maxClusterExposurePct: Double = DEFAULT_MAX_CLUSTER_EXPOSURE_PCT,
        maxSameSideClusterPositions: Int = DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS,
    ): PortfolioCorrelationGuardResult = QuantCorrelationAndOrderGuards.evaluatePortfolioCorrelationGuard(
        equity, symbol, side, proposedNotionalUsd, positions,
        maxGrossExposurePct, maxClusterExposurePct, maxSameSideClusterPositions,
    )

    /** Exact parity with Web `countConsecutiveLosses` (`1e-9` breakeven stops the streak). */
    fun countConsecutiveLosses(recentNetPnlsNewestFirst: List<Double>): Int =
        QuantCorrelationAndOrderGuards.countConsecutiveLosses(recentNetPnlsNewestFirst)

    /** Exact parity with Web `evaluateCircuitBreaker`. */
    fun evaluateCircuitBreaker(
        equity: Double,
        dailyStartEquity: Double,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        consecutiveLosses: Int,
        maxConsecutiveLosses: Int = DEFAULT_MAX_CONSECUTIVE_LOSSES,
        lastLossAtMs: Long = 0L,
        nowMs: Long = 0L,
        cooldownMs: Long = DEFAULT_COOLDOWN_MS,
    ): CircuitBreakerResult = QuantCorrelationAndOrderGuards.evaluateCircuitBreaker(
        equity, dailyStartEquity, dailyLossLimitUsd, consecutiveLosses,
        maxConsecutiveLosses, lastLossAtMs, nowMs, cooldownMs,
    )

    const val DEFAULT_ORDER_RATE_LIMIT_MAX = 3
    const val DEFAULT_ORDER_RATE_WINDOW_MS = 60_000L
    const val DEFAULT_DUPLICATE_INTENT_WINDOW_MS = 15_000L
    const val DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS = 0.5

    /** Exact parity with Web `evaluateOrderRateLimitAndIdempotency`. */
    fun evaluateOrderRateLimitAndIdempotency(
        symbol: String,
        side: String,
        price: Double,
        nowMs: Long,
        recentIntents: List<OrderIntentRecord>,
        clientIntentId: String? = null,
        maxOrdersPerWindow: Int = DEFAULT_ORDER_RATE_LIMIT_MAX,
        rateWindowMs: Long = DEFAULT_ORDER_RATE_WINDOW_MS,
        dedupeWindowMs: Long = DEFAULT_DUPLICATE_INTENT_WINDOW_MS,
        priceToleranceBps: Double = DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS,
    ): OrderRateLimitResult = QuantCorrelationAndOrderGuards.evaluateOrderRateLimitAndIdempotency(
        symbol, side, price, nowMs, recentIntents, clientIntentId,
        maxOrdersPerWindow, rateWindowMs, dedupeWindowMs, priceToleranceBps,
    )

    fun evaluatePostLossRecoveryGuard(
        trades: List<ClosedTradeOutcome>,
        nowMs: Long,
        lossStreakThreshold: Int = QuantPortfolioAccounting.DEFAULT_POST_LOSS_STREAK_THRESHOLD,
        cooldownMs: Long = QuantPortfolioAccounting.DEFAULT_POST_LOSS_COOLDOWN_MS,
        recoveryRiskMultiplier: Double = QuantPortfolioAccounting.DEFAULT_RECOVERY_RISK_MULTIPLIER,
        winsToExitRecovery: Int = QuantPortfolioAccounting.DEFAULT_RECOVERY_WINS_REQUIRED,
        isReduceOnly: Boolean = false,
    ): PostLossRecoveryGuardResult = QuantPortfolioAccounting.evaluatePostLossRecoveryGuard(
        trades = trades,
        nowMs = nowMs,
        lossStreakThreshold = lossStreakThreshold,
        cooldownMs = cooldownMs,
        recoveryRiskMultiplier = recoveryRiskMultiplier,
        winsToExitRecovery = winsToExitRecovery,
        isReduceOnly = isReduceOnly,
    )

}
