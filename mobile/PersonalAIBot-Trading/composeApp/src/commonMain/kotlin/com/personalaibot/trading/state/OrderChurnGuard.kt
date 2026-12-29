package com.personalaibot.trading.state

import kotlin.math.max
import kotlin.math.min

data class OrderChurnEntry(
    val symbol: String,
    val timestampMs: Double,
    val isExit: Boolean = false,
)

data class OrderChurnInput(
    val symbol: String,
    val nowMs: Double,
    val recentEntries: List<OrderChurnEntry>,
    val windowMs: Double = QuantOrderChurnGuard.DEFAULT_WINDOW_MS,
    val taperCount: Int = QuantOrderChurnGuard.DEFAULT_TAPER_COUNT,
    val blockCount: Int = QuantOrderChurnGuard.DEFAULT_BLOCK_COUNT,
    val taperScale: Double = QuantOrderChurnGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class OrderChurnResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val recentEntryCount: Int,
    val retryAfterMs: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Symbol-Churn & Overtrading-Frequency Guard.
 * Pure UTC epoch arithmetic (zero platform date/TZ APIs) — exact `<= 1e-6` parity
 * with Web `packages/llm-router/src/order-churn-guard.ts`.
 */
internal object QuantOrderChurnGuard {
    const val DEFAULT_WINDOW_MS = 3_600_000.0
    const val DEFAULT_TAPER_COUNT = 4
    const val DEFAULT_BLOCK_COUNT = 6
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluateOrderChurnGuard(input: OrderChurnInput): OrderChurnResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return OrderChurnResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                recentEntryCount = 0,
                retryAfterMs = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val normSymbol = input.symbol.trim().uppercase()
        if (
            normSymbol.isEmpty() ||
            !input.nowMs.isFinite() ||
            !input.windowMs.isFinite() ||
            input.nowMs < 0.0 ||
            input.windowMs <= 0.0 ||
            input.taperCount <= 0 ||
            input.blockCount < input.taperCount
        ) {
            return OrderChurnResult(
                allowed = false,
                band = "INVALID_CHURN_INPUT",
                reason = "INVALID_CHURN_PARAMS",
                recentEntryCount = 0,
                retryAfterMs = 0.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val windowStartMs = input.nowMs - input.windowMs
        val matchingTimestamps = mutableListOf<Double>()

        for (entry in input.recentEntries) {
            if (!entry.timestampMs.isFinite() || entry.timestampMs < 0.0) {
                return OrderChurnResult(
                    allowed = false,
                    band = "INVALID_CHURN_INPUT",
                    reason = "INVALID_CHURN_PARAMS",
                    recentEntryCount = 0,
                    retryAfterMs = 0.0,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
            if (entry.isExit) continue
            if (entry.symbol.trim().uppercase() != normSymbol) continue
            if (entry.timestampMs >= windowStartMs && entry.timestampMs <= input.nowMs) {
                matchingTimestamps.add(entry.timestampMs)
            }
        }

        val count = matchingTimestamps.size
        if (count >= input.blockCount) {
            matchingTimestamps.sort()
            val oldestBlockingTs = matchingTimestamps[count - input.blockCount]
            val retryAfterMs = max(0.0, oldestBlockingTs + input.windowMs - input.nowMs)
            return OrderChurnResult(
                allowed = false,
                band = "CHURN_RATE_BLOCKED",
                reason = "CHURN_RATE_BLOCKED",
                recentEntryCount = count,
                retryAfterMs = retryAfterMs,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (count >= input.taperCount) {
            return OrderChurnResult(
                allowed = true,
                band = "CHURN_TAPER_HALF",
                reason = "CHURN_FREQUENCY_TAPER",
                recentEntryCount = count,
                retryAfterMs = 0.0,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return OrderChurnResult(
            allowed = true,
            band = "CLEAR_FREQUENCY",
            reason = null,
            recentEntryCount = count,
            retryAfterMs = 0.0,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
