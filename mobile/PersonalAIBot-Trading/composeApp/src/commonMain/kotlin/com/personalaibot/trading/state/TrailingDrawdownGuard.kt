package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max

data class TrailingDrawdownFloorResult(
    val mode: String,
    val peakEquity: Double,
    val maxFloor: Double,
    val dailyFloor: Double?,
    val activeFloor: Double,
    val lockCap: Double?,
    val floorLocked: Boolean,
    val dayResetOccurred: Boolean,
    val effectiveDailyStartEquity: Double,
    val nextSessionStartMs: Long,
    val dailyBreached: Boolean,
    val maxBreached: Boolean,
    val breached: Boolean,
    val breachReason: String?,
    val allowNewEntries: Boolean,
    val allowReduceOnly: Boolean,
    val headroomUsd: Double,
)

/**
 * Prop-firm Trailing-Equity High-Water-Mark (HWM) Floor & UTC Daily Reset Guard.
 * Supports `static-initial`, `trailing-locks-at-initial`, `trailing-realized-eod`,
 * and `trailing-intraday-unrealized`. Exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/trailing-dd-guard.ts` and upstream `prop-firm-sim`.
 */
internal object QuantTrailingDrawdownGuard {
    private const val MS_PER_UTC_DAY = 86_400_000L

    fun evaluateTrailingDrawdownFloor(
        mode: String,
        initialBalance: Double,
        maxLossAmount: Double,
        dailyLossLimitUsd: Double = 5_000.0,
        equity: Double,
        priorPeakEquity: Double? = null,
        priorMaxFloor: Double? = null,
        dailyStartEquity: Double? = null,
        priorDayCloseEquity: Double? = null,
        sessionStartMs: Long = 0L,
        nowMs: Long = 0L,
        lockOffsetAmount: Double = 0.0,
        eodLocksAtInitial: Boolean = false,
    ): TrailingDrawdownFloorResult {
        val safeInitial = if (initialBalance.isFinite() && initialBalance > 0.0) initialBalance else 0.0
        val safeMaxLoss = if (maxLossAmount.isFinite() && maxLossAmount >= 0.0) maxLossAmount else 0.0
        val safeDailyLimit = if (dailyLossLimitUsd.isFinite() && dailyLossLimitUsd > 0.0) dailyLossLimitUsd else 0.0
        val safeEquity = if (equity.isFinite()) equity else safeInitial
        val safePriorPeak = if (priorPeakEquity != null && priorPeakEquity.isFinite()) {
            max(safeInitial, priorPeakEquity)
        } else {
            safeInitial
        }
        val safeDailyStart = if (dailyStartEquity != null && dailyStartEquity.isFinite()) dailyStartEquity else safeInitial
        val safeLockOffset = if (lockOffsetAmount.isFinite()) lockOffsetAmount else 0.0
        val epsilon = safeInitial * 1e-9

        val utcDayStart = if (sessionStartMs > 0L) floor(sessionStartMs.toDouble() / MS_PER_UTC_DAY).toLong() else 0L
        val utcDayNow = if (nowMs > 0L) floor(nowMs.toDouble() / MS_PER_UTC_DAY).toLong() else 0L
        val dayResetOccurred = sessionStartMs > 0L && nowMs > 0L && utcDayNow > utcDayStart

        val effectiveDailyStartEquity = if (dayResetOccurred) {
            if (priorDayCloseEquity != null && priorDayCloseEquity.isFinite()) priorDayCloseEquity else safeEquity
        } else {
            safeDailyStart
        }
        val nextSessionStartMs = if (dayResetOccurred) utcDayNow * MS_PER_UTC_DAY else sessionStartMs

        var peakEquity = safePriorPeak
        when (mode) {
            "trailing-realized-eod" -> {
                if (dayResetOccurred && effectiveDailyStartEquity > peakEquity) {
                    peakEquity = effectiveDailyStartEquity
                }
            }
            "trailing-locks-at-initial", "trailing-intraday-unrealized" -> {
                if (safeEquity > peakEquity) {
                    peakEquity = safeEquity
                }
            }
        }

        val lockCap: Double? = when {
            mode == "trailing-locks-at-initial" -> safeInitial + safeLockOffset
            mode == "trailing-realized-eod" && eodLocksAtInitial -> safeInitial + safeLockOffset
            else -> null
        }

        val baseFloor = safeInitial - safeMaxLoss
        val candidateFloor = if (mode == "static-initial") baseFloor else peakEquity - safeMaxLoss
        val cappedFloor = if (lockCap != null && candidateFloor > lockCap) lockCap else candidateFloor
        val priorFloor = if (priorMaxFloor != null && priorMaxFloor.isFinite()) priorMaxFloor else baseFloor
        val maxFloor = max(baseFloor, max(priorFloor, cappedFloor))
        val floorLocked = lockCap != null && maxFloor >= lockCap - epsilon

        val dailyFloor = if (safeDailyLimit > 0.0) effectiveDailyStartEquity - safeDailyLimit else null
        val dailyBreached = dailyFloor != null && safeEquity <= dailyFloor + epsilon
        val maxBreached = safeEquity <= maxFloor + epsilon

        val breachReason: String? = when {
            dailyBreached && maxBreached -> if ((dailyFloor ?: Double.NEGATIVE_INFINITY) >= maxFloor) "daily-loss" else "max-loss"
            dailyBreached -> "daily-loss"
            maxBreached -> "max-loss"
            else -> null
        }

        val activeFloor = if (dailyFloor != null) max(maxFloor, dailyFloor) else maxFloor
        val breached = breachReason != null
        val headroomUsd = max(0.0, safeEquity - activeFloor)

        return TrailingDrawdownFloorResult(
            mode = mode,
            peakEquity = peakEquity,
            maxFloor = maxFloor,
            dailyFloor = dailyFloor,
            activeFloor = activeFloor,
            lockCap = lockCap,
            floorLocked = floorLocked,
            dayResetOccurred = dayResetOccurred,
            effectiveDailyStartEquity = effectiveDailyStartEquity,
            nextSessionStartMs = nextSessionStartMs,
            dailyBreached = dailyBreached,
            maxBreached = maxBreached,
            breached = breached,
            breachReason = breachReason,
            allowNewEntries = !breached,
            allowReduceOnly = true,
            headroomUsd = headroomUsd,
        )
    }
}
