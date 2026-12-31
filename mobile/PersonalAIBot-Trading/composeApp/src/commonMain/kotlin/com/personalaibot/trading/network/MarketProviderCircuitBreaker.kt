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
    private val safeThreshold = maxOf(1, failureThreshold)
    private val safeCooldownMs = maxOf(0L, cooldownMs)
    private val failureCounts = mutableMapOf<String, Int>()
    private val openUntilMs = mutableMapOf<String, Long>()

    private fun normalizeKey(provider: String): String =
        MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(provider, "").trim().uppercase()

    fun recordSuccess(provider: String) {
        val key = normalizeKey(provider)
        if (key.isEmpty()) return
        failureCounts.remove(key)
        openUntilMs.remove(key)
    }

    /** Records a failure and returns true if this failure newly tripped the breaker into OPEN state. */
    fun recordFailure(provider: String, nowMs: Long = currentTimeMillis()): Boolean {
        val key = normalizeKey(provider)
        if (key.isEmpty()) return false
        val count = (failureCounts[key] ?: 0) + 1
        failureCounts[key] = count
        if (count >= safeThreshold) {
            val safeNow = maxOf(0L, nowMs)
            openUntilMs[key] = if (Long.MAX_VALUE - safeCooldownMs < safeNow) Long.MAX_VALUE else safeNow + safeCooldownMs
            return true
        }
        return false
    }

    fun remainingCooldownMs(provider: String, nowMs: Long = currentTimeMillis()): Long {
        val key = normalizeKey(provider)
        if (key.isEmpty()) return 0L
        val until = openUntilMs[key] ?: return 0L
        val rem = until - maxOf(0L, nowMs)
        if (rem <= 0L) {
            openUntilMs.remove(key)
            failureCounts.remove(key)
            return 0L
        }
        return rem
    }

    fun isOpen(provider: String, nowMs: Long = currentTimeMillis()): Boolean =
        remainingCooldownMs(provider, nowMs) > 0L

    fun consecutiveFailures(provider: String): Int {
        val key = normalizeKey(provider)
        return if (key.isEmpty()) 0 else (failureCounts[key] ?: 0)
    }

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
