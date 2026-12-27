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
)

/**
 * Deterministic pre-trade News-Blackout (`±15m` UTC event buffer) and FX Rollover (`21:55–22:05 UTC`)
 * spread-spike exclusion guard, with reduce-only exemption so exits are never trapped.
 * Exact parity with Web `packages/llm-router/src/session-guards.ts`.
 */
internal object QuantSessionBlackoutGuard {
    const val DEFAULT_NEWS_BLACKOUT_BUFFER_MS = 15L * 60_000L
    const val FX_ROLLOVER_BLACKOUT_START_MIN = 21 * 60 + 55 // 21:55 UTC
    const val FX_ROLLOVER_BLACKOUT_END_MIN = 22 * 60 + 5    // 22:05 UTC
    private const val MS_PER_UTC_DAY = 86_400_000L
    private const val ROLLOVER_START_MS = FX_ROLLOVER_BLACKOUT_START_MIN * 60_000L
    private const val ROLLOVER_END_MS = FX_ROLLOVER_BLACKOUT_END_MIN * 60_000L

    private fun utcMsOfDay(timestampMs: Long): Long =
        ((timestampMs % MS_PER_UTC_DAY) + MS_PER_UTC_DAY) % MS_PER_UTC_DAY

    fun isInFxRolloverBlackoutWindow(timestampMs: Long): Boolean {
        if (timestampMs <= 0L) return false
        val mod = utcMsOfDay(timestampMs)
        return mod in ROLLOVER_START_MS..ROLLOVER_END_MS
    }

    fun evaluateSessionBlackoutGuard(
        symbol: String,
        nowMs: Long,
        newsEventTimestampsMs: List<Long> = emptyList(),
        blackoutBufferMs: Long = DEFAULT_NEWS_BLACKOUT_BUFFER_MS,
        isReduceOnly: Boolean = false,
    ): SessionBlackoutGuardResult {
        val assetClass = QuantRiskGuards.resolveLiquidityAssetClass(symbol)
        val safeNow = if (nowMs > 0L) nowMs else 0L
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

        if (isReduceOnly) {
            return SessionBlackoutGuardResult(
                allowed = true,
                reason = null,
                assetClass = assetClass,
                inNewsBlackout = inNewsBlackout,
                inFxRollover = inFxRollover,
                remainingBlackoutMs = 0L,
                exemptedReduceOnly = inNewsBlackout || inFxRollover,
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
            )
        }
        if (inFxRollover) {
            return SessionBlackoutGuardResult(
                allowed = false,
                reason = "FX_ROLLOVER_BLACKOUT",
                assetClass = assetClass,
                inNewsBlackout = false,
                inFxRollover = true,
                remainingBlackoutMs = rolloverRemainingMs,
                exemptedReduceOnly = false,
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
        )
    }
}
