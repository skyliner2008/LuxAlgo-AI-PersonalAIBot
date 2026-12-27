package com.personalaibot.trading.state

import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.RiskHudSnapshot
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

data class CircuitBreakerResult(
    val blocked: Boolean,
    val reason: String?,
    val cooldownRemainingMs: Long,
)

data class OrderIntentRecord(
    val symbol: String,
    val side: String,
    val price: Double,
    val timestampMs: Long,
    val clientIntentId: String? = null,
)

data class OrderRateLimitResult(
    val allowed: Boolean,
    val reason: String?,
    val normalizedSymbol: String,
    val symbolOrdersInWindow: Int,
    val retryAfterMs: Long,
)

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

data class PortfolioExposurePosition(
    val symbol: String,
    val side: String,
    val notionalUsd: Double,
)

data class PortfolioCorrelationGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val targetCluster: String,
    val currentGrossExposureUsd: Double,
    val projectedGrossExposureUsd: Double,
    val maxGrossExposureUsd: Double,
    val currentClusterExposureUsd: Double,
    val projectedClusterExposureUsd: Double,
    val maxClusterExposureUsd: Double,
    val sameSideClusterPositions: Int,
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
)

data class ClosePositionOutcome(
    val closed: Boolean,
    val state: PaperPortfolioState,
    val closedPosition: PositionItem? = null,
    val realizedNetPnlUsd: Double = 0.0,
    val exitFeeUsd: Double = 0.0,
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

    const val INTRADAY_THROTTLE_TRIGGER_RATIO = 0.5
    const val INTRADAY_THROTTLE_RISK_MULTIPLIER = 0.5
    const val MS_PER_UTC_DAY = 86_400_000L

    /** Exact KMP-pure parity with Web `resolveUtcSessionDay`. */
    fun resolveUtcSessionDay(timestampMs: Long): Long {
        val q = timestampMs / MS_PER_UTC_DAY
        val r = timestampMs % MS_PER_UTC_DAY
        return if (r < 0L) q - 1L else q
    }

    /** Exact `<= 1e-6` parity with Web `evaluateIntradayHwmThrottle`. */
    fun evaluateIntradayHwmThrottle(
        equity: Double,
        intradayHighWaterMark: Double,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        baseRiskPerTradePct: Double,
        sessionStartMs: Long,
        nowMs: Long,
        triggerRatio: Double = INTRADAY_THROTTLE_TRIGGER_RATIO,
        throttleRiskMultiplier: Double = INTRADAY_THROTTLE_RISK_MULTIPLIER,
    ): IntradayHwmThrottleResult {
        val safeEquity = if (equity.isFinite()) maxOf(0.0, equity) else 0.0
        val safePrevHwm = if (intradayHighWaterMark.isFinite()) maxOf(0.0, intradayHighWaterMark) else safeEquity
        val safeDailyLimit = if (dailyLossLimitUsd.isFinite() && dailyLossLimitUsd > 0.0) dailyLossLimitUsd else 0.0
        val safeBaseRiskPct = if (baseRiskPerTradePct.isFinite() && baseRiskPerTradePct > 0.0) baseRiskPerTradePct else 0.0
        val safeTriggerRatio = if (triggerRatio.isFinite() && triggerRatio > 0.0 && triggerRatio <= 1.0) {
            triggerRatio
        } else INTRADAY_THROTTLE_TRIGGER_RATIO
        val safeThrottleMult = if (throttleRiskMultiplier.isFinite() && throttleRiskMultiplier in 0.0..1.0) {
            throttleRiskMultiplier
        } else INTRADAY_THROTTLE_RISK_MULTIPLIER

        val sessionUtcDay = resolveUtcSessionDay(nowMs)
        val previousSessionUtcDay = resolveUtcSessionDay(sessionStartMs)
        val sessionReset = sessionUtcDay > previousSessionUtcDay
        val throttleTriggerUsd = safeDailyLimit * safeTriggerRatio

        if (sessionReset) {
            return IntradayHwmThrottleResult(
                sessionUtcDay = sessionUtcDay,
                previousSessionUtcDay = previousSessionUtcDay,
                sessionReset = true,
                effectiveIntradayHwm = safeEquity,
                intradayDrawdownUsd = 0.0,
                dailyLimitUsd = safeDailyLimit,
                throttleTriggerUsd = throttleTriggerUsd,
                drawdownPctOfDailyLimit = 0.0,
                riskMultiplier = 1.0,
                effectiveRiskPerTradePct = safeBaseRiskPct,
                mode = "normal",
                throttled = false,
                locked = false,
            )
        }

        val effectiveIntradayHwm = maxOf(safeEquity, safePrevHwm)
        val intradayDrawdownUsd = maxOf(0.0, effectiveIntradayHwm - safeEquity)
        val drawdownPctOfDailyLimit = if (safeDailyLimit > 0.0) (intradayDrawdownUsd / safeDailyLimit) * 100.0 else 0.0

        val mode: String
        val riskMultiplier: Double
        when {
            safeDailyLimit > 0.0 && intradayDrawdownUsd >= safeDailyLimit - 1e-9 -> {
                mode = "locked"
                riskMultiplier = 0.0
            }
            safeDailyLimit > 0.0 && intradayDrawdownUsd >= throttleTriggerUsd - 1e-9 -> {
                mode = "throttled"
                riskMultiplier = safeThrottleMult
            }
            else -> {
                mode = "normal"
                riskMultiplier = 1.0
            }
        }

        return IntradayHwmThrottleResult(
            sessionUtcDay = sessionUtcDay,
            previousSessionUtcDay = previousSessionUtcDay,
            sessionReset = false,
            effectiveIntradayHwm = effectiveIntradayHwm,
            intradayDrawdownUsd = intradayDrawdownUsd,
            dailyLimitUsd = safeDailyLimit,
            throttleTriggerUsd = throttleTriggerUsd,
            drawdownPctOfDailyLimit = drawdownPctOfDailyLimit,
            riskMultiplier = riskMultiplier,
            effectiveRiskPerTradePct = safeBaseRiskPct * riskMultiplier,
            mode = mode,
            throttled = mode != "normal",
            locked = mode == "locked",
        )
    }

    const val STALE_QUOTE_MAX_AGE_1M_MS = 90_000L
    const val STALE_QUOTE_MAX_AGE_15M_MS = 300_000L
    const val STALE_QUOTE_MAX_AGE_1H_MS = 900_000L
    const val DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS = 30_000L

    /** Exact parity with Web `resolveMaxQuoteAgeMs` (`1m->90s`, `15m->5m`, `1h->15m`). */
    fun resolveMaxQuoteAgeMs(timeframe: String): Long = when (timeframe.trim().lowercase()) {
        "1m" -> STALE_QUOTE_MAX_AGE_1M_MS
        "3m" -> 180_000L
        "5m" -> 210_000L
        "15m" -> STALE_QUOTE_MAX_AGE_15M_MS
        "30m" -> 600_000L
        "1h", "60m" -> STALE_QUOTE_MAX_AGE_1H_MS
        "2h", "120m" -> 1_800_000L
        "4h", "240m" -> 3_600_000L
        "1d", "d" -> 14_400_000L
        "1w", "w" -> 86_400_000L
        else -> STALE_QUOTE_MAX_AGE_15M_MS
    }

    /** Exact parity with Web `evaluateQuoteFreshnessGuard`. */
    fun evaluateQuoteFreshnessGuard(
        timeframe: String,
        quoteTimestampMs: Long?,
        nowMs: Long,
        maxFutureSkewMs: Long = DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS,
        maxAgeMsOverride: Long? = null,
    ): QuoteFreshnessGuardResult {
        val tf = timeframe.trim().lowercase()
        val maxAgeMs = if (maxAgeMsOverride != null && maxAgeMsOverride > 0L) maxAgeMsOverride else resolveMaxQuoteAgeMs(tf)
        val skewCap = if (maxFutureSkewMs >= 0L) maxFutureSkewMs else DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS

        if (quoteTimestampMs == null || quoteTimestampMs <= 0L || nowMs <= 0L) {
            return QuoteFreshnessGuardResult(false, "MISSING_QUOTE_TIMESTAMP", tf, null, maxAgeMs)
        }
        val ageMs = nowMs - quoteTimestampMs
        if (ageMs < -skewCap) {
            return QuoteFreshnessGuardResult(false, "FUTURE_QUOTE_CLOCK_SKEW", tf, ageMs, maxAgeMs)
        }
        if (ageMs > maxAgeMs) {
            return QuoteFreshnessGuardResult(false, "STALE_QUOTE_REJECTED", tf, ageMs, maxAgeMs)
        }
        return QuoteFreshnessGuardResult(true, null, tf, ageMs, maxAgeMs)
    }

    const val DEFAULT_MAX_HOLD_1M_MS = 1_800_000L
    const val DEFAULT_MAX_HOLD_15M_MS = 14_400_000L
    const val DEFAULT_MAX_HOLD_1H_MS = 86_400_000L
    const val DEFAULT_MAX_HOLD_4H_MS = 345_600_000L
    const val DEFAULT_MAX_HOLD_1D_MS = 1_209_600_000L

    /** Exact parity with Web `resolveDefaultMaxHoldMs` (`1m->30m`, `15m->4h`, `1h->24h`, `4h->96h`, `1d->14d`). */
    fun resolveDefaultMaxHoldMs(timeframe: String): Long = when (timeframe.trim().lowercase()) {
        "1m" -> DEFAULT_MAX_HOLD_1M_MS
        "3m" -> 3_600_000L
        "5m" -> 5_400_000L
        "15m" -> DEFAULT_MAX_HOLD_15M_MS
        "30m" -> 28_800_000L
        "1h", "60m" -> DEFAULT_MAX_HOLD_1H_MS
        "2h", "120m" -> 172_800_000L
        "4h", "240m" -> DEFAULT_MAX_HOLD_4H_MS
        "1d", "d" -> DEFAULT_MAX_HOLD_1D_MS
        "1w", "w" -> 5_184_000_000L
        else -> DEFAULT_MAX_HOLD_15M_MS
    }

    /** Opt-in deterministic max-hold-time / time-stop exit rule (exact parity with Web `evaluateTimeStopExit`). */
    fun evaluateTimeStopExit(
        openedAtMs: Long?,
        nowMs: Long,
        maxHoldMs: Long?,
        unrealizedR: Double? = null,
        minProgressR: Double? = null,
    ): TimeStopExitResult {
        if (maxHoldMs == null || maxHoldMs <= 0L) {
            return TimeStopExitResult(false, null, null, null, null, false)
        }
        if (openedAtMs == null || openedAtMs <= 0L || nowMs <= 0L) {
            return TimeStopExitResult(false, null, null, maxHoldMs, null, false)
        }
        val heldMs = (nowMs - openedAtMs).coerceAtLeast(0L)
        val remainingMs = (maxHoldMs - heldMs).coerceAtLeast(0L)
        if (heldMs < maxHoldMs) {
            return TimeStopExitResult(false, null, heldMs, maxHoldMs, remainingMs, false)
        }
        if (
            minProgressR != null && minProgressR.isFinite() &&
            unrealizedR != null && unrealizedR.isFinite() &&
            unrealizedR >= minProgressR - 1e-9
        ) {
            return TimeStopExitResult(false, null, heldMs, maxHoldMs, 0L, true)
        }
        return TimeStopExitResult(true, "TIME_STOP_EXPIRED", heldMs, maxHoldMs, 0L, false)
    }

    /** Exact parity with Web `resolveLiquidityAssetClass`. */
    fun resolveLiquidityAssetClass(rawSymbol: String): String = when (resolveCorrelationCluster(rawSymbol)) {
        "CRYPTO_MAJOR" -> "crypto"
        "METALS" -> "metals"
        "FX_ANTI_USD", "FX_LONG_USD" -> "fx"
        else -> "equity"
    }

    const val CRYPTO_FUNDING_INTERVAL_MS = 28_800_000L
    const val CRYPTO_FUNDING_BPS_PER_INTERVAL = 1.0
    const val FX_ROLLOVER_UTC_HOUR = 22
    const val FX_SWAP_BPS_PER_NIGHT = 0.6
    const val METALS_SWAP_BPS_PER_NIGHT = 0.8
    private const val CARRY_ROLLOVER_OFFSET_MS = FX_ROLLOVER_UTC_HOUR * 3_600_000L

    private fun floorDivLong(a: Long, b: Long): Long {
        val q = a / b
        val r = a % b
        return if (r != 0L && (a xor b) < 0L) q - 1L else q
    }

    /** Exact parity with Web `resolveCarryAssetClass`. */
    fun resolveCarryAssetClass(rawSymbol: String): String = resolveLiquidityAssetClass(rawSymbol)

    /** Counts 8h UTC funding boundaries (`00:00`, `08:00`, `16:00 UTC`) strictly in `(fromMs, toMs]`. */
    fun countCryptoFundingEvents(fromMs: Long, toMs: Long): Long {
        if (toMs <= fromMs) return 0L
        return maxOf(0L, floorDivLong(toMs, CRYPTO_FUNDING_INTERVAL_MS) - floorDivLong(fromMs, CRYPTO_FUNDING_INTERVAL_MS))
    }

    /** Counts `22:00 UTC` rollover nights strictly in `(fromMs, toMs]` with `3x` triple-Wednesday swap in O(1). */
    fun countOvernightRolloverUnits(fromMs: Long, toMs: Long): Long {
        if (toMs <= fromMs) return 0L
        val startDay = floorDivLong(fromMs - CARRY_ROLLOVER_OFFSET_MS, MS_PER_UTC_DAY) + 1L
        val endDay = floorDivLong(toMs - CARRY_ROLLOVER_OFFSET_MS, MS_PER_UTC_DAY)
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

    /** Opt-in portfolio carry accrual keeping exact `equity == cash + unrealizedPnl` reconciliation. */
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

    const val DEFAULT_REGIME_CONFIRM_BARS = 2

    /**
     * Deterministic 2-bar regime-transition hysteresis (exact parity with Web `stepRegimeHysteresis`).
     * Emergency `volatility_spike` enters immediately (1 bar); exiting requires `confirmBars` calm bars.
     */
    fun stepRegimeHysteresis(
        confirmedRegime: String,
        candidateRegime: String,
        candidateStreak: Int,
        observedRegime: String,
        confirmBars: Int = DEFAULT_REGIME_CONFIRM_BARS,
    ): RegimeHysteresisStepResult {
        val requiredBars = confirmBars.coerceAtLeast(1)
        if (observedRegime == confirmedRegime) {
            return RegimeHysteresisStepResult(confirmedRegime, observedRegime, 0, false, false)
        }
        if (observedRegime == "volatility_spike") {
            return RegimeHysteresisStepResult("volatility_spike", "volatility_spike", 0, true, false)
        }
        val prevStreak = candidateStreak.coerceAtLeast(0)
        val nextStreak = if (observedRegime == candidateRegime) prevStreak + 1 else 1
        return if (nextStreak >= requiredBars) {
            RegimeHysteresisStepResult(observedRegime, observedRegime, 0, true, false)
        } else {
            RegimeHysteresisStepResult(confirmedRegime, observedRegime, nextStreak, false, true)
        }
    }

    /** Exact parity with Web `resolveRegimeSequenceWithHysteresis`. */
    fun resolveRegimeSequenceWithHysteresis(
        observedRegimes: List<String>,
        confirmBars: Int = DEFAULT_REGIME_CONFIRM_BARS,
    ): RegimeHysteresisSequenceResult {
        if (observedRegimes.isEmpty()) {
            return RegimeHysteresisSequenceResult(emptyList(), 0, 0, null)
        }
        var confirmed = observedRegimes[0]
        var candidate = confirmed
        var streak = 0
        var transitions = 0
        var suppressed = 0
        val out = mutableListOf(confirmed)
        for (i in 1 until observedRegimes.size) {
            val step = stepRegimeHysteresis(confirmed, candidate, streak, observedRegimes[i], confirmBars)
            confirmed = step.confirmedRegime
            candidate = step.candidateRegime
            streak = step.candidateStreak
            if (step.transitioned) transitions += 1
            if (step.whipsawSuppressed) suppressed += 1
            out += confirmed
        }
        return RegimeHysteresisSequenceResult(out, transitions, suppressed, confirmed)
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

    /** Exact parity with Web `applySlippageToFillPrice`. */
    fun applySlippageToFillPrice(price: Double, side: String, slippageBps: Double): Double {
        if (!price.isFinite() || price <= 0.0 || !slippageBps.isFinite() || slippageBps <= 0.0) return price
        val rate = slippageBps / 10_000.0
        val isBuy = side.equals("buy", ignoreCase = true) || side.equals("long", ignoreCase = true)
        return if (isBuy) price * (1.0 + rate) else price * (1.0 - rate)
    }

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

    private val CLUSTER_FX_ANTI_USD = setOf("EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "EURUSDT", "GBPUSDT")
    private val CLUSTER_FX_LONG_USD = setOf("USDJPY", "USDCHF", "USDCAD", "USDTHB", "USDSGD", "USDCNH")
    private val CLUSTER_CRYPTO_MAJOR = setOf(
        "BTC", "ETH", "SOL", "BNB", "AVAX", "ADA", "XRP", "DOGE", "MATIC", "POL",
        "DOT", "LINK", "LTC", "BCH", "SUI", "TON", "ARB", "OP", "NEAR", "TRX",
    )
    private val CLUSTER_METALS = setOf(
        "XAU", "XAG", "GOLD", "SILVER", "XPT", "XPD", "GLD", "SLV", "GC", "GC1", "SI", "SI1",
    )
    private val CLUSTER_US_TECH_MEGA = setOf(
        "NVDA", "AMD", "AVGO", "TSM", "SMCI", "INTC", "MU", "QCOM", "ARM",
        "AAPL", "MSFT", "GOOG", "GOOGL", "META", "AMZN", "TSLA", "NFLX",
        "QQQ", "TQQQ", "SOXL", "XLK", "SMH",
    )
    private val CLUSTER_US_INDEX = setOf(
        "SPY", "SPX", "SP500", "ES", "ES1", "IVV", "VOO", "DIA", "DJI", "IWM", "RUT", "NQ", "NQ1", "VTI",
    )
    private val CLUSTER_ENERGY = setOf(
        "WTI", "USO", "CL", "CL1", "USOIL", "UKOIL", "BRENT", "XOM", "CVX", "XLE", "NG", "UNG",
    )
    private val CLUSTER_THAI_SET = setOf(
        "PTT", "PTTEP", "PTTGC", "AOT", "DELTA", "ADVANC", "KBANK", "SCB", "BBL",
        "CPALL", "GULF", "BDMS", "SCC", "SET", "SET50", "TDEX",
    )
    private val QUOTE_SUFFIXES = listOf("USDT", "USDC", "BUSD", "PERP", "USD")
    private val BK_SUFFIX_REGEX = Regex("\\.(BK|BKK)$")
    private val SYMBOL_SEP_REGEX = Regex("[/\\-_!\\s]")

    /** Exact parity with Web `resolveCorrelationCluster`. */
    fun resolveCorrelationCluster(rawSymbol: String): String {
        val trimmed = rawSymbol.trim().uppercase()
        if (trimmed.isEmpty()) return ""
        val isThaiSet = trimmed.startsWith("SET:") || trimmed.endsWith(".BK") || trimmed.endsWith(".BKK")
        val colonIdx = trimmed.lastIndexOf(':')
        val afterColon = if (colonIdx >= 0) trimmed.substring(colonIdx + 1) else trimmed
        val noBk = afterColon.replace(BK_SUFFIX_REGEX, "")
        val compact = noBk.replace(SYMBOL_SEP_REGEX, "")

        if (compact in CLUSTER_FX_ANTI_USD) return "FX_ANTI_USD"
        if (compact in CLUSTER_FX_LONG_USD) return "FX_LONG_USD"
        if (isThaiSet) return "THAI_SET"

        var base = compact
        for (suffix in QUOTE_SUFFIXES) {
            if (base.endsWith(suffix) && base.length - suffix.length >= 2) {
                base = base.substring(0, base.length - suffix.length)
                break
            }
        }
        return when {
            base in CLUSTER_CRYPTO_MAJOR -> "CRYPTO_MAJOR"
            base in CLUSTER_METALS -> "METALS"
            base in CLUSTER_US_TECH_MEGA -> "US_TECH_MEGA"
            base in CLUSTER_US_INDEX -> "US_INDEX"
            base in CLUSTER_ENERGY -> "ENERGY"
            base in CLUSTER_THAI_SET -> "THAI_SET"
            else -> base
        }
    }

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
    ): PortfolioCorrelationGuardResult {
        val safeEquity = if (equity.isFinite() && equity > 0.0) equity else 0.0
        val cleanProposed = if (proposedNotionalUsd.isFinite() && proposedNotionalUsd > 0.0) proposedNotionalUsd else 0.0
        val cleanSide = side.lowercase()
        val targetCluster = resolveCorrelationCluster(symbol)
        val maxGrossExposureUsd = if (maxGrossExposurePct.isFinite() && maxGrossExposurePct > 0.0) {
            safeEquity * (maxGrossExposurePct / 100.0)
        } else Double.POSITIVE_INFINITY
        val maxClusterExposureUsd = if (maxClusterExposurePct.isFinite() && maxClusterExposurePct > 0.0) {
            safeEquity * (maxClusterExposurePct / 100.0)
        } else Double.POSITIVE_INFINITY

        var currentGrossExposureUsd = 0.0
        var currentClusterExposureUsd = 0.0
        var sameSideClusterPositions = 0
        for (pos in positions) {
            if (!pos.notionalUsd.isFinite() || abs(pos.notionalUsd) <= 1e-6) continue
            val absNotional = abs(pos.notionalUsd)
            currentGrossExposureUsd += absNotional
            if (targetCluster.isNotEmpty() &&
                resolveCorrelationCluster(pos.symbol) == targetCluster &&
                pos.side.equals(cleanSide, ignoreCase = true)
            ) {
                sameSideClusterPositions += 1
                currentClusterExposureUsd += absNotional
            }
        }

        val projectedGrossExposureUsd = currentGrossExposureUsd + cleanProposed
        val projectedClusterExposureUsd = currentClusterExposureUsd + cleanProposed

        val reason = if (cleanProposed > 0.0) {
            when {
                maxGrossExposureUsd.isFinite() && projectedGrossExposureUsd > maxGrossExposureUsd + 1e-6 -> "PORTFOLIO_GROSS_EXPOSURE_CAP"
                maxClusterExposureUsd.isFinite() && projectedClusterExposureUsd > maxClusterExposureUsd + 1e-6 -> "CORRELATED_EXPOSURE_CAP"
                maxSameSideClusterPositions > 0 && sameSideClusterPositions >= maxSameSideClusterPositions -> "CORRELATED_CLUSTER_CONFLICT"
                else -> null
            }
        } else null

        return PortfolioCorrelationGuardResult(
            allowed = reason == null,
            reason = reason,
            targetCluster = targetCluster,
            currentGrossExposureUsd = currentGrossExposureUsd,
            projectedGrossExposureUsd = projectedGrossExposureUsd,
            maxGrossExposureUsd = maxGrossExposureUsd,
            currentClusterExposureUsd = currentClusterExposureUsd,
            projectedClusterExposureUsd = projectedClusterExposureUsd,
            maxClusterExposureUsd = maxClusterExposureUsd,
            sameSideClusterPositions = sameSideClusterPositions,
        )
    }

    /** Exact parity with Web `countConsecutiveLosses` (`1e-9` breakeven stops the streak). */
    fun countConsecutiveLosses(recentNetPnlsNewestFirst: List<Double>): Int {
        var streak = 0
        for (pnl in recentNetPnlsNewestFirst) {
            if (!pnl.isFinite()) continue
            if (pnl < -1e-9) streak += 1
            else break
        }
        return streak
    }

    /** Exact parity with Web `evaluateCircuitBreaker` (daily loss priority + consecutive-loss cooldown). */
    fun evaluateCircuitBreaker(
        equity: Double,
        dailyStartEquity: Double,
        dailyLossLimitUsd: Double = QuantPaperEngine.DAILY_LOSS_LIMIT_USD,
        consecutiveLosses: Int,
        maxConsecutiveLosses: Int = DEFAULT_MAX_CONSECUTIVE_LOSSES,
        lastLossAtMs: Long = 0L,
        nowMs: Long = 0L,
        cooldownMs: Long = DEFAULT_COOLDOWN_MS,
    ): CircuitBreakerResult {
        val dailyLoss = (dailyStartEquity - equity).coerceAtLeast(0.0)
        if (dailyLossLimitUsd.isFinite() && dailyLossLimitUsd > 0.0 && dailyLoss >= dailyLossLimitUsd) {
            return CircuitBreakerResult(blocked = true, reason = "DAILY_LOSS_LIMIT", cooldownRemainingMs = 0L)
        }
        if (maxConsecutiveLosses > 0 && consecutiveLosses >= maxConsecutiveLosses) {
            if (lastLossAtMs > 0L && cooldownMs > 0L) {
                val elapsed = (nowMs - lastLossAtMs).coerceAtLeast(0L)
                if (elapsed < cooldownMs) {
                    return CircuitBreakerResult(
                        blocked = true,
                        reason = "CONSECUTIVE_LOSS_COOLDOWN",
                        cooldownRemainingMs = cooldownMs - elapsed,
                    )
                }
                return CircuitBreakerResult(blocked = false, reason = null, cooldownRemainingMs = 0L)
            }
            return CircuitBreakerResult(
                blocked = true,
                reason = "CONSECUTIVE_LOSS_COOLDOWN",
                cooldownRemainingMs = cooldownMs.coerceAtLeast(0L),
            )
        }
        return CircuitBreakerResult(blocked = false, reason = null, cooldownRemainingMs = 0L)
    }

    const val DEFAULT_ORDER_RATE_LIMIT_MAX = 3
    const val DEFAULT_ORDER_RATE_WINDOW_MS = 60_000L
    const val DEFAULT_DUPLICATE_INTENT_WINDOW_MS = 15_000L
    const val DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS = 0.5

    private fun normalizeIntentSymbol(raw: String): String {
        val trimmed = raw.trim().uppercase()
        val colonIdx = trimmed.lastIndexOf(':')
        val bare = if (colonIdx >= 0) trimmed.substring(colonIdx + 1) else trimmed
        return bare.replace(SYMBOL_SEP_REGEX, "")
    }

    private fun normalizeIntentSide(raw: String): String = when (raw.trim().lowercase()) {
        "buy", "long" -> "buy"
        "sell", "short" -> "sell"
        else -> raw.trim().lowercase()
    }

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
    ): OrderRateLimitResult {
        val normSym = normalizeIntentSymbol(symbol)
        val normSide = normalizeIntentSide(side)
        val safeMax = maxOrdersPerWindow.coerceAtLeast(1)
        val safeRateWin = rateWindowMs.coerceAtLeast(1L)
        val safeDedupeWin = dedupeWindowMs.coerceAtLeast(1L)
        val safeTolRatio = if (priceToleranceBps.isFinite() && priceToleranceBps >= 0.0) {
            priceToleranceBps / 10_000.0
        } else {
            DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS / 10_000.0
        }
        val cleanIntentId = clientIntentId?.trim().orEmpty()

        var symbolOrdersInWindow = 0
        var oldestSymTs = Long.MAX_VALUE

        for (rec in recentIntents) {
            if (rec.timestampMs > nowMs) continue
            val elapsed = nowMs - rec.timestampMs
            val recId = rec.clientIntentId?.trim().orEmpty()
            if (cleanIntentId.isNotEmpty() && recId.isNotEmpty() && cleanIntentId == recId && elapsed < safeDedupeWin) {
                return OrderRateLimitResult(
                    allowed = false,
                    reason = "DUPLICATE_CLIENT_INTENT_ID",
                    normalizedSymbol = normSym,
                    symbolOrdersInWindow = symbolOrdersInWindow,
                    retryAfterMs = (safeDedupeWin - elapsed).coerceAtLeast(0L),
                )
            }
            if (normalizeIntentSymbol(rec.symbol) != normSym) continue
            if (elapsed < safeDedupeWin && normalizeIntentSide(rec.side) == normSide && rec.price.isFinite() && price.isFinite() && price > 0.0) {
                val relDiff = abs(rec.price - price) / maxOf(1e-9, abs(price))
                if (relDiff <= safeTolRatio + 1e-12) {
                    return OrderRateLimitResult(
                        allowed = false,
                        reason = "DUPLICATE_ORDER_INTENT",
                        normalizedSymbol = normSym,
                        symbolOrdersInWindow = symbolOrdersInWindow,
                        retryAfterMs = (safeDedupeWin - elapsed).coerceAtLeast(0L),
                    )
                }
            }
            if (elapsed < safeRateWin) {
                symbolOrdersInWindow += 1
                if (rec.timestampMs < oldestSymTs) oldestSymTs = rec.timestampMs
            }
        }

        if (symbolOrdersInWindow >= safeMax) {
            val retryMs = if (oldestSymTs < Long.MAX_VALUE) (oldestSymTs + safeRateWin - nowMs).coerceAtLeast(0L) else safeRateWin
            return OrderRateLimitResult(
                allowed = false,
                reason = "ORDER_RATE_LIMIT_EXCEEDED",
                normalizedSymbol = normSym,
                symbolOrdersInWindow = symbolOrdersInWindow,
                retryAfterMs = retryMs,
            )
        }
        return OrderRateLimitResult(
            allowed = true,
            reason = null,
            normalizedSymbol = normSym,
            symbolOrdersInWindow = symbolOrdersInWindow,
            retryAfterMs = 0L,
        )
    }

    const val DEFAULT_POST_LOSS_STREAK_THRESHOLD = 3
    const val DEFAULT_POST_LOSS_COOLDOWN_MS = 30L * 60_000L
    const val DEFAULT_RECOVERY_RISK_MULTIPLIER = 0.5
    const val DEFAULT_RECOVERY_WINS_REQUIRED = 1
    private const val RECOVERY_BREAKEVEN_EPS = 1e-9

    /** Exact <= 1e-6 parity with Web `evaluatePostLossRecoveryGuard`. */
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
        val utcDayIndex = resolveUtcSessionDay(safeNow)

        val todayTrades = trades
            .filter {
                it.closedAtMs > 0L &&
                    it.closedAtMs <= safeNow &&
                    it.netPnlUsd.isFinite() &&
                    resolveUtcSessionDay(it.closedAtMs) == utcDayIndex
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
