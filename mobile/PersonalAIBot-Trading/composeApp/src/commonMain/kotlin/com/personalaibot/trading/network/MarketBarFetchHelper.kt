package com.personalaibot.trading.network

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.MarketBar
import kotlinx.coroutines.CancellationException

/**
 * Live OHLCV bar fetching, circuit-breaker failover & non-mutating continuity audit
 * extracted from [StandaloneMarketClient] (Wave 106, Cycle 593) — zero API/behavior drift.
 */
internal object MarketBarFetchHelper {
    private inline fun <T> runCatchingCancellable(block: () -> T): Result<T> =
        try {
            Result.success(block())
        } catch (ce: CancellationException) {
            throw ce
        } catch (t: Throwable) {
            Result.failure(t)
        }

    suspend fun fetchLiveBars(
        symbol: String,
        timeframe: String,
        limit: Int,
        breaker: MarketProviderCircuitBreaker,
        binanceProvider: BinanceMarketProvider,
        yahooProvider: YahooMarketProvider,
    ): Pair<List<MarketBar>, String>? {
        val t0 = currentTimeMillis()
        val safeLimit = limit.coerceIn(1, MarketBarNormalizer.MAX_BAR_DEPTH)
        val upper = HIDDEN_CHARS_RE.replace(symbol, "").uppercase().trim()
        val bare = upper.substringAfter(":").trim()
        if (bare.isEmpty()) return null
        AppLog.d(LogTags.MARKET, "fetchLiveBars start | symbol=$upper tf=$timeframe limit=$safeLimit")

        if (GeminiRoutingConfig.isCryptoSymbol(upper, bare) && !breaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE)) {
            val binanceSym = GeminiRoutingConfig.toBinanceSymbol(bare)
            val bars = runCatchingCancellable { binanceProvider.fetchKlines(binanceSym, timeframe, safeLimit) }
                .onFailure {
                    val tripped = breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                    AppLog.w(LogTags.MARKET, "Binance klines failed ($binanceSym $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}")
                }
                .getOrNull()
            if (!bars.isNullOrEmpty()) {
                val (bounded, report) = MarketBarNormalizer.auditBarSeries(bars, timeframe, safeLimit)
                if (bounded.isNotEmpty()) {
                    breaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                    if (report.gapCount > 0) {
                        AppLog.w(LogTags.MARKET, "Bar gaps detected [BINANCE] | $binanceSym $timeframe gaps=${report.gapCount} missing=${report.totalMissingBars} ratio=${report.continuityRatio}")
                    }
                    AppLog.i(LogTags.MARKET, "fetchLiveBars OK [BINANCE] | $binanceSym $timeframe bars=${bounded.size} last=${bounded.last().close} (${currentTimeMillis() - t0}ms)")
                    return bounded to "BINANCE"
                } else {
                    breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                }
            }
        }

