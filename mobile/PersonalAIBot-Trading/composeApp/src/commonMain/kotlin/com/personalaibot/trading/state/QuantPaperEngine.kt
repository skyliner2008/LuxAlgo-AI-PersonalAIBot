package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.RiskGuardrailsConfig
import com.personalaibot.trading.model.RiskHudSnapshot
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.theme.formatPrice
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

/**
 * Pure, deterministic On-Device Quant Confluence & Paper Trading Engine.
 * Zero Android/UI/network dependencies so every quant rule, Wilder ATR(14) SL/TP bracket,
 * Prop Risk Gate check, and single-fee round-trip accounting invariant is unit-tested in `commonTest`.
 */
object QuantPaperEngine {
    const val TAKER_FEE_RATE = 0.0004
    const val DAILY_LOSS_LIMIT_USD = 5_000.0
    const val MAX_DRAWDOWN_LIMIT_USD = 10_000.0
    const val MAX_EXPOSURE_MULTIPLIER = 2.0
    const val MIN_NOTIONAL_USD = 50.0
    const val MAX_NOTIONAL_USD = 25_000.0
    const val MAX_CLOSED_LEDGER_SIZE = 50
    const val DEFAULT_MAX_CONSECUTIVE_LOSSES = 3
    const val DEFAULT_COOLDOWN_MS = 30L * 60_000L
    const val DEFAULT_MAX_GROSS_EXPOSURE_PCT = 100.0
    const val DEFAULT_MAX_CLUSTER_EXPOSURE_PCT = 35.0
    const val DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS = 1
    const val VOL_SCALE_TRIGGER_MULTIPLIER = 2.5
    const val PARTIAL_TP_FRACTION = 0.5
    const val BREAKEVEN_RUNNER_BUFFER_BPS = 8.0

    /** Exact parity with Web `computePartialTp1Level`. */
    fun computePartialTp1Level(
        side: String,
        entryPrice: Double,
        finalTpPrice: Double,
        fraction: Double = PARTIAL_TP_FRACTION,
    ): Double {
        if (!entryPrice.isFinite() || !finalTpPrice.isFinite() || entryPrice <= 0.0 || finalTpPrice <= 0.0) {
            return finalTpPrice
        }
        val f = if (fraction.isFinite()) fraction.coerceIn(0.05, 0.95) else PARTIAL_TP_FRACTION
        val raw = entryPrice + (finalTpPrice - entryPrice) * f
        val isLong = side.equals("long", ignoreCase = true) || side.equals("buy", ignoreCase = true)
        return if (isLong) minOf(finalTpPrice, raw) else maxOf(finalTpPrice, raw)
    }

    /** Exact parity with Web `computeBreakevenRunnerStop` (`+8bp` fee-covered buffer). */
    fun computeBreakevenRunnerStop(
        side: String,
        entryPrice: Double,
        feeBufferBps: Double = BREAKEVEN_RUNNER_BUFFER_BPS,
    ): Double {
        if (!entryPrice.isFinite() || entryPrice <= 0.0) return entryPrice
        val bps = if (feeBufferBps.isFinite() && feeBufferBps >= 0.0) feeBufferBps else BREAKEVEN_RUNNER_BUFFER_BPS
        val mult = bps / 10_000.0
        val isLong = side.equals("long", ignoreCase = true) || side.equals("buy", ignoreCase = true)
        return if (isLong) entryPrice * (1.0 + mult) else entryPrice * (1.0 - mult)
    }

    /** Exact parity with Web `splitQuantityForPartialTp` (8dp rounded, zero rounding dust). */
    fun splitQuantityForPartialTp(
        quantity: Double,
        fraction: Double = PARTIAL_TP_FRACTION,
    ): Pair<Double, Double> {
        if (!quantity.isFinite() || quantity <= 0.0) return 0.0 to 0.0
        val f = if (fraction.isFinite()) fraction.coerceIn(0.05, 0.95) else PARTIAL_TP_FRACTION
        val tp1Qty = kotlin.math.round(quantity * f * 1e8) / 1e8
        val runnerQty = kotlin.math.round((quantity - tp1Qty) * 1e8) / 1e8
        return tp1Qty to runnerQty
    }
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
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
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
            riskHud = computeRiskHud(nextEquity, hwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName),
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
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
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

