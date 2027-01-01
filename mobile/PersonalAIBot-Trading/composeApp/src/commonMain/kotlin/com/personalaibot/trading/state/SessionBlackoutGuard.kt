package com.personalaibot.trading.state

import kotlin.math.abs

data class SessionBlackoutGuardResult(
    val allowed: Boolean,
    val reason: String?,
    val assetClass: String,
    val inNewsBlackout: Boolean,
    val inFxRollover: Boolean,
    val remainingBlackoutMs: Long,
    val exemptedReduceOnly: Boolean,
    val inFridayPreClose: Boolean = false,
)

data class DailyActivityLockResult(
    val allowed: Boolean,
    val reason: String?,
    val tradesToday: Int,
    val maxDailyTrades: Int,
    val remainingTrades: Int,
    val dailyReturnPct: Double,
    val profitTargetPct: Double?,
    val utcDayIndex: Long,
    val exemptedReduceOnly: Boolean,
)

/**
 * Deterministic pre-trade News-Blackout (`±15m` UTC event buffer), FX Rollover (`21:55–22:05 UTC`),
 * Friday pre-close weekend-gap guard (`20:45–22:00 UTC` for FX/Metals/Equities, exempting 24/7 crypto),
 * daily max-trades cap (`12`/UTC day), and daily profit-target lockout (`+3%` optional equity lock),
 * with reduce-only exemption so exits are never trapped.
 * Exact parity with Web `packages/llm-router/src/session-guards.ts`.
 */
internal object QuantSessionBlackoutGuard {
    const val DEFAULT_NEWS_BLACKOUT_BUFFER_MS = 15L * 60_000L
    const val DEFAULT_MAX_DAILY_TRADES = 12
    const val DEFAULT_DAILY_PROFIT_TARGET_PCT = 3.0
    const val FX_ROLLOVER_BLACKOUT_START_MIN = 21 * 60 + 55 // 21:55 UTC
    const val FX_ROLLOVER_BLACKOUT_END_MIN = 22 * 60 + 5    // 22:05 UTC
    const val FRIDAY_PRE_CLOSE_START_MIN = 20 * 60 + 45     // 20:45 UTC Friday
    const val FRIDAY_PRE_CLOSE_END_MIN = 22 * 60            // 22:00 UTC Friday
    private const val MS_PER_UTC_DAY = 86_400_000L
    private const val MAX_EPOCH_MS = 8_640_000_000_000_000L
    private const val ROLLOVER_START_MS = FX_ROLLOVER_BLACKOUT_START_MIN * 60_000L
    private const val ROLLOVER_END_MS = FX_ROLLOVER_BLACKOUT_END_MIN * 60_000L
    private const val FRIDAY_PRE_CLOSE_START_MS = FRIDAY_PRE_CLOSE_START_MIN * 60_000L
    private const val FRIDAY_PRE_CLOSE_END_MS = FRIDAY_PRE_CLOSE_END_MIN * 60_000L

    private fun utcMsOfDay(timestampMs: Long): Long =
        ((timestampMs % MS_PER_UTC_DAY) + MS_PER_UTC_DAY) % MS_PER_UTC_DAY

    fun isInFxRolloverBlackoutWindow(timestampMs: Long): Boolean {
        if (timestampMs <= 0L || timestampMs > MAX_EPOCH_MS) return false
        val mod = utcMsOfDay(timestampMs)
        return mod in ROLLOVER_START_MS..ROLLOVER_END_MS
    }

    /** Pure epoch UTC Friday `[20:45:00.000, 22:00:00.000]` check (1970-01-01 = Thu/4; Fri = 5). */
    fun isInFridayPreCloseWindow(timestampMs: Long): Boolean {
        if (timestampMs <= 0L || timestampMs > MAX_EPOCH_MS) return false
        val utcDay = QuantRiskGuards.resolveUtcSessionDay(timestampMs)
        val dow = ((utcDay % 7L) + 11L) % 7L
        if (dow != 5L) return false
        val mod = utcMsOfDay(timestampMs)
        return mod in FRIDAY_PRE_CLOSE_START_MS..FRIDAY_PRE_CLOSE_END_MS
    }