        if (!breaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO)) {
            val yahooTicker = YahooMarketProvider.mapToYahooTicker(upper)
            val yBars = runCatchingCancellable { yahooProvider.fetchBars(yahooTicker, timeframe) }
                .onFailure {
                    val tripped = breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
                    AppLog.w(LogTags.MARKET, "Yahoo bars failed ($yahooTicker $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}")
                }
                .getOrNull()
            if (!yBars.isNullOrEmpty()) {
                val (bounded, report) = MarketBarNormalizer.auditBarSeries(yBars, timeframe, safeLimit)
                if (bounded.isNotEmpty()) {
                    breaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
                    val exchange = if (upper.contains(":")) upper.substringBefore(":") else "LIVE"
                    if (report.gapCount > 0) {
                        AppLog.w(LogTags.MARKET, "Bar gaps detected [Yahoo->$exchange] | $yahooTicker $timeframe gaps=${report.gapCount} missing=${report.totalMissingBars} ratio=${report.continuityRatio}")
                    }
                    AppLog.i(LogTags.MARKET, "fetchLiveBars OK [Yahoo->$exchange] | $yahooTicker $timeframe bars=${bounded.size} last=${bounded.last().close} (${currentTimeMillis() - t0}ms)")
                    return bounded to exchange
                } else {
                    breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
                }
            }
        }

        AppLog.w(LogTags.MARKET, "fetchLiveBars EMPTY | symbol=$upper tf=$timeframe (${currentTimeMillis() - t0}ms)")
        return null
    }

    fun isUsableFallbackQuote(close: Double, bid: Double? = null, ask: Double? = null): Boolean {
        if (!close.isFinite() || close <= 0.0) return false
        if (bid != null || ask != null) {
            if (bid == null || ask == null) return false
            if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return false
        }
        return true
    }

    /** Exact parity with Web `computeFeedChangePct` (overflow-safe, rejects non-positive prices, normalizes `-0.0`). */
    fun computeFeedChangePct(bars: List<MarketBar>, currentPrice: Double): Double {
        val ref = bars.firstOrNull()?.open ?: return 0.0
        if (!ref.isFinite() || ref <= 0.0 || !currentPrice.isFinite() || currentPrice <= 0.0) return 0.0
        val pct = ((currentPrice - ref) / ref) * 100.0
        if (!pct.isFinite()) return 0.0
        val rounded = kotlin.math.round(pct * 100.0) / 100.0
        return if (!rounded.isFinite() || rounded == 0.0) 0.0 else rounded
    }

    private val HIDDEN_CHARS_RE = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
    private val WS_RE = Regex("\\s+")

    /** Exact parity with Web `feedCacheTtlMs`. */
    fun feedCacheTtlMs(timeframe: String): Long = when (HIDDEN_CHARS_RE.replace(timeframe, "").trim().lowercase()) {
        "1m" -> 15_000L
        "5m" -> 30_000L
        "15m" -> 60_000L
        else -> 120_000L
    }

    /** Exact parity with Web `feedCacheKey` (returns empty string for blank/prefix-only symbols). */
    fun feedCacheKey(symbol: String, timeframe: String): String {
        val trimmed = HIDDEN_CHARS_RE.replace(symbol, "").trim().uppercase().replace(WS_RE, "").trimStart(':')
        if (trimmed.isEmpty()) return ""
        val colonIdx = trimmed.indexOf(':')
        val norm = if (colonIdx > 0) {
            val prefix = trimmed.substring(0, colonIdx).trim()
            val body = trimmed.substring(colonIdx + 1).replace("/", "").trim()
            if (body.isEmpty()) "" else if (prefix.isNotEmpty()) "$prefix:$body" else body
        } else {
            trimmed.replace("/", "")
        }
        if (norm.isEmpty()) return ""
        val tf = HIDDEN_CHARS_RE.replace(timeframe, "").trim().lowercase()
        return if (tf.isNotEmpty()) "$norm:$tf" else norm
    }

    suspend fun fetchOlderLiveBars(
        symbol: String,
        timeframe: String,
        beforeTimeMs: Long,
        limit: Int,
        breaker: MarketProviderCircuitBreaker,
        binanceProvider: BinanceMarketProvider,
        yahooProvider: YahooMarketProvider,
    ): List<MarketBar> {
        if (beforeTimeMs <= 0L) return emptyList()
        val safeLimit = limit.coerceIn(1, MarketBarNormalizer.MAX_BAR_DEPTH)
        val t0 = currentTimeMillis()
        val upper = HIDDEN_CHARS_RE.replace(symbol, "").uppercase().trim()
        val bare = upper.substringAfter(":").trim()
        if (bare.isEmpty()) return emptyList()
        if (GeminiRoutingConfig.isCryptoSymbol(upper, bare) && !breaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE)) {
            val binanceSym = GeminiRoutingConfig.toBinanceSymbol(bare)
            val older = runCatchingCancellable {
                binanceProvider.fetchKlines(binanceSym, timeframe, safeLimit, endTimeMs = beforeTimeMs - 1L)
            }.onFailure {
                val tripped = breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                AppLog.w(LogTags.MARKET, "Binance older klines failed ($binanceSym $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}")
            }.getOrNull()
            if (older != null) {
                val filtered = MarketBarNormalizer.sanitize(older).filter { it.time < beforeTimeMs }
                if (older.isNotEmpty() && filtered.isEmpty()) {
                    breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                } else {
                    breaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                }
                AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [BINANCE] | $binanceSym $timeframe added=${filtered.size} (${currentTimeMillis() - t0}ms)")
                return filtered
            }
        }

        if (breaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO)) return emptyList()
        val yahooTicker = YahooMarketProvider.mapToYahooTicker(upper)
        val window = ChartHistoryPaginationHelper.computeYahooBackfillWindow(
            timeframe = timeframe,
            beforeTimeMs = beforeTimeMs,
            nowMs = currentTimeMillis(),
        ) ?: return emptyList()
        val older = runCatchingCancellable {
            yahooProvider.fetchBarsPeriod(yahooTicker, timeframe, window.first, window.second)
        }.onFailure {
            val tripped = breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
            AppLog.w(LogTags.MARKET, "Yahoo older bars failed ($yahooTicker $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}")
        }.getOrNull() ?: return emptyList()
        val filtered = MarketBarNormalizer.sanitize(older).filter { it.time < beforeTimeMs }
        if (older.isNotEmpty() && filtered.isEmpty()) {
            breaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
        } else {
            breaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
        }
        AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [Yahoo] | $yahooTicker $timeframe added=${filtered.size} (${currentTimeMillis() - t0}ms)")
        return filtered.takeLast(safeLimit)
    }
}