    fun sanitizeGuardrails(raw: RiskGuardrailsConfig): RiskGuardrailsConfig {
        val daily = if (raw.maxDailyLossUsd.isFinite()) raw.maxDailyLossUsd.coerceIn(100.0, 50_000.0) else DAILY_LOSS_LIMIT_USD
        val maxPos = if (raw.maxPositionNotionalUsd.isFinite()) raw.maxPositionNotionalUsd.coerceIn(MIN_NOTIONAL_USD, 100_000.0) else MAX_NOTIONAL_USD
        val riskPct = if (raw.riskPerTradePct.isFinite()) raw.riskPerTradePct.coerceIn(0.1, 5.0) else 0.75
        return RiskGuardrailsConfig(
            maxDailyLossUsd = daily,
            maxPositionNotionalUsd = maxPos,
            riskPerTradePct = riskPct,
            killSwitchArmed = raw.killSwitchArmed,
        )
    }

    fun computeRiskHud(
        equity: Double,
        highWaterMark: Double,
        dailyStartEquity: Double,
        existingRuleName: String = "Prop 100K (5% Daily / 10% Max)",
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
    ): RiskHudSnapshot {
        val safeDailyLimit = if (dailyLossLimitUsd.isFinite() && dailyLossLimitUsd > 0.0) dailyLossLimitUsd else DAILY_LOSS_LIMIT_USD
        val dailyLoss = (dailyStartEquity - equity).coerceAtLeast(0.0)
        val maxDd = (highWaterMark - equity).coerceAtLeast(0.0)
        val dailyHeadroom = (safeDailyLimit - dailyLoss).coerceAtLeast(0.0)
        val maxHeadroom = (MAX_DRAWDOWN_LIMIT_USD - maxDd).coerceAtLeast(0.0)
        val breached = when {
            dailyLoss >= safeDailyLimit -> "DAILY_LOSS_LIMIT"
            maxDd >= MAX_DRAWDOWN_LIMIT_USD -> "MAX_DRAWDOWN_LIMIT"
            else -> null
        }
        return RiskHudSnapshot(
            ruleName = existingRuleName,
            currentEquity = equity,
            dailyHeadroom = dailyHeadroom,
            maxHeadroom = maxHeadroom,
            dailyLossPctUsed = ((dailyLoss / safeDailyLimit) * 100.0).coerceIn(0.0, 100.0),
            maxLossPctUsed = ((maxDd / MAX_DRAWDOWN_LIMIT_USD) * 100.0).coerceIn(0.0, 100.0),
            breached = breached,
        )
    }

    /**
     * 5-Factor Quantitative Confluence Engine:
     * 1) EMA(20/50) Trend Structure (±28)
     * 2) RSI(14) Momentum & Extremes (±20 / mean-reversion dampener)
     * 3) Canonical Vela MACD(12,26,9) Histogram (±16)
     * 4) TradingView Scanner Technical Rating (±20)
     * 5) SMC 40-Bar Key Level / BOS Proximity (±10)
     * Plus Wilder ATR(14) volatility-adjusted 2:1 R:R SL/TP and 0.75% risk-based position sizing.
     */
    fun efficiencyRatio(closes: List<Double>, period: Int = 20): Double? {
        if (closes.size < period + 1 || period < 1) return null
        val start = closes.size - 1 - period
        val end = closes.size - 1
        val netMove = abs(closes[end] - closes[start])
        var path = 0.0
        for (i in start + 1..end) {
            path += abs(closes[i] - closes[i - 1])
        }
        return if (!path.isFinite() || path <= 1e-12) 0.0 else (netMove / path).coerceIn(0.0, 1.0)
    }

