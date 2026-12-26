package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar

/**
 * Pure KMP helpers for deep candlestick history pagination (left-edge auto-backfill),
 * safe merging/deduplication, and Yahoo Finance per-interval lookback window clamping.
 */
object ChartHistoryPaginationHelper {
    const val INITIAL_CHART_BARS = 800
    const val PAGE_BACKFILL_BARS = 500
    const val MAX_HISTORY_BARS = 3_000
    const val LEFT_EDGE_PREFETCH_MARGIN_BARS = 25

    /** Returns true when user has scrolled close enough to the oldest loaded bar to trigger backfill. */
    fun shouldPrefetchOlder(
        totalBars: Int,
        clampedRightOffset: Int,
        maxRightOffset: Int,
    ): Boolean {
        if (totalBars < 30 || totalBars >= MAX_HISTORY_BARS) return false
        if (maxRightOffset <= 0) return false
        return clampedRightOffset >= (maxRightOffset - LEFT_EDGE_PREFETCH_MARGIN_BARS).coerceAtLeast(0)
    }

    /**
     * Prepends strictly older bars before [existingBars], sanitizes/dedupes chronologically,
     * and enforces [maxBars] cap keeping the newest bars if exceeded.
     */
    fun mergeOlderBars(
        existingBars: List<MarketBar>,
        olderBars: List<MarketBar>,
        maxBars: Int = MAX_HISTORY_BARS,
    ): List<MarketBar> {
        if (olderBars.isEmpty()) return existingBars
        val earliestExisting = existingBars.firstOrNull()?.time ?: Long.MAX_VALUE
        val strictlyOlder = olderBars.filter { it.time < earliestExisting }
        if (strictlyOlder.isEmpty()) return existingBars
        val combined = MarketBarNormalizer.sanitize(strictlyOlder + existingBars)
        return if (combined.size > maxBars) combined.takeLast(maxBars) else combined
    }

    /**
     * Computes a safe Yahoo Finance `(period1Sec, period2Sec)` backfill window ending just before
     * [beforeTimeMs], respecting Yahoo's hard max lookback limits per interval (`1m`: 7d, `5m/15m/30m`: 58d,
     * `1h/2h/4h`: 720d, `1d/1w`: multi-year). Returns `null` when history is already at Yahoo's max lookback.
     */
    fun computeYahooBackfillWindow(
        timeframe: String,
        beforeTimeMs: Long,
        nowMs: Long,
    ): Pair<Long, Long>? {
        if (beforeTimeMs <= 0L || nowMs <= 0L) return null
        val daySec = 86_400L
        val (chunkSec, maxLookbackSec) = when (timeframe) {
            "1m" -> (2L * daySec) to (6L * daySec + 18L * 3600L)
            "3m", "5m" -> (20L * daySec) to (58L * daySec)
            "15m", "30m" -> (25L * daySec) to (58L * daySec)
            "1h", "2h" -> (150L * daySec) to (720L * daySec)
            "4h" -> (240L * daySec) to (720L * daySec)
            "1d" -> (5L * 365L * daySec) to (25L * 365L * daySec)
            "1w" -> (10L * 365L * daySec) to (40L * 365L * daySec)
            else -> (25L * daySec) to (58L * daySec)
        }
        val period2 = (beforeTimeMs / 1000L) - 1L
        val minAllowed = ((nowMs / 1000L) - maxLookbackSec).coerceAtLeast(0L)
        if (period2 <= minAllowed + 3600L) return null
        val period1 = (period2 - chunkSec).coerceAtLeast(minAllowed)
        if (period2 <= period1) return null
        return period1 to period2
    }
}
