package com.personalaibot.trading.state

import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.StandaloneMarketClient

/**
 * Pure, stateless coordinator for Market Quote merging, Search Result mapping,
 * Pine script storage compaction, and offline/timeout exponential polling backoff.
 * Extracted from `TradingStore` (Cycle 294).
 */
internal object MarketAndOfflineCoordinator {
    const val BASE_POLL_INTERVAL_MS = 8_000L
    const val MAX_OFFLINE_BACKOFF_MS = 60_000L

    /**
     * Adaptive polling delay when offline or upstream APIs time out:
     * 0 failures -> 8s, 1 -> 16s, 2 -> 32s, 3+ -> 60s cap.
     */
    fun nextMarketPollDelayMs(
        consecutiveFailures: Int,
        baseMs: Long = BASE_POLL_INTERVAL_MS,
        maxMs: Long = MAX_OFFLINE_BACKOFF_MS,
    ): Long {
        val safeFails = consecutiveFailures.coerceIn(0, 6)
        val multiplier = 1L shl safeFails
        return (baseMs * multiplier).coerceIn(baseMs, maxMs)
    }

    /**
     * Safely merges live quote updates into the cached watchlist.
     * Invalid (`NaN`, `<= 0`) or missing quotes preserve the cached values cleanly for offline usability.
     */
    fun mergeQuoteUpdates(
        cached: List<WatchlistItem>,
        updates: Map<String, StandaloneMarketClient.LiveQuoteUpdate>,
    ): List<WatchlistItem> {
        if (updates.isEmpty()) return cached
        return cached.map { item ->
            val upper = item.symbol.uppercase()
            val q = updates[upper] ?: updates[upper.substringAfter(":")]
            if (q != null && q.price.isFinite() && q.price > 0.0) {
                item.copy(
                    price = q.price,
                    changePct = if (q.changePct.isFinite()) q.changePct else item.changePct,
                    rating = q.rating ?: item.rating,
                    bid = q.bid,
                    ask = q.ask,
                )
            } else item
        }
    }

    /** Deduplicates and sorts older historical bars prepended during pagination. */
    fun mergeHistoricalBars(older: List<MarketBar>, current: List<MarketBar>): List<MarketBar> {
        if (older.isEmpty()) return current
        return (older + current)
            .filter { it.close.isFinite() && it.close > 0.0 }
            .distinctBy { it.time }
            .sortedBy { it.time }
    }

    fun buildWatchlistItemFromSearch(res: TradingViewSearchResult): WatchlistItem {
        val upper = res.symbol.uppercase()
        val decimals = if (res.close >= 50.0) 2 else if (res.close >= 5.0) 3 else 5
        val cats = mutableListOf(WatchlistCategory.MY_WATCHLIST)
        when {
            res.market == "crypto" || upper.contains("USDT") || upper.startsWith("BINANCE:") ->
                cats.add(WatchlistCategory.CRYPTO_MAJORS)
            res.market == "thailand" || upper.startsWith("SET:") ->
                cats.add(WatchlistCategory.SET_THAILAND)
            res.market == "forex" || res.market == "cfd" || upper.startsWith("FX:") || upper.contains("XAU") ->
                cats.add(WatchlistCategory.FOREX_GOLD)
            else -> cats.add(WatchlistCategory.US_TECH)
        }
        val assetClass = when {
            WatchlistCategory.CRYPTO_MAJORS in cats -> "crypto"
            WatchlistCategory.FOREX_GOLD in cats -> if (upper.contains("XAU")) "commodity" else "forex"
            else -> "equity"
        }
        return WatchlistItem(
            symbol = upper,
            displayTitle = res.ticker.ifEmpty { upper.substringAfter(":") },
            subtitle = res.description.ifEmpty { "${res.exchange.ifEmpty { upper.substringBefore(":") }} · Live" },
            exchange = res.exchange.ifEmpty { upper.substringBefore(":", "LIVE") },
            feedMode = res.market.ifEmpty { "tradingview" },
            assetClass = assetClass,
            price = if (res.close.isFinite() && res.close > 0.0) res.close else 100.0,
            changePct = res.changePct?.takeIf { it.isFinite() } ?: 0.0,
            decimals = decimals,
            categories = cats.distinct(),
            rating = res.rating,
        )
    }

    fun compactPineForStorage(src: String): String {
        val lines = src.lines()
        val kept = buildString {
            lines.forEachIndexed { idx, line ->
                if (idx == 0 && line.trimStart().startsWith("//@version")) {
                    appendLine(line)
                } else {
                    val trimmed = line.substringBefore("//").trimEnd()
                    if (trimmed.isNotBlank()) appendLine(trimmed)
                }
            }
        }
        return kept.take(180_000)
    }
}