    /** Exact parity with Web `computeHtfBiasFromEmas`. */
    fun computeHtfBiasFromEmas(price: Double?, emaFast: Double?, emaSlow: Double?): String? {
        if (price == null || emaFast == null || emaSlow == null) return null
        if (!price.isFinite() || !emaFast.isFinite() || !emaSlow.isFinite()) return null
        if (price <= 0.0 || emaFast <= 0.0 || emaSlow <= 0.0) return null
        return when {
            price > emaFast && emaFast > emaSlow -> "long"
            price < emaFast && emaFast < emaSlow -> "short"
            else -> "neutral"
        }
    }

    fun computeHtfBiasFromBars(htfBars: List<MarketBar>, fastPeriod: Int = 9, slowPeriod: Int = 20): String? {
        if (htfBars.size < slowPeriod) return null
        val closes = htfBars.map { it.close }
        val fast = IndicatorMath.ema(closes, fastPeriod).lastOrNull()
        val slow = IndicatorMath.ema(closes, slowPeriod).lastOrNull()
        return computeHtfBiasFromEmas(closes.lastOrNull(), fast, slow)
    }

    /** Aggregates consecutive LTF bars by `factor` to derive a higher-timeframe bias without extra network calls. */
    fun deriveHtfBiasFromLtfBars(bars: List<MarketBar>, factor: Int = 4): String? {
        if (factor < 2 || bars.size < factor * 20) return null
        val synthetic = bars.chunked(factor).map { chunk ->
            MarketBar(
                time = chunk.last().time,
                open = chunk.first().open,
                high = chunk.maxOf { it.high },
                low = chunk.minOf { it.low },
                close = chunk.last().close,
                volume = chunk.sumOf { it.volume },
            )
        }
        return computeHtfBiasFromBars(synthetic, 9, 20)
    }

    /**
     * Dynamic ATR-based breakeven & trailing-stop ratchet (exact parity with Web `computeDynamicStopUpdate`).
     * - Once favorable move >= `breakevenTriggerAtr * atrValue`, locks fee-covered breakeven (`feeBufferPct`).
     * - Once favorable move >= `trailTriggerAtr * atrValue`, trails `trailDistanceAtr * atrValue` behind `currentPrice`.
     * - Strictly monotonic: stops NEVER loosen or cross `currentPrice`.
     */
    fun computeDynamicStopUpdate(
        side: String,
        entryPrice: Double,
        currentPrice: Double,
        currentStopLoss: Double?,
        atrValue: Double,
        feeBufferPct: Double = 0.0008,
        breakevenTriggerAtr: Double = 1.0,
        trailTriggerAtr: Double = 1.5,
        trailDistanceAtr: Double = 1.2,
    ): DynamicStopUpdate {
        if (
            currentStopLoss == null ||
            !currentStopLoss.isFinite() ||
            !entryPrice.isFinite() ||
            !currentPrice.isFinite() ||
            !atrValue.isFinite() ||
            entryPrice <= 0.0 ||
            currentPrice <= 0.0 ||
            atrValue <= 0.0
        ) {
            return DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
        }
        val isLong = side.equals("long", ignoreCase = true)
        val move = if (isLong) currentPrice - entryPrice else entryPrice - currentPrice
        val beStop = if (isLong) entryPrice * (1.0 + feeBufferPct) else entryPrice * (1.0 - feeBufferPct)

        val candidate: Double
        val mode: DynamicStopMode
        when {
            move >= trailTriggerAtr * atrValue -> {
                val trailCandidate = if (isLong) {
                    currentPrice - trailDistanceAtr * atrValue
                } else {
                    currentPrice + trailDistanceAtr * atrValue
                }
                candidate = if (isLong) maxOf(beStop, trailCandidate) else minOf(beStop, trailCandidate)
                mode = DynamicStopMode.TRAILING
            }
            move >= breakevenTriggerAtr * atrValue -> {
                candidate = beStop
                mode = DynamicStopMode.BREAKEVEN
            }
            else -> return DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
        }

        val improved = if (isLong) {
            candidate > currentStopLoss + 1e-12 && candidate < currentPrice - 1e-12
        } else {
            candidate < currentStopLoss - 1e-12 && candidate > currentPrice + 1e-12
        }
        return if (improved) DynamicStopUpdate(candidate, mode)
        else DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
    }