    fun evaluateSessionBlackoutGuard(
        symbol: String,
        nowMs: Long,
        newsEventTimestampsMs: List<Long> = emptyList(),
        blackoutBufferMs: Long = DEFAULT_NEWS_BLACKOUT_BUFFER_MS,
        isReduceOnly: Boolean = false,
    ): SessionBlackoutGuardResult {
        val assetClass = QuantRiskGuards.resolveLiquidityAssetClass(symbol)
        val safeNow = if (nowMs in 1L..MAX_EPOCH_MS) nowMs else 0L
        val safeBuffer = blackoutBufferMs.coerceAtLeast(0L)

        var inNewsBlackout = false
        var newsRemainingMs = 0L
        if (safeNow > 0L) {
            for (evtMs in newsEventTimestampsMs) {
                if (evtMs <= 0L) continue
                if (abs(safeNow - evtMs) <= safeBuffer) {
                    inNewsBlackout = true
                    val rem = (evtMs + safeBuffer - safeNow).coerceAtLeast(0L)
                    if (rem > newsRemainingMs) newsRemainingMs = rem
                }
            }
        }

        val inFxRollover = assetClass == "fx" && isInFxRolloverBlackoutWindow(safeNow)
        val rolloverRemainingMs = if (inFxRollover) (ROLLOVER_END_MS - utcMsOfDay(safeNow)).coerceAtLeast(0L) else 0L
        val inFridayPreClose = assetClass != "crypto" && isInFridayPreCloseWindow(safeNow)
        val fridayRemainingMs = if (inFridayPreClose) (FRIDAY_PRE_CLOSE_END_MS - utcMsOfDay(safeNow)).coerceAtLeast(0L) else 0L

        if (isReduceOnly) {
            return SessionBlackoutGuardResult(
                allowed = true,
                reason = null,
                assetClass = assetClass,
                inNewsBlackout = inNewsBlackout,
                inFxRollover = inFxRollover,
                remainingBlackoutMs = 0L,
                exemptedReduceOnly = inNewsBlackout || inFxRollover || inFridayPreClose,
                inFridayPreClose = inFridayPreClose,
            )
        }
        if (inNewsBlackout) {
            return SessionBlackoutGuardResult(
                allowed = false,
                reason = "NEWS_BLACKOUT_WINDOW",
                assetClass = assetClass,
                inNewsBlackout = true,
                inFxRollover = inFxRollover,
                remainingBlackoutMs = newsRemainingMs,
                exemptedReduceOnly = false,
                inFridayPreClose = inFridayPreClose,
            )
        }
        // Check FX rollover before Friday pre-close so Friday 21:55–22:00Z FX reports the longer 22:05Z unlock.
        if (inFxRollover) {
            return SessionBlackoutGuardResult(
                allowed = false,
                reason = "FX_ROLLOVER_BLACKOUT",
                assetClass = assetClass,
                inNewsBlackout = false,
                inFxRollover = true,
                remainingBlackoutMs = rolloverRemainingMs,
                exemptedReduceOnly = false,
                inFridayPreClose = inFridayPreClose,
            )
        }
        if (inFridayPreClose) {
            return SessionBlackoutGuardResult(
                allowed = false,
                reason = "FRIDAY_WEEKEND_GAP_GUARD",
                assetClass = assetClass,
                inNewsBlackout = false,
                inFxRollover = false,
                remainingBlackoutMs = fridayRemainingMs,
                exemptedReduceOnly = false,
                inFridayPreClose = true,
            )
        }
        return SessionBlackoutGuardResult(
            allowed = true,
            reason = null,
            assetClass = assetClass,
            inNewsBlackout = false,
            inFxRollover = false,
            remainingBlackoutMs = 0L,
            exemptedReduceOnly = false,
            inFridayPreClose = false,
        )
    }

    fun evaluateDailyTradeCapAndProfitLock(
        equity: Double,
        dailyStartEquity: Double,
        dailyTradeTimestampsMs: List<Long>,
        nowMs: Long,
        maxDailyTrades: Int = DEFAULT_MAX_DAILY_TRADES,
        profitTargetPct: Double? = DEFAULT_DAILY_PROFIT_TARGET_PCT,
        isReduceOnly: Boolean = false,
    ): DailyActivityLockResult {
        val safeMaxTrades = if (maxDailyTrades >= 1) maxDailyTrades else DEFAULT_MAX_DAILY_TRADES
        val safeTargetPct = when {
            profitTargetPct == null -> null
            profitTargetPct.isFinite() && profitTargetPct > 0.0 -> profitTargetPct
            else -> null
        }
        val utcDayIndex = QuantRiskGuards.resolveUtcSessionDay(nowMs)
        var tradesToday = 0
        for (ts in dailyTradeTimestampsMs) {
            if (ts in 1L..MAX_EPOCH_MS && QuantRiskGuards.resolveUtcSessionDay(ts) == utcDayIndex) {
                tradesToday += 1
            }
        }
        val remainingTrades = (safeMaxTrades - tradesToday).coerceAtLeast(0)
        val dailyReturnPct = if (equity.isFinite() && dailyStartEquity.isFinite() && dailyStartEquity > 0.0) {
            ((equity - dailyStartEquity) / dailyStartEquity) * 100.0
        } else {
            0.0
        }
        val profitLocked = safeTargetPct != null && dailyReturnPct + 1e-9 >= safeTargetPct
        val capReached = tradesToday >= safeMaxTrades

        if (isReduceOnly) {
            return DailyActivityLockResult(
                allowed = true,
                reason = null,
                tradesToday = tradesToday,
                maxDailyTrades = safeMaxTrades,
                remainingTrades = remainingTrades,
                dailyReturnPct = dailyReturnPct,
                profitTargetPct = safeTargetPct,
                utcDayIndex = utcDayIndex,
                exemptedReduceOnly = profitLocked || capReached,
            )
        }
        if (profitLocked) {
            return DailyActivityLockResult(
                allowed = false,
                reason = "DAILY_PROFIT_TARGET_LOCKED",
                tradesToday = tradesToday,
                maxDailyTrades = safeMaxTrades,
                remainingTrades = remainingTrades,
                dailyReturnPct = dailyReturnPct,
                profitTargetPct = safeTargetPct,
                utcDayIndex = utcDayIndex,
                exemptedReduceOnly = false,
            )
        }
        if (capReached) {
            return DailyActivityLockResult(
                allowed = false,
                reason = "DAILY_MAX_TRADES_REACHED",
                tradesToday = tradesToday,
                maxDailyTrades = safeMaxTrades,
                remainingTrades = remainingTrades,
                dailyReturnPct = dailyReturnPct,
                profitTargetPct = safeTargetPct,
                utcDayIndex = utcDayIndex,
                exemptedReduceOnly = false,
            )
        }
        return DailyActivityLockResult(
            allowed = true,
            reason = null,
            tradesToday = tradesToday,
            maxDailyTrades = safeMaxTrades,
            remainingTrades = remainingTrades,
            dailyReturnPct = dailyReturnPct,
            profitTargetPct = safeTargetPct,
            utcDayIndex = utcDayIndex,
            exemptedReduceOnly = false,
        )
    }
}
