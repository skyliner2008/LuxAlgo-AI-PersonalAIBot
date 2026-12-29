package com.personalaibot.trading.state

/**
 * Intraday HWM throttle, quote-freshness, time-stop exit, and 2-bar regime hysteresis
 * extracted from [QuantRiskGuards] in Wave 92 Cycle 524 to keep risk modules under 440 lines.
 */
internal object QuantSessionTimingGuards {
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
}