    fun computeConfluence(
        bars: List<MarketBar>,
        activePrice: Double,
        ema20Series: List<Double?>,
        ema50Series: List<Double?>,
        tvRating: String,
        tvRsi: Double?,
        equity: Double,
        riskPerTradePct: Double = 0.75,
        maxPositionNotionalUsd: Double = 20_000.0,
        enableRegimeFilter: Boolean = true,
        htfBias: String? = null,
        symbol: String = "",
        applyVolatilityScaling: Boolean = false,
    ): QuantConfluenceResult {
        val price = activePrice.coerceAtLeast(0.0001)
        val closes = bars.map { it.close }
        val rsi = tvRsi ?: IndicatorMath.rsi(closes, 14).lastOrNull() ?: SeedMarketData.computeRsi14(bars) ?: 50.0
        val ema20 = ema20Series.lastOrNull() ?: IndicatorMath.ema(closes, 20).lastOrNull() ?: price
        val ema50 = ema50Series.lastOrNull() ?: IndicatorMath.ema(closes, 50).lastOrNull() ?: price
        val (sup, res) = SeedMarketData.computeSupportResistance(bars, 40)

        // Canonical Vela MACD(12,26,9) histogram
        val (_, _, macdHistSeries) = IndicatorMath.macd(closes, 12, 26, 9)
        val macdHist = macdHistSeries.lastOrNull() ?: 0.0

        // Canonical Wilder ATR(14) for dynamic volatility-adjusted SL & TP (disciplined 2:1 R:R)
        val wilderAtr = IndicatorMath.atr(bars, 14).lastOrNull()
        val atr14 = wilderAtr ?: run {
            val trs = mutableListOf<Double>()
            for (i in 1 until bars.size) {
                val h = bars[i].high
                val l = bars[i].low
                val pc = bars[i - 1].close
                trs += maxOf(h - l, abs(h - pc), abs(l - pc))
            }
            if (trs.isNotEmpty()) trs.takeLast(14).average() else price * 0.01
        }
        val atrPct = ((atr14 / price) * 100.0).coerceIn(0.25, 4.0)
        val slPct = (atrPct * 1.5).coerceIn(0.5, 2.8)
        val tpPct = (slPct * 2.0).coerceIn(1.0, 5.6)

        // Risk-based position sizing: configured risk% / SL%, capped at min(25% equity, maxPositionNotionalUsd), $50 increments
        val safeEquity = equity.coerceAtLeast(1_000.0)
        val safeRiskPct = if (riskPerTradePct.isFinite()) riskPerTradePct.coerceIn(0.1, 5.0) else 0.75
        val safeMaxPos = if (maxPositionNotionalUsd.isFinite()) maxPositionNotionalUsd.coerceIn(500.0, 100_000.0) else 20_000.0
        val riskBudget = safeEquity * (safeRiskPct / 100.0)
        val volScale = if (applyVolatilityScaling) {
            computeVolatilityScaleFactor(atrPct = atrPct, baselineAtrPct = resolveBaselineAtrPct(symbol))
        } else 1.0
        val rawNotional = (riskBudget / (slPct / 100.0)) * volScale
        val maxCap = minOf(safeEquity * 0.25, safeMaxPos).coerceAtLeast(500.0)
        val steppedNotional = (rawNotional.coerceIn(500.0, maxCap) / 50.0).toInt() * 50.0

        var score = 0
        // 1. Trend Structure (±28)
        if (price > ema20 && ema20 > ema50) score += 28
        else if (price < ema20 && ema20 < ema50) score -= 28
        else if (price > ema20) score += 12
        else if (price < ema20) score -= 12

        // 2. RSI(14) Momentum (±20)
        when {
            rsi in 52.0..70.0 -> score += 20
            rsi in 30.0..48.0 -> score -= 20
            rsi > 74.0 -> score -= 8
            rsi < 26.0 -> score += 8
        }

        // 3. MACD Histogram (±16)
        if (macdHist > 0.0) score += 16 else if (macdHist < 0.0) score -= 16

        // 4. TradingView Live TA (±20)
        when (tvRating.uppercase()) {
            "STRONG_BUY" -> score += 20
            "BUY" -> score += 12
            "SELL" -> score -= 12
            "STRONG_SELL" -> score -= 20
        }

        // 5. SMC Key Level / BOS Proximity (±10)
        val range = (res - sup).coerceAtLeast(price * 0.002)
        val posInRange = ((price - sup) / range).coerceIn(0.0, 1.0)
        if (posInRange >= 0.85 && price > ema20) score += 10
        else if (posInRange <= 0.15 && price < ema20) score -= 10

        // ADX(14) + Kaufman Efficiency Ratio(20/28) regime/chop filter prevents noisy whipsaw flips
        val adx14 = if (bars.size >= 28) IndicatorMath.adx(bars, 14, 14).first.lastOrNull() else null
        val er20 = if (bars.size >= 28) efficiencyRatio(closes, 20) else null
        val er28 = if (bars.size >= 29) efficiencyRatio(closes, 28) else null
        val effectiveEr = if (er20 != null && er28 != null) minOf(er20, er28) else er20
        // Catch both low-ADX dead chop AND wide mean-reverting swings where dual-horizon ER(20/28) collapses (<0.18)
        val isChoppyRange = enableRegimeFilter && bars.size >= 28 && effectiveEr != null && (
            (adx14 != null && adx14 < 18.0 && effectiveEr < 0.25) || effectiveEr < 0.18
        )
        val isVolSpike = enableRegimeFilter && bars.size >= 28 && atrPct >= 2.8 && effectiveEr != null && effectiveEr < 0.28

        // HTF alignment weighting: opposed penalty ALWAYS applies; lagging HTF bonus must NEVER override chop/spike suppression!
        var htfAdjustedScore = score.coerceIn(-100, 100)
        var htfTag = ""
        val cleanHtf = htfBias?.lowercase()
        if (enableRegimeFilter && (cleanHtf == "long" || cleanHtf == "short") && htfAdjustedScore != 0) {
            val ltfLong = htfAdjustedScore > 0
            val aligned = (ltfLong && cleanHtf == "long") || (!ltfLong && cleanHtf == "short")
            if (aligned) {
                if (!isChoppyRange && !isVolSpike) {
                    htfAdjustedScore = (htfAdjustedScore + if (ltfLong) 12 else -12).coerceIn(-100, 100)
                    htfTag = " · HTF+"
                }
            } else {
                htfAdjustedScore = (htfAdjustedScore + if (ltfLong) -22 else 22).coerceIn(-100, 100)
                htfTag = " · HTF-"
            }
        }
        val rawClampedScore = htfAdjustedScore
        val regimeFactor = when {
            isVolSpike -> 0.50
            isChoppyRange -> 0.45
            else -> 1.0
        }
        val clampedScore = (rawClampedScore * regimeFactor).toInt().coerceIn(-100, 100)
        val entryThreshold = if (isChoppyRange || isVolSpike) 38 else 22
        val bias = when {
            clampedScore >= entryThreshold -> "long"
            clampedScore <= -entryThreshold -> "short"
            else -> "neutral"
        }
        val confidence = when (bias) {
            "neutral" -> (42 + abs(clampedScore) / 2).coerceIn(42, 54)
            else -> (55 + (abs(clampedScore) * 0.38).toInt()).coerceIn(60, 92)
        }
        val regimeTag = when {
            isVolSpike -> " · SPIKE"
            isChoppyRange -> " · CHOP"
            else -> ""
        }
        val breakdown =
            "Score ${if (clampedScore >= 0) "+$clampedScore" else "$clampedScore"}/100 · RSI ${formatPrice(rsi, 1)} · ATR ${formatPrice(atrPct, 2)}% · TV $tvRating$htfTag$regimeTag"
        return QuantConfluenceResult(
            bias = bias,
            confidence = confidence,
            score = clampedScore,
            rsi = rsi,
            macdHist = macdHist,
            atrPct = atrPct,
            slPct = slPct,
            tpPct = tpPct,
            notionalUsd = steppedNotional.coerceAtLeast(500.0),
            support = sup,
            resistance = res,
            breakdown = breakdown,
        )
    }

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
        maxPositionNotionalUsd: Double = MAX_NOTIONAL_USD,
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
        openedAtMs: Long = 0L,
        enforceConsecutiveLossBreaker: Boolean = false,
        maxConsecutiveLosses: Int = DEFAULT_MAX_CONSECUTIVE_LOSSES,
        consecutiveLossCooldownMs: Long = DEFAULT_COOLDOWN_MS,
        enforceCorrelationGuard: Boolean = false,
        maxGrossExposurePct: Double = DEFAULT_MAX_GROSS_EXPOSURE_PCT,
        maxClusterExposurePct: Double = DEFAULT_MAX_CLUSTER_EXPOSURE_PCT,
        maxSameSideClusterPositions: Int = DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS,
        enableLiquiditySlippage: Boolean = false,
        bid: Double? = null,
        ask: Double? = null,
        spreadBps: Double? = null,
        prevClose: Double? = null,
        openPrice: Double? = null,
        minutesSinceOpen: Double? = null,
        quoteTimestampMs: Long? = null,
        timeframe: String? = null,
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
            val qf = evaluateQuoteFreshnessGuard(timeframe = timeframe, quoteTimestampMs = quoteTimestampMs, nowMs = openedAtMs)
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
            val sg = evaluateSpreadAndGapGuard(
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
            val consec = countConsecutiveLosses(closed.map { it.netPnlUsd })
            val lastLossMs = closed.firstOrNull { it.netPnlUsd < -1e-9 }?.closedAtMs ?: 0L
            val cb = evaluateCircuitBreaker(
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
                        "BLOCKED: Consecutive-loss cooldown (${consec} losses)"
                    },
                )
            }
        }
        val safeMaxPos = if (maxPositionNotionalUsd.isFinite()) maxPositionNotionalUsd.coerceIn(MIN_NOTIONAL_USD, 100_000.0) else MAX_NOTIONAL_USD
        if (notionalUsd.isFinite() && notionalUsd > safeMaxPos) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio,
                rejectCode = "MAX_POSITION_NOTIONAL",
                rejectReason = "BLOCKED: Order $${formatPrice(notionalUsd, 0)} exceeds max position cap $${formatPrice(safeMaxPos, 0)}",
            )
        }
        val cleanNotional = (if (notionalUsd.isFinite()) notionalUsd else MIN_NOTIONAL_USD).coerceIn(MIN_NOTIONAL_USD, safeMaxPos)
        val effectiveSlPct = (slPct ?: 1.5).coerceAtLeast(0.1)
        val estRiskUsd = cleanNotional * (effectiveSlPct / 100.0)
        val effectiveHud = computeRiskHud(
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
        val totalExposure = portfolio.positions.sumOf { it.marketValue }
        if (totalExposure + cleanNotional > portfolio.equity * MAX_EXPOSURE_MULTIPLIER) {
            return OrderSubmitOutcome(
                accepted = false,
                state = portfolio,
                rejectCode = "MAX_EXPOSURE",
                rejectReason = "BLOCKED: Total open exposure exceeds 2x equity cap",
            )
        }
        if (enforceCorrelationGuard) {
            val sideStr = if (action.equals("buy", ignoreCase = true)) "long" else "short"
            val cg = evaluatePortfolioCorrelationGuard(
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
        val safePrice = if (enableLiquiditySlippage) {
            applySlippageToFillPrice(rawPrice, action, resolveAssetSlippageBps(displaySymbol))
        } else rawPrice
        val qty = cleanNotional / safePrice
        val entryFee = cleanNotional * TAKER_FEE_RATE
        val isBuy = action.equals("buy", ignoreCase = true)
        val tp = tpPct?.let { if (isBuy) safePrice * (1.0 + it / 100.0) else safePrice * (1.0 - it / 100.0) }
        val sl = slPct?.let { if (isBuy) safePrice * (1.0 - it / 100.0) else safePrice * (1.0 + it / 100.0) }

        val pos = PositionItem(
            id = positionId,
            symbol = displaySymbol,
            side = if (isBuy) "long" else "short",
            quantity = qty,
            marketValue = cleanNotional,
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
            riskHud = computeRiskHud(nextEquity, nextHwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
        )
        return OrderSubmitOutcome(
            accepted = true,
            state = nextState,
            createdPosition = pos,
            entryFeeUsd = entryFee,
        )
    }

    fun markToMarket(
        portfolio: PaperPortfolioState,
        priceBySymbolUpper: Map<String, Double>,
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
        trailingAtrBySymbolUpper: Map<String, Double> = emptyMap(),
        enablePartialTp1Runner: Boolean = false,
        partialScaledIds: Set<String> = emptySet(),
        maxHoldMs: Long? = null,
        nowMs: Long? = null,
        timeStopMinProgressR: Double? = null,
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
        val triggered = mutableListOf<Pair<String, String>>()
        val updated = portfolio.positions.map { p ->
            val symUpper = p.symbol.uppercase()
            val px = priceBySymbolUpper[symUpper] ?: p.currentPrice
            val atrForSym = trailingAtrBySymbolUpper[symUpper]
            var effectiveStop = if (atrForSym != null && atrForSym > 0.0) {
                computeDynamicStopUpdate(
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
                val tp1 = computePartialTp1Level(p.side, p.averageEntryPrice, p.takeProfit, PARTIAL_TP_FRACTION)
                val hitTp1 = if (p.side == "long") px >= tp1 else px <= tp1
                if (hitTp1) {
                    val (tp1Qty, runnerQty) = splitQuantityForPartialTp(activeQty, PARTIAL_TP_FRACTION)
                    if (tp1Qty > 1e-8 && runnerQty > 1e-8) {
                        val tp1Diff = if (p.side == "long") px - p.averageEntryPrice else p.averageEntryPrice - px
                        val tp1Gross = tp1Diff * tp1Qty
                        val entryFee1 = (tp1Qty * p.averageEntryPrice) * TAKER_FEE_RATE
                        val exitFee1 = (tp1Qty * px) * TAKER_FEE_RATE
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
                        val beStop = computeBreakevenRunnerStop(p.side, p.averageEntryPrice, BREAKEVEN_RUNNER_BUFFER_BPS)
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
                triggered.add(p.id to if (p.id in scaledOutIds || p.id in partialScaledIds) "BE STOP HIT" else "SL HIT")
            } else if (maxHoldMs != null && nowMs != null) {
                val riskPerUnit = effectiveStop?.let { abs(p.averageEntryPrice - it) }?.takeIf { it.isFinite() && it > 1e-9 }
                val unrealizedR = riskPerUnit?.let { diff / it }
                val timeStop = evaluateTimeStopExit(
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
            riskHud = computeRiskHud(eq, hwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
        )
        return MarkToMarketOutcome(nextState, triggered, scaledOutIds)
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
        dailyLossLimitUsd: Double = DAILY_LOSS_LIMIT_USD,
    ): ClosePositionOutcome {
        val pos = portfolio.positions.find { it.id == posId }
            ?: return ClosePositionOutcome(closed = false, state = portfolio)

        val entryNotional = pos.quantity * pos.averageEntryPrice
        val entryFee = entryNotional * TAKER_FEE_RATE
        val exitFee = (pos.quantity * pos.currentPrice) * TAKER_FEE_RATE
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
        val nextLedger = (listOf(record) + portfolio.journal.recentClosedTrades).take(MAX_CLOSED_LEDGER_SIZE)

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
            riskHud = computeRiskHud(nextEquity, nextHwm, portfolio.dailyStartEquity, portfolio.riskHud.ruleName, dailyLossLimitUsd),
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
