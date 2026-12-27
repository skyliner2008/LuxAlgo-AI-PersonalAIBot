package com.personalaibot.trading.network

/**
 * Pure KMP per-provider circuit breaker for live market feeds (`BINANCE`, `YAHOO`, `TRADINGVIEW`).
 * Trips after [failureThreshold] consecutive failures (default 3) and opens for [cooldownMs] (default 45s),
 * allowing `StandaloneMarketClient` to skip degraded endpoints immediately and auto-failover.
 */
class MarketProviderCircuitBreaker(
    private val failureThreshold: Int = DEFAULT_FAILURE_THRESHOLD,
    private val cooldownMs: Long = DEFAULT_COOLDOWN_MS,
) {
    private val failureCounts = mutableMapOf<String, Int>()
    private val openUntilMs = mutableMapOf<String, Long>()

    fun recordSuccess(provider: String) {
        val key = provider.trim().uppercase()
        failureCounts.remove(key)
        openUntilMs.remove(key)
    }

    /** Records a failure and returns true if this failure newly tripped the breaker into OPEN state. */
    fun recordFailure(provider: String, nowMs: Long = currentTimeMillis()): Boolean {
        val key = provider.trim().uppercase()
        val count = (failureCounts[key] ?: 0) + 1
        failureCounts[key] = count
        if (count >= failureThreshold) {
            openUntilMs[key] = nowMs + cooldownMs
            return true
        }
        return false
    }

    fun remainingCooldownMs(provider: String, nowMs: Long = currentTimeMillis()): Long {
        val key = provider.trim().uppercase()
        val until = openUntilMs[key] ?: return 0L
        val rem = until - nowMs
        if (rem <= 0L) {
            openUntilMs.remove(key)
            failureCounts.remove(key)
            return 0L
        }
        return rem
    }

    fun isOpen(provider: String, nowMs: Long = currentTimeMillis()): Boolean =
        remainingCooldownMs(provider, nowMs) > 0L

    fun consecutiveFailures(provider: String): Int =
        failureCounts[provider.trim().uppercase()] ?: 0

    fun reset() {
        failureCounts.clear()
        openUntilMs.clear()
    }

    companion object {
        const val PROVIDER_BINANCE = "BINANCE"
        const val PROVIDER_YAHOO = "YAHOO"
        const val PROVIDER_TRADINGVIEW_V3 = "TRADINGVIEW_V3"
        const val PROVIDER_TRADINGVIEW_SCAN = "TRADINGVIEW_SCAN"
        const val DEFAULT_FAILURE_THRESHOLD = 3
        const val DEFAULT_COOLDOWN_MS = 45_000L
    }
}
