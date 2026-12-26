package com.personalaibot.trading.network

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.logging.maskSecret
import com.personalaibot.trading.model.IntelSummarySnapshot
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.TpmGovernorSnapshot
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.update.AppReleaseInfo
import com.personalaibot.trading.update.AppUpdateHelper
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.websocket.Frame
import io.ktor.websocket.readBytes
import io.ktor.websocket.readText
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlin.math.ceil

/**
 * Pure bar sanitization & timeframe aggregation helpers shared by Binance/Yahoo feeds
 * and unit-tested directly in `commonTest`.
 */
object MarketBarNormalizer {
    fun sanitize(bars: List<MarketBar>): List<MarketBar> {
        if (bars.isEmpty()) return emptyList()
        val byTime = linkedMapOf<Long, MarketBar>()
        for (b in bars) {
            if (
                b.time <= 0L ||
                !b.open.isFinite() ||
                !b.high.isFinite() ||
                !b.low.isFinite() ||
                !b.close.isFinite() ||
                b.open <= 0.0 ||
                b.high <= 0.0 ||
                b.low <= 0.0 ||
                b.close <= 0.0 ||
                b.high < b.low
            ) {
                continue
            }
            byTime[b.time] = MarketBar(
                time = b.time,
                open = b.open,
                high = maxOf(b.high, b.open, b.close),
                low = minOf(b.low, b.open, b.close),
                close = b.close,
                volume = if (b.volume.isFinite() && b.volume >= 0.0) b.volume else 0.0,
            )
        }
        return byTime.values.sortedBy { it.time }
    }

    fun aggregateToTimeframe(bars: List<MarketBar>, bucketMs: Long): List<MarketBar> {
        val clean = sanitize(bars)
        if (clean.isEmpty() || bucketMs <= 0L) return clean
        val grouped = linkedMapOf<Long, MutableList<MarketBar>>()
        for (b in clean) {
            val bucketTime = (b.time / bucketMs) * bucketMs
            grouped.getOrPut(bucketTime) { mutableListOf() }.add(b)
        }
        return grouped.entries
            .sortedBy { it.key }
            .map { (bucketTime, group) ->
                MarketBar(
                    time = bucketTime,
                    open = group.first().open,
                    high = group.maxOf { it.high },
                    low = group.minOf { it.low },
                    close = group.last().close,
                    volume = group.sumOf { it.volume },
                )
            }
    }
}

/**
 * 100% Standalone On-Device Network Client (ZERO PC / LuxAlgo-AI server required!).
 * Connects directly from the phone to:
 *  1. Binance Public REST API (Crypto live OHLCV candles across all timeframes + 24h prices)
 *  2. TradingView Public Scanner API (Live global multi-market symbol search + TA ratings: US, SET Thailand, Forex, Gold, Crypto)
 *  3. Yahoo Finance Public Chart API (Live OHLCV candles for Forex, Gold, US Stocks, Thai SET Stocks)
 *  4. Google Gemini Live API (`v1beta` BidiGenerateContent WS for `gemini-live-1` & `gemini-4-live`,
 *     with on-device 65,000 TPM Sliding-Window Governor & automatic legacy 3.8-live -> gemini-live-1 upgrade!)
 */
class StandaloneMarketClient {
    val jsonSerializer: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }
    private val json: Json get() = jsonSerializer

    val httpClient: HttpClient = createPlatformHttpClient(jsonSerializer)
    private val client: HttpClient get() = httpClient

    // On-Device 65,000 TPM Sliding-Window Governor
    private var tpmLimit: Int = 65_000
    private val tokenEvents = mutableListOf<Pair<Long, Int>>()

    fun setTpmLimit(limit: Int) {
        tpmLimit = limit.coerceAtLeast(5_000)
    }

    private fun pruneTpm(now: Long = currentTimeMillis()) {
        val cutoff = now - 60_000L
        tokenEvents.removeAll { it.first <= cutoff }
    }

    fun getTpmStatus(basePulseSec: Int = 15): TpmGovernorSnapshot {
        val now = currentTimeMillis()
        pruneTpm(now)
        val used = tokenEvents.sumOf { it.second }
        val pct = ((used.toDouble() / tpmLimit.toDouble()) * 100.0).coerceIn(0.0, 100.0)
        val compact = used >= (tpmLimit * 0.75).toInt()
        val throttled = used >= (tpmLimit * 0.90).toInt()
        val recSec = when {
            throttled -> maxOf(basePulseSec * 3, 45)
            compact -> maxOf(basePulseSec * 2, 25)
            else -> basePulseSec
        }
        return TpmGovernorSnapshot(
            limitTpm = tpmLimit,
            usedTpm = used,
            remainingTpm = (tpmLimit - used).coerceAtLeast(0),
            utilizationPct = pct,
            compactMode = compact,
            throttled = throttled,
            requestsLastMin = tokenEvents.size,
            recommendedPulseIntervalSec = recSec,
        )
    }

    private fun recordTokens(tokens: Int) {
        pruneTpm()
        if (tokens > 0) tokenEvents.add(currentTimeMillis() to tokens)
    }

    /** Record token usage from real-time Live Voice sessions into the shared 65K TPM governor. */
    fun recordExternalTokens(tokens: Int) = recordTokens(tokens)

    // Per-model Free-Tier rate-limit cooldown tracker (avoids hitting a 429/503 model repeatedly)
    private val modelCooldownUntil = mutableMapOf<String, Long>()

    private fun isModelOnCooldown(model: String): Long? {
        val until = modelCooldownUntil[model] ?: return null
        val rem = until - currentTimeMillis()
        if (rem <= 0L) {
            modelCooldownUntil.remove(model)
            return null
        }
        return rem
    }

    private fun noteModelErrorCooldown(model: String, errorMsg: String?) {
        val m = errorMsg?.lowercase().orEmpty()
        val cooldownMs = when {
            m.contains("429") || m.contains("quota") || m.contains("rate_limit") || m.contains("resource_exhausted") || m.contains("too_many_requests") -> 60_000L
            m.contains("timed out") || m.contains("timeout") -> 45_000L
            m.contains("503") || m.contains("service_unavailable") || m.contains("high demand") || m.contains("overloaded") -> 30_000L
            else -> 0L
        }
        if (cooldownMs > 0L) {
            modelCooldownUntil[model] = currentTimeMillis() + cooldownMs
            AppLog.w(LogTags.GEMINI, "Cooldown set | model=$model for ${cooldownMs / 1000}s (reason=${errorMsg?.take(90)})")
        }
    }

    fun sanitizeLiveModel(raw: String): String {
        val m = raw.trim()
        return when (m) {
            // Free-Tier Live API models
            "gemini-4-live" -> "gemini-4-live"         // Unlimited RPM · 65K TPM · Unlimited RPD
            "gemini-live-1" -> "gemini-live-1"         // 5 RPM · 65K TPM · 20 RPD
            // Free-Tier Text/Quant models (Interactions API)
            "gemini-3.5-flash-lite" -> "gemini-3.5-flash-lite" // 15 RPM · 250K TPM · 500 RPD
            "gemini-3.1-flash-lite" -> "gemini-3.1-flash-lite" // 15 RPM · 250K TPM · 500 RPD
            "gemini-helium" -> "gemini-helium"                 // 5 RPM · 250K TPM · 20 RPD
            "gemini-4-hydrogen" -> "gemini-4-hydrogen"         // 5 RPM · 250K TPM · 20 RPD
            "gemma-4-31b-it" -> "gemma-4-31b-it"               // 30 RPM · 16K TPM · 14.4K RPD
            "gemma-4-26b-a4b-it" -> "gemma-4-26b-a4b-it"       // 30 RPM · 16K TPM · 14.4K RPD
            // Legacy (3.8-live/2.5/2.0) or paid-only (4-neon/4-carbon) -> default to Unlimited Free-Tier Live model!
            else -> "gemini-4-live"
        }
    }

    private fun isLiveWsModel(model: String): Boolean = model == "gemini-4-live" || model == "gemini-live-1"

    /** Fetch live OHLCV candles directly from Binance (crypto) or Yahoo Finance (Forex, Gold, US, SET). */
    suspend fun fetchLiveBars(symbol: String, timeframe: String, limit: Int = 800): Pair<List<MarketBar>, String>? {
        val t0 = currentTimeMillis()
        val upper = symbol.uppercase().trim()
        val bare = upper.substringAfter(":")
        AppLog.d(LogTags.MARKET, "fetchLiveBars start | symbol=$upper tf=$timeframe limit=$limit")

        // 1. Crypto via Binance Public API
        val isCrypto = upper.startsWith("BINANCE:") ||
            bare.endsWith("USDT") ||
            bare in setOf("BTCUSD", "ETHUSD", "SOLUSD", "BNBUSD", "XRPUSD", "BTC-USD", "ETH-USD", "SOL-USD")
        if (isCrypto) {
            val binanceSym = bare.replace("-", "").let {
                if (it.endsWith("USDT")) it else if (it.endsWith("USD")) "${it}T" else "${it}USDT"
            }
            val bars = runCatching { fetchBinanceKlines(binanceSym, timeframe, limit) }
                .onFailure { AppLog.w(LogTags.MARKET, "Binance klines failed ($binanceSym $timeframe): ${it.message}") }
                .getOrNull()
            if (!bars.isNullOrEmpty()) {
                AppLog.i(LogTags.MARKET, "fetchLiveBars OK [BINANCE] | $binanceSym $timeframe bars=${bars.size} last=${bars.last().close} (${currentTimeMillis() - t0}ms)")
                return bars to "BINANCE"
            }
        }

        // 2. Forex / Gold / US Stocks / Thai SET Stocks via Yahoo Finance Public Chart API
        val yahooTicker = mapToYahooTicker(upper)
        val yBars = runCatching { fetchYahooBars(yahooTicker, timeframe) }
            .onFailure { AppLog.w(LogTags.MARKET, "Yahoo bars failed ($yahooTicker $timeframe): ${it.message}") }
            .getOrNull()
        if (!yBars.isNullOrEmpty()) {
            val exchange = if (upper.contains(":")) upper.substringBefore(":") else "LIVE"
            AppLog.i(LogTags.MARKET, "fetchLiveBars OK [Yahoo->$exchange] | $yahooTicker $timeframe bars=${yBars.size} last=${yBars.last().close} (${currentTimeMillis() - t0}ms)")
            return yBars.takeLast(limit) to exchange
        }

        AppLog.w(LogTags.MARKET, "fetchLiveBars EMPTY | symbol=$upper tf=$timeframe (${currentTimeMillis() - t0}ms)")
        return null
    }

    /**
     * Fetch older historical OHLCV bars strictly before [beforeTimeMs] for seamless left-edge scrollback.
     * Supports both Binance (`endTime`) and Yahoo Finance (`period1`/`period2`).
     */
    suspend fun fetchOlderLiveBars(
        symbol: String,
        timeframe: String,
        beforeTimeMs: Long,
        limit: Int = 500,
    ): List<MarketBar> {
        if (beforeTimeMs <= 0L) return emptyList()
        val t0 = currentTimeMillis()
        val upper = symbol.uppercase().trim()
        val bare = upper.substringAfter(":")
        val isCrypto = upper.startsWith("BINANCE:") ||
            bare.endsWith("USDT") ||
            bare in setOf("BTCUSD", "ETHUSD", "SOLUSD", "BNBUSD", "XRPUSD", "BTC-USD", "ETH-USD", "SOL-USD")
        if (isCrypto) {
            val binanceSym = bare.replace("-", "").let {
                if (it.endsWith("USDT")) it else if (it.endsWith("USD")) "${it}T" else "${it}USDT"
            }
            val older = runCatching {
                fetchBinanceKlines(binanceSym, timeframe, limit, endTimeMs = beforeTimeMs - 1L)
            }.onFailure {
                AppLog.w(LogTags.MARKET, "Binance older klines failed ($binanceSym $timeframe): ${it.message}")
            }.getOrNull().orEmpty().filter { it.time < beforeTimeMs }
            AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [BINANCE] | $binanceSym $timeframe added=${older.size} (${currentTimeMillis() - t0}ms)")
            return older
        }

        val yahooTicker = mapToYahooTicker(upper)
        val window = ChartHistoryPaginationHelper.computeYahooBackfillWindow(
            timeframe = timeframe,
            beforeTimeMs = beforeTimeMs,
            nowMs = currentTimeMillis(),
        ) ?: return emptyList()
        val older = runCatching {
            fetchYahooBarsPeriod(yahooTicker, timeframe, window.first, window.second)
        }.onFailure {
            AppLog.w(LogTags.MARKET, "Yahoo older bars failed ($yahooTicker $timeframe): ${it.message}")
        }.getOrNull().orEmpty().filter { it.time < beforeTimeMs }
        AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [Yahoo] | $yahooTicker $timeframe added=${older.size} (${currentTimeMillis() - t0}ms)")
        return older.takeLast(limit)
    }

    private fun mapToYahooTicker(upper: String): String {
        val exch = if (upper.contains(":")) upper.substringBefore(":") else ""
        val bare = upper.substringAfter(":")
        return when {
            bare == "XAUUSD" || bare == "GOLD" -> "GC=F"
            bare == "XAGUSD" -> "SI=F"
            bare == "EURUSD" -> "EURUSD=X"
            bare == "GBPUSD" -> "GBPUSD=X"
            bare == "USDJPY" -> "JPY=X"
            bare == "AUDUSD" -> "AUDUSD=X"
            bare == "USDCAD" -> "CAD=X"
            bare == "USDCHF" -> "CHF=X"
            bare == "NZDUSD" -> "NZDUSD=X"
            bare == "USDTHB" -> "THB=X"
            exch == "FX" && bare.length == 6 -> "$bare=X"
            exch == "SET" -> "$bare.BK"
            bare.endsWith("USDT") -> "${bare.removeSuffix("USDT")}-USD"
            else -> bare
        }
    }

    private suspend fun fetchBinanceKlines(
        binanceSym: String,
        timeframe: String,
        limit: Int,
        endTimeMs: Long? = null,
    ): List<MarketBar> {
        val interval = when (timeframe) {
            "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w" -> timeframe
            else -> "15m"
        }
        val raw = client.get("https://api.binance.com/api/v3/klines") {
            parameter("symbol", binanceSym)
            parameter("interval", interval)
            parameter("limit", limit.coerceIn(30, 1000))
            if (endTimeMs != null && endTimeMs > 0L) {
                parameter("endTime", endTimeMs)
            }
        }.bodyAsText()
        val arr = json.parseToJsonElement(raw).jsonArray
        val parsed = arr.mapNotNull { rowEl ->
            val r = rowEl as? JsonArray ?: return@mapNotNull null
            if (r.size < 6) return@mapNotNull null
            MarketBar(
                time = r[0].jsonPrimitive.longOrNull ?: 0L,
                open = r[1].jsonPrimitive.content.toDoubleOrNull() ?: return@mapNotNull null,
                high = r[2].jsonPrimitive.content.toDoubleOrNull() ?: return@mapNotNull null,
                low = r[3].jsonPrimitive.content.toDoubleOrNull() ?: return@mapNotNull null,
                close = r[4].jsonPrimitive.content.toDoubleOrNull() ?: return@mapNotNull null,
                volume = r[5].jsonPrimitive.content.toDoubleOrNull() ?: 0.0,
            )
        }
        return MarketBarNormalizer.sanitize(parsed)
    }

    private fun yahooIntervalFor(timeframe: String): String = when (timeframe) {
        "1m" -> "1m"
        "3m", "5m" -> "5m"
        "15m" -> "15m"
        "30m" -> "30m"
        "1h", "2h", "4h" -> "60m"
        "1d" -> "1d"
        "1w" -> "1wk"
        else -> "15m"
    }

    private suspend fun fetchYahooBars(yahooSym: String, timeframe: String): List<MarketBar> {
        val interval = yahooIntervalFor(timeframe)
        val range = when (timeframe) {
            "1m" -> "5d"
            "3m", "5m" -> "1mo"
            "15m" -> "1mo"
            "30m" -> "1mo"
            "1h", "2h" -> "6mo"
            "4h" -> "1y"
            "1d" -> "5y"
            "1w" -> "10y"
            else -> "1mo"
        }
        val raw = client.get("https://query1.finance.yahoo.com/v8/finance/chart/$yahooSym") {
            parameter("interval", interval)
            parameter("range", range)
            header("User-Agent", "Mozilla/5.0")
        }.bodyAsText()
        return parseYahooChartBars(raw, timeframe)
    }

    private suspend fun fetchYahooBarsPeriod(
        yahooSym: String,
        timeframe: String,
        period1Sec: Long,
        period2Sec: Long,
    ): List<MarketBar> {
        val interval = yahooIntervalFor(timeframe)
        val raw = client.get("https://query1.finance.yahoo.com/v8/finance/chart/$yahooSym") {
            parameter("interval", interval)
            parameter("period1", period1Sec)
            parameter("period2", period2Sec)
            header("User-Agent", "Mozilla/5.0")
        }.bodyAsText()
        return parseYahooChartBars(raw, timeframe)
    }

    private fun parseYahooChartBars(raw: String, timeframe: String): List<MarketBar> {
        val root = json.parseToJsonElement(raw).jsonObject
        val result = (root["chart"] as? JsonObject)?.get("result")?.jsonArray?.firstOrNull()?.jsonObject
            ?: return emptyList()
        val timestamps = result["timestamp"]?.jsonArray ?: return emptyList()
        val quote = (result["indicators"] as? JsonObject)?.get("quote")?.jsonArray?.firstOrNull()?.jsonObject
            ?: return emptyList()
        val opens = quote["open"]?.jsonArray ?: return emptyList()
        val highs = quote["high"]?.jsonArray ?: return emptyList()
        val lows = quote["low"]?.jsonArray ?: return emptyList()
        val closes = quote["close"]?.jsonArray ?: return emptyList()
        val vols = quote["volume"]?.jsonArray

        val out = ArrayList<MarketBar>(timestamps.size)
        for (i in timestamps.indices) {
            val t = (timestamps[i] as? JsonPrimitive)?.longOrNull ?: continue
            val o = (opens.getOrNull(i) as? JsonPrimitive)?.doubleOrNull ?: continue
            val h = (highs.getOrNull(i) as? JsonPrimitive)?.doubleOrNull ?: continue
            val l = (lows.getOrNull(i) as? JsonPrimitive)?.doubleOrNull ?: continue
            val c = (closes.getOrNull(i) as? JsonPrimitive)?.doubleOrNull ?: continue
            val v = (vols?.getOrNull(i) as? JsonPrimitive)?.doubleOrNull ?: 0.0
            out.add(MarketBar(time = t * 1000L, open = o, high = h, low = l, close = c, volume = v))
        }
        val clean = MarketBarNormalizer.sanitize(out)
        return when (timeframe) {
            "2h" -> MarketBarNormalizer.aggregateToTimeframe(clean, 2L * 3_600_000L)
            "4h" -> MarketBarNormalizer.aggregateToTimeframe(clean, 4L * 3_600_000L)
            else -> clean
        }
    }

    /** Fetch live crypto ticker map from Binance public API in a single lightweight request. */
    data class LiveQuoteUpdate(
        val price: Double,
        val changePct: Double,
        val bid: Double? = null,
        val ask: Double? = null,
        val rating: String? = null,
    )

    suspend fun fetchBinanceTickers(symbols: List<String>): Map<String, LiveQuoteUpdate> {
        if (symbols.isEmpty()) return emptyMap()
        val clean = symbols.map { it.uppercase().substringAfter(":") }.filter { it.endsWith("USDT") }.distinct()
        if (clean.isEmpty()) return emptyMap()
        val queryJson = clean.joinToString(",", "[", "]") { "\"$it\"" }
        val raw = client.get("https://api.binance.com/api/v3/ticker/24hr") {
            parameter("symbols", queryJson)
        }.bodyAsText()
        val arr = json.parseToJsonElement(raw).jsonArray
        val out = mutableMapOf<String, LiveQuoteUpdate>()
        for (el in arr) {
            val o = el as? JsonObject ?: continue
            val sym = (o["symbol"] as? JsonPrimitive)?.content ?: continue
            val px = (o["lastPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: continue
            val pct = (o["priceChangePercent"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0
            val bid = (o["bidPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            val ask = (o["askPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            val validAsk = if (bid != null && ask != null && ask >= bid) ask else null
            val validBid = if (validAsk != null) bid else null
            out[sym] = LiveQuoteUpdate(price = px, changePct = pct, bid = validBid, ask = validAsk)
        }
        return out
    }

    /**
     * Direct TradingView Official Symbol Search v3 (same engine as TradingView & Vela!)
     * enriched with live price & TA rating in 1 batch call via `scanner.tradingview.com/global/scan`.
     * Prioritizes Tier-1 brokers & exchanges (OANDA, BINANCE, NASDAQ, NYSE, SET, FX, FOREXCOM, PEPPERSTONE, etc.).
     */
    suspend fun searchTradingViewDirect(query: String, limit: Int = 18): List<TradingViewSearchResult> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        val t0 = currentTimeMillis()
        AppLog.d(LogTags.MARKET, "searchTradingViewDirect start | query='$q' limit=$limit")

        val exchangeFilter = if (q.contains(":")) q.substringBefore(":").uppercase().trim() else ""
        val symbolText = if (q.contains(":")) q.substringAfter(":").trim() else q

        val v3Results = runCatching {
            val raw = client.get("https://symbol-search.tradingview.com/symbol_search/v3/") {
                parameter("text", symbolText.ifEmpty { q })
                parameter("hl", "0")
                parameter("exchange", exchangeFilter)
                parameter("lang", "en")
                parameter("search_type", "")
                parameter("domain", "production")
                parameter("sort_by_country", "US")
                header("Origin", "https://www.tradingview.com")
                header("Referer", "https://www.tradingview.com/")
                header("User-Agent", "Mozilla/5.0")
            }.bodyAsText()
            val symbolsArr = (json.parseToJsonElement(raw).jsonObject["symbols"] as? JsonArray) ?: return@runCatching emptyList()
            symbolsArr.mapNotNull { el ->
                val o = el as? JsonObject ?: return@mapNotNull null
                val sym = (o["symbol"] as? JsonPrimitive)?.content?.trim().orEmpty()
                if (sym.isEmpty()) return@mapNotNull null
                val prefix = (o["prefix"] as? JsonPrimitive)?.content?.trim().orEmpty()
                val exch = (o["exchange"] as? JsonPrimitive)?.content?.trim().orEmpty()
                val fullExch = prefix.ifEmpty { exch }.uppercase()
                val fullSym = if (fullExch.isNotEmpty()) "$fullExch:$sym" else sym
                val desc = (o["description"] as? JsonPrimitive)?.content?.trim().orEmpty()
                val type = (o["type"] as? JsonPrimitive)?.content?.trim().orEmpty().lowercase()
                val market = when {
                    fullExch == "SET" -> "thailand"
                    type == "forex" -> "forex"
                    type == "commodity" || type == "cfd" || type == "futures" -> "cfd"
                    type == "spot" || type == "crypto" || type == "swap" -> "crypto"
                    else -> "america"
                }
                TradingViewSearchResult(
                    symbol = fullSym,
                    ticker = sym,
                    exchange = fullExch,
                    description = desc,
                    market = market,
                )
            }
        }.onFailure {
            AppLog.w(LogTags.MARKET, "TradingView symbol_search/v3 failed for '$q': ${it.message}")
        }.getOrDefault(emptyList())

        val candidates = if (v3Results.isNotEmpty()) {
            v3Results
        } else {
            // Fallback to scanner if symbol_search endpoint is unreachable
            val fallback = mutableListOf<TradingViewSearchResult>()
            for (mkt in listOf("cfd", "forex", "crypto", "america", "thailand")) {
                fallback.addAll(runCatching { queryTradingViewScanner(mkt, q, 6) }.getOrDefault(emptyList()))
            }
            fallback
        }

        if (candidates.isEmpty()) {
            AppLog.w(LogTags.MARKET, "searchTradingViewDirect EMPTY for '$q' (${currentTimeMillis() - t0}ms)")
            return emptyList()
        }

        // Tier-1 broker/exchange priority ranking (puts OANDA:XAUUSD, BINANCE:BTCUSDT, NASDAQ:NVDA, SET:PTT at top!)
        val tier1 = setOf("OANDA", "BINANCE", "NASDAQ", "NYSE", "SET", "FX", "FX_IDC", "FOREXCOM", "COINBASE", "TVC", "PEPPERSTONE", "ICMARKETS", "COMEX", "AMEX")
        val tier2 = setOf("BYBIT", "OKX", "CAPITALCOM", "EIGHTCAP", "FXCM", "SAXO", "KRAKEN", "BITGET", "VANTAGE")
        val qUpper = symbolText.uppercase()

        val ranked = candidates
            .distinctBy { it.symbol.uppercase() }
            .sortedByDescending { item ->
                var score = 0
                val exch = item.exchange.uppercase()
                val tkr = item.ticker.uppercase()
                if (tkr == qUpper) score += 120 else if (tkr.startsWith(qUpper)) score += 60
                if (exch == "OANDA") score += 115
                else if (exch in tier1) score += 100
                else if (exch in tier2) score += 50
                if (exchangeFilter.isNotEmpty() && exch == exchangeFilter) score += 200
                score
            }
            .take(limit)

        // Enrich all ranked results with live price & TA rating in 1 single global/scan request!
        val quoteMap = runCatching {
            fetchTradingViewGlobalQuotes(ranked.map { it.symbol })
        }.onFailure {
            AppLog.w(LogTags.MARKET, "Global quote enrichment failed for '$q': ${it.message}")
        }.getOrDefault(emptyMap())

        val enriched = ranked.map { item ->
            val qInfo = quoteMap[item.symbol.uppercase()]
            if (qInfo != null) {
                item.copy(
                    close = qInfo.price,
                    changePct = qInfo.changePct,
                    rating = qInfo.rating,
                )
            } else item
        }
        AppLog.i(
            LogTags.MARKET,
            "searchTradingViewDirect OK | query='$q' source=${if (v3Results.isNotEmpty()) "v3" else "scanner"} count=${enriched.size} top=${enriched.take(3).joinToString { it.symbol }} (${currentTimeMillis() - t0}ms)",
        )
        return enriched
    }

    /** Single-request live quote + rating fetch across ALL global TradingView exchanges/brokers! */
    suspend fun fetchTradingViewGlobalQuotes(tickers: List<String>): Map<String, LiveQuoteUpdate> {
        if (tickers.isEmpty()) return emptyMap()
        val normalized = tickers.map { t ->
            val u = t.uppercase().trim()
            if (u.contains(":")) u else if (u.endsWith("USDT")) "BINANCE:$u" else u
        }.distinct()
        val body = buildJsonObject {
            put("symbols", buildJsonObject {
                put("tickers", buildJsonArray { normalized.forEach { add(it) } })
            })
            put("columns", buildJsonArray {
                add("close")
                add("change")
                add("Recommend.All")
                add("bid")
                add("ask")
            })
        }.toString()
        val raw = client.post("https://scanner.tradingview.com/global/scan") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.bodyAsText()
        val data = (json.parseToJsonElement(raw).jsonObject["data"] as? JsonArray) ?: return emptyMap()
        val out = mutableMapOf<String, LiveQuoteUpdate>()
        for (el in data) {
            val row = el as? JsonObject ?: continue
            val sym = (row["s"] as? JsonPrimitive)?.content?.uppercase() ?: continue
            val d = row["d"] as? JsonArray ?: continue
            val close = (d.getOrNull(0) as? JsonPrimitive)?.doubleOrNull ?: continue
            val chg = (d.getOrNull(1) as? JsonPrimitive)?.doubleOrNull ?: 0.0
            val rec = (d.getOrNull(2) as? JsonPrimitive)?.doubleOrNull ?: 0.0
            val rawBid = (d.getOrNull(3) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 }
            val rawAsk = (d.getOrNull(4) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 }
            val validAsk = if (rawBid != null && rawAsk != null && rawAsk >= rawBid) rawAsk else null
            val validBid = if (validAsk != null) rawBid else null
            val rating = when {
                rec >= 0.5 -> "STRONG_BUY"
                rec >= 0.1 -> "BUY"
                rec <= -0.5 -> "STRONG_SELL"
                rec <= -0.1 -> "SELL"
                else -> "NEUTRAL"
            }
            val q = LiveQuoteUpdate(price = close, changePct = chg, bid = validBid, ask = validAsk, rating = rating)
            out[sym] = q
            out[sym.substringAfter(":")] = q
        }
        return out
    }

    /** Fetch TradingView Live Technical Analysis directly on-device for any symbol. */
    suspend fun fetchTradingViewTaDirect(symbol: String): IntelSummarySnapshot? {
        val upper = symbol.uppercase().trim()
        val bare = upper.substringAfter(":")
        val mkt = when {
            upper.startsWith("SET:") -> "thailand"
            upper.startsWith("FX:") || bare in setOf("EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD") -> "forex"
            upper.startsWith("OANDA:") || bare.contains("XAU") -> "cfd"
            upper.startsWith("BINANCE:") || bare.endsWith("USDT") -> "crypto"
            else -> "america"
        }
        val body = buildJsonObject {
            put("symbols", buildJsonObject {
                put("tickers", buildJsonArray {
                    add(if (upper.contains(":")) upper else if (mkt == "crypto") "BINANCE:$bare" else bare)
                })
            })
            put("columns", buildJsonArray {
                add("close"); add("change"); add("RSI"); add("MACD.macd")
                add("EMA20"); add("EMA50"); add("Recommend.All")
            })
        }.toString()
        val raw = client.post("https://scanner.tradingview.com/$mkt/scan") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.bodyAsText()
        val row = (json.parseToJsonElement(raw).jsonObject["data"] as? JsonArray)?.firstOrNull()?.jsonObject
            ?: return null
        val d = row["d"] as? JsonArray ?: return null
        val rec = (d.getOrNull(6) as? JsonPrimitive)?.doubleOrNull ?: 0.0
        val rating = when {
            rec >= 0.5 -> "STRONG_BUY"
            rec >= 0.1 -> "BUY"
            rec <= -0.5 -> "STRONG_SELL"
            rec <= -0.1 -> "SELL"
            else -> "NEUTRAL"
        }
        return IntelSummarySnapshot(
            symbol = (row["s"] as? JsonPrimitive)?.content ?: upper,
            tvRating = rating,
            tvRsi = (d.getOrNull(2) as? JsonPrimitive)?.doubleOrNull,
            tvMacd = (d.getOrNull(3) as? JsonPrimitive)?.doubleOrNull,
            tvEma20 = (d.getOrNull(4) as? JsonPrimitive)?.doubleOrNull,
            tvEma50 = (d.getOrNull(5) as? JsonPrimitive)?.doubleOrNull,
            trendBias = if (rec > 0.1) "BULLISH" else if (rec < -0.1) "BEARISH" else "NEUTRAL",
        )
    }

    /** Fetch batch live quotes for Forex/Gold/US/SET watchlist items from TradingView Scanner. */
    suspend fun fetchTradingViewBatchQuotes(market: String, tickers: List<String>): Map<String, Pair<Double, Double>> {
        if (tickers.isEmpty()) return emptyMap()
        val body = buildJsonObject {
            put("symbols", buildJsonObject {
                put("tickers", buildJsonArray { tickers.forEach { add(it) } })
            })
            put("columns", buildJsonArray { add("close"); add("change") })
        }.toString()
        val raw = client.post("https://scanner.tradingview.com/$market/scan") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.bodyAsText()
        val data = (json.parseToJsonElement(raw).jsonObject["data"] as? JsonArray) ?: return emptyMap()
        val out = mutableMapOf<String, Pair<Double, Double>>()
        for (el in data) {
            val row = el as? JsonObject ?: continue
            val sym = (row["s"] as? JsonPrimitive)?.content ?: continue
            val d = row["d"] as? JsonArray ?: continue
            val close = (d.getOrNull(0) as? JsonPrimitive)?.doubleOrNull ?: continue
            val chg = (d.getOrNull(1) as? JsonPrimitive)?.doubleOrNull ?: 0.0
            out[sym.uppercase()] = close to chg
        }
        return out
    }

    private suspend fun queryTradingViewScanner(market: String, query: String, limit: Int): List<TradingViewSearchResult> {
        val body = buildJsonObject {
            put("filter", buildJsonArray {
                add(buildJsonObject {
                    put("left", "name,description")
                    put("operation", "match")
                    put("right", query)
                })
            })
            put("options", buildJsonObject { put("lang", "en") })
            put("markets", buildJsonArray { add(market) })
            put("columns", buildJsonArray {
                add("name"); add("description"); add("exchange"); add("close"); add("change"); add("Recommend.All"); add("RSI")
            })
            put("sort", buildJsonObject { put("sortBy", "volume"); put("sortOrder", "desc") })
            put("range", buildJsonArray { add(0); add(limit) })
        }.toString()
        val raw = client.post("https://scanner.tradingview.com/$market/scan") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.bodyAsText()
        val data = (json.parseToJsonElement(raw).jsonObject["data"] as? JsonArray) ?: return emptyList()
        return data.mapNotNull { el ->
            val row = el as? JsonObject ?: return@mapNotNull null
            val sym = (row["s"] as? JsonPrimitive)?.content ?: return@mapNotNull null
            val d = row["d"] as? JsonArray ?: return@mapNotNull null
            val rec = (d.getOrNull(5) as? JsonPrimitive)?.doubleOrNull ?: 0.0
            val rating = when {
                rec >= 0.5 -> "STRONG_BUY"
                rec >= 0.1 -> "BUY"
                rec <= -0.5 -> "STRONG_SELL"
                rec <= -0.1 -> "SELL"
                else -> "NEUTRAL"
            }
            TradingViewSearchResult(
                symbol = sym,
                ticker = (d.getOrNull(0) as? JsonPrimitive)?.content ?: sym.substringAfter(":"),
                description = (d.getOrNull(1) as? JsonPrimitive)?.content ?: "",
                exchange = (d.getOrNull(2) as? JsonPrimitive)?.content ?: sym.substringBefore(":"),
                market = market,
                close = (d.getOrNull(3) as? JsonPrimitive)?.doubleOrNull ?: 0.0,
                changePct = (d.getOrNull(4) as? JsonPrimitive)?.doubleOrNull,
                rating = rating,
                rsi = (d.getOrNull(6) as? JsonPrimitive)?.doubleOrNull,
            )
        }
    }

    /**
     * Direct On-Device Google Gemini Live API (`v1beta`) for `gemini-live-1` & `gemini-4-live`
     * with Free-Tier 65,000 TPM Sliding-Window enforcement and Automatic Multi-Model Gemini Fallback.
     *
     * Auto-Fallback Chain (before ever falling back to Local Quant):
     *  1. Primary selected Live model (`gemini-live-1` Live Interactions WS + Bidi WS, or `gemini-4-live` Bidi WS)
     *  2. Alternate Live model (`gemini-4-live` <-> `gemini-live-1`, still 65K TPM Free-Tier)
     *  3. Multi-model Gemini Interactions REST cascade (`gemini-helium` -> `gemini-4-hydrogen` ->
     *     `gemini-3.5-flash-lite` -> `gemini-4-neon` -> `gemini-3.1-flash-lite`) so a temporary 503/429
     *     spike on one model seamlessly switches to another live Gemini model!
     */
    data class GeminiDirectResult(
        val text: String?,
        val modelUsed: String,
        val tokensUsed: Int,
        val providerUsed: String = "gemini-live",
        val errorDetail: String? = null,
    )

    enum class GeminiTaskTier(val label: String) {
        PULSE_SIMPLE("Simple/Pulse"),
        LIVE_STANDARD("Live/Standard"),
        DEEP_QUANT("Deep Quant/SMC"),
    }

    fun classifyTaskTier(prompt: String, isPulse: Boolean = false, isConsolidation: Boolean = false): GeminiTaskTier {
        if (isPulse) return GeminiTaskTier.PULSE_SIMPLE
        if (isConsolidation) return GeminiTaskTier.DEEP_QUANT
        val p = prompt.trim()
        val lower = p.lowercase()
        val deepKeywords = listOf(
            "360", "smc", "order block", "fvg", "liquidity", "แผนเทรด", "กลยุทธ์", "วิเคราะห์เชิงปริมาณ",
            "ict", "entry", "stop loss", "take profit", "4-agent", "โครงสร้าง", "สภาพคล่อง", "sleep",
        )
        if (deepKeywords.any { lower.contains(it) } || p.length >= 140) return GeminiTaskTier.DEEP_QUANT
        if (p.length <= 24) return GeminiTaskTier.PULSE_SIMPLE
        return GeminiTaskTier.LIVE_STANDARD
    }

    companion object {
        private const val GEMINI_API_REVISION = "2026-05-20"

        /**
         * 100% Automatic Complexity-Based Free-Tier Routing Cascades (Zero Manual Model Picker!):
         *  - Spreads load across all Free-Tier quota buckets (∞ RPD Live + 500 RPD Flash-Lite + 20 RPD Flagship + 14.4K RPD Gemma 4)
         *  - Keeps `gemini-live-1` (20 RPD) strictly as LAST resort!
         *  - Excludes legacy/deprecated models (3.8-live / 2.5 / 2.0) and paid-only models (4-neon / 4-carbon).
         */
        private val CASCADE_PULSE_SIMPLE = listOf(
            "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
            "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
            "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD
            "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
            "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
        )

        private val CASCADE_LIVE_STANDARD = listOf(
            "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD (Primary Unlimited Live)
            "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
            "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
            "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
            "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
            "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
            "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
            "gemini-live-1",         //  5 RPM ·  65K TPM ·  20 RPD (Last Resort Live)
        )

        private val CASCADE_DEEP_QUANT = listOf(
            "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD (Fast & zero 503 congestion — ~6s for 2,600+ chars!)
            "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
            "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD
            "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
            "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
            "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
            "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
            "gemini-live-1",         //  5 RPM ·  65K TPM ·  20 RPD (Last Resort Live)
        )
    }

    private fun isFatalAuthError(message: String?): Boolean {
        val m = message?.lowercase().orEmpty()
        return m.contains("api_key_invalid") ||
            m.contains("api key not valid") ||
            m.contains("invalid api key") ||
            m.contains("http 401") ||
            m.contains("http 403") ||
            m.contains("permission_denied") ||
            m.contains("unauthenticated")
    }

    private fun extractInteractionsText(root: JsonObject): String? {
        // 1. Direct `output_text` if present
        (root["output_text"] as? JsonPrimitive)?.content?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }

        val collected = StringBuilder()

        // 2. Standard Interactions REST wire format: `outputs` array (skip `thought`, read `text`)
        (root["outputs"] as? JsonArray)?.forEach { el ->
            val item = el as? JsonObject ?: return@forEach
            val type = (item["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought") return@forEach
            val txt = (item["text"] as? JsonPrimitive)?.content
            if (!txt.isNullOrBlank()) {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(txt.trim())
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 3. Modern Interactions `steps` wire format (`model_output` -> `content` parts, or `text` step)
        (root["steps"] as? JsonArray)?.forEach { el ->
            val step = el as? JsonObject ?: return@forEach
            val type = (step["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
            if (type == "thought" || type == "user_input") return@forEach
            (step["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                if (collected.isNotEmpty()) collected.append("\n")
                collected.append(it.trim())
            }
            (step["content"] as? JsonArray)?.forEach { partEl ->
                val part = partEl as? JsonObject ?: return@forEach
                val pType = (part["type"] as? JsonPrimitive)?.content?.lowercase().orEmpty()
                if (pType != "thought") {
                    (part["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let {
                        if (collected.isNotEmpty()) collected.append("\n")
                        collected.append(it.trim())
                    }
                }
            }
        }
        if (collected.isNotEmpty()) return collected.toString()

        // 4. Standard generateContent fallback shape (`candidates[0].content.parts[].text`)
        val cands = root["candidates"] as? JsonArray
        val firstCand = cands?.firstOrNull() as? JsonObject
        val parts = (firstCand?.get("content") as? JsonObject)?.get("parts") as? JsonArray
        parts?.forEach { p ->
            val po = p as? JsonObject ?: return@forEach
            if ((po["thought"] as? JsonPrimitive)?.content == "true") return@forEach
            (po["text"] as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }?.let { collected.append(it) }
        }
        return collected.toString().trim().takeIf { it.isNotEmpty() }
    }

    private fun extractApiErrorMessage(raw: String): String {
        return runCatching {
            val obj = json.parseToJsonElement(raw).jsonObject
            val errObj = obj["error"] as? JsonObject
            val code = (errObj?.get("code") as? JsonPrimitive)?.content
            val msg = (errObj?.get("message") as? JsonPrimitive)?.content
            if (!msg.isNullOrBlank()) "${code ?: "ERR"}: $msg" else raw.take(180)
        }.getOrElse { raw.take(180) }
    }

    private fun decodeWsFrameText(frame: Frame): String? = when (frame) {
        is Frame.Text -> frame.readText()
        is Frame.Binary -> frame.readBytes().decodeToString()
        else -> null
    }

    /**
     * 100% Automatic Complexity-Based Free-Tier Gemini Router:
     * Classifies task complexity (`PULSE_SIMPLE`, `LIVE_STANDARD`, `DEEP_QUANT`), spreads usage across
     * Free-Tier quota buckets automatically, skips 429/503 models on cooldown in 0ms, and keeps
     * `gemini-live-1` (20 RPD) strictly as last resort!
     */
    suspend fun askGeminiAutoDirect(
        apiKey: String,
        systemInstruction: String,
        prompt: String,
        langCode: String = "th",
        voiceName: String = "Fola",
        tier: GeminiTaskTier = classifyTaskTier(prompt),
    ): GeminiDirectResult {
        val totalStart = currentTimeMillis()
        val cleanKey = apiKey.trim()
        if (cleanKey.isEmpty()) {
            AppLog.w(LogTags.GEMINI, "askGeminiAutoDirect skipped — no GEMINI_API_KEY configured")
            return GeminiDirectResult(
                text = null,
                modelUsed = "auto-free",
                tokensUsed = 0,
                providerUsed = "local-quant",
                errorDetail = "No GEMINI_API_KEY configured",
            )
        }

        val cascade = when (tier) {
            GeminiTaskTier.PULSE_SIMPLE -> CASCADE_PULSE_SIMPLE
            GeminiTaskTier.LIVE_STANDARD -> CASCADE_LIVE_STANDARD
            GeminiTaskTier.DEEP_QUANT -> CASCADE_DEEP_QUANT
        }
        val estTokens = ceil((systemInstruction.length + prompt.length) / 3.0).toInt() + 450
        val status = getTpmStatus()
        AppLog.i(
            LogTags.GEMINI,
            "=== Auto Free-Tier Router === tier=${tier.label} cascade=[${cascade.joinToString(" -> ")}] key=${maskSecret(cleanKey)} promptChars=${prompt.length} estTok=$estTokens tpm=${status.usedTpm}/${status.limitTpm}",
        )

        val errors = mutableListOf<String>()

        for ((idx, candidate) in cascade.withIndex()) {
            val isFallback = idx > 0
            val cooldownRem = isModelOnCooldown(candidate)
            if (cooldownRem != null) {
                AppLog.d(LogTags.GEMINI, "[Skip Cooldown] $candidate cooling down (${cooldownRem / 1000}s left)")
                continue
            }

            if (isLiveWsModel(candidate)) {
                val curTpm = getTpmStatus()
                if (curTpm.usedTpm + estTokens > (tpmLimit * 0.90).toInt()) {
                    AppLog.w(LogTags.GEMINI, "[Skip Live TPM] $candidate (${curTpm.usedTpm}/${curTpm.limitTpm}) -> trying next bucket")
                    errors.add("LiveTPM($candidate)")
                    continue
                }
                if (candidate == "gemini-live-1") {
                    AppLog.d(LogTags.GEMINI, "[Auto LiveWS] Trying $candidate (last-resort fallback=$isFallback)")
                    val res = runCatching {
                        callLiveInteractionsWs(cleanKey, candidate, systemInstruction, prompt, langCode, voiceName, estTokens)
                    }.onFailure {
                        AppLog.w(LogTags.GEMINI, "[Auto LiveWS] FAILED ($candidate): ${it.message}")
                        noteModelErrorCooldown(candidate, it.message)
                        errors.add("LiveWS($candidate): ${it.message}")
                    }.getOrNull()
                    if (res != null) {
                        recordTokens(res.second)
                        val label = "$candidate (Auto · ${tier.label})"
                        AppLog.i(LogTags.GEMINI, "[Auto LiveWS] SUCCESS | $label chars=${res.first.length} tok=${res.second} totalMs=${currentTimeMillis() - totalStart}")
                        return GeminiDirectResult(res.first, label, res.second, providerUsed = "gemini-auto")
                    }
                    if (errors.lastOrNull()?.let { isFatalAuthError(it) } == true) break
                    if (isModelOnCooldown(candidate) != null) continue
                }

                AppLog.d(LogTags.GEMINI, "[Auto BidiWS] Trying $candidate (fallback=$isFallback)")
                val bidiRes = runCatching {
                    callBidiGenerateContentWs(cleanKey, candidate, systemInstruction, prompt, estTokens, voiceName = voiceName, useTextModality = false)
                }.onFailure {
                    AppLog.w(LogTags.GEMINI, "[Auto BidiWS] FAILED ($candidate): ${it.message}")
                    noteModelErrorCooldown(candidate, it.message)
                    errors.add("BidiWS($candidate): ${it.message}")
                }.getOrNull()
                if (bidiRes != null) {
                    recordTokens(bidiRes.second)
                    val label = "$candidate (Auto · ${tier.label})"
                    AppLog.i(LogTags.GEMINI, "[Auto BidiWS] SUCCESS | $label chars=${bidiRes.first.length} tok=${bidiRes.second} totalMs=${currentTimeMillis() - totalStart}")
                    return GeminiDirectResult(bidiRes.first, label, bidiRes.second, providerUsed = "gemini-auto")
                }
                if (errors.lastOrNull()?.let { isFatalAuthError(it) } == true) break
            } else {
                AppLog.d(LogTags.GEMINI, "[Auto REST] Trying $candidate (fallback=$isFallback)")
                val restRes = runCatching {
                    callInteractionsRest(cleanKey, candidate, systemInstruction, prompt, estTokens)
                }.onFailure {
                    AppLog.w(LogTags.GEMINI, "[Auto REST] FAILED ($candidate): ${it.message}")
                    noteModelErrorCooldown(candidate, it.message)
                    errors.add("REST($candidate): ${it.message}")
                }.getOrNull()
                if (restRes != null) {
                    recordTokens(restRes.second)
                    val tag = if (isFallback) "Auto-Fallback" else "Auto · ${tier.label}"
                    val label = "$candidate ($tag)"
                    AppLog.i(LogTags.GEMINI, "[Auto REST] SUCCESS | $label chars=${restRes.first.length} tok=${restRes.second} totalMs=${currentTimeMillis() - totalStart}")
                    return GeminiDirectResult(restRes.first, label, restRes.second, providerUsed = "gemini-auto")
                }
                if (errors.lastOrNull()?.let { isFatalAuthError(it) } == true) break
            }
        }

        val summary = errors.takeLast(3).joinToString(" | ").take(360)
        AppLog.e(LogTags.GEMINI, "ALL Auto Free-Tier Gemini models exhausted after ${currentTimeMillis() - totalStart}ms — falling back to Local Quant | errors=$summary")
        return GeminiDirectResult(
            text = null,
            modelUsed = "auto-free",
            tokensUsed = 0,
            providerUsed = "local-quant",
            errorDetail = summary,
        )
    }

    /** Backwards-compatible wrapper that delegates straight to the 100% Automatic Complexity Router. */
    suspend fun askGeminiLiveDirect(
        apiKey: String,
        @Suppress("UNUSED_PARAMETER") requestedModel: String,
        systemInstruction: String,
        prompt: String,
        langCode: String = "th",
        preferHighQuota: Boolean = false,
    ): GeminiDirectResult = askGeminiAutoDirect(
        apiKey = apiKey,
        systemInstruction = systemInstruction,
        prompt = prompt,
        langCode = langCode,
        tier = if (preferHighQuota) GeminiTaskTier.PULSE_SIMPLE else classifyTaskTier(prompt),
    )

    private fun langCodeToBcp47(langCode: String): String = when (langCode.lowercase()) {
        "th" -> "th-TH"
        "zh" -> "zh-CN"
        "vi" -> "vi-VN"
        "id" -> "id-ID"
        else -> "en-US"
    }

    private suspend fun callLiveInteractionsWs(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        langCode: String,
        voiceName: String = "Fola",
        estTokens: Int,
    ): Pair<String, Int> {
        // Step A: Create live interaction (`store: false`, `v1beta`, lowercase `thinking_level`, array `speech_config`)
        val createBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("generation_config", buildJsonObject {
                put("thinking_level", "minimal")
                put("speech_config", buildJsonArray {
                    add(buildJsonObject {
                        put("voice", voiceName.ifBlank { "Fola" })
                        put("language", langCodeToBcp47(langCode))
                    })
                })
            })
        }.toString()

        val t0 = currentTimeMillis()
        val createResp = withTimeout(10_000L) {
            client.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(createBody)
            }
        }
        val createRaw = createResp.bodyAsText()
        AppLog.d(LogTags.GEMINI, "LiveWS($model) POST /v1beta/interactions -> HTTP ${createResp.status.value} (${currentTimeMillis() - t0}ms)")
        if (createResp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${createResp.status.value} ${extractApiErrorMessage(createRaw)}")
        }
        val interactionId = (json.parseToJsonElement(createRaw).jsonObject["id"] as? JsonPrimitive)?.contentOrNull
            ?: throw IllegalStateException("No interaction id returned")
        AppLog.d(LogTags.GEMINI, "LiveWS($model) created interactionId=${interactionId.take(24)}..., opening WSS")

        // Step B: Connect WebSocket to `/v1beta/interactions/live` with `api-revision` header & unwrap `{ "events": [...] }` batches!
        val directText = StringBuilder()
        val transcriptMap = linkedMapOf<String, String>()
        var usageTokens = 0
        var fatalError: String? = null
        var frameCount = 0
        var firstChunkMs = -1L

        withTimeoutOrNull(75_000L) {
            client.webSocket(
                urlString = "wss://generativelanguage.googleapis.com/v1beta/interactions/live",
                request = {
                    header("x-goog-api-key", apiKey)
                    header("api-revision", GEMINI_API_REVISION)
                },
            ) {
                AppLog.d(LogTags.GEMINI, "LiveWS($model) WSS connected (${currentTimeMillis() - t0}ms), sending interaction.connect")
                send(
                    Frame.Text(
                        buildJsonObject {
                            put("event_type", "interaction.connect")
                            put("id", interactionId)
                        }.toString(),
                    ),
                )

                var sentTurn = false
                var audioStopped = false
                var finished = false
                while (!finished) {
                    val hasOutput = directText.isNotEmpty() || transcriptMap.isNotEmpty()
                    val frameWaitMs = when {
                        audioStopped && hasOutput -> 2_500L
                        hasOutput -> 8_000L
                        else -> 12_000L
                    }
                    val recv = withTimeoutOrNull(frameWaitMs) { incoming.receiveCatching() }
                    if (recv == null) {
                        AppLog.d(LogTags.GEMINI, "LiveWS($model) frameWait=${frameWaitMs}ms expired (audioStopped=$audioStopped, frames=$frameCount, chars=${directText.length + transcriptMap.values.sumOf { it.length }})")
                        break
                    }
                    val frame = recv.getOrNull()
                    if (frame == null) {
                        AppLog.d(LogTags.GEMINI, "LiveWS($model) incoming channel closed (frames=$frameCount)")
                        break
                    }
                    frameCount++
                    val rawTxt = decodeWsFrameText(frame) ?: continue
                    val rootObj = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue
                    // CRITICAL: Live Interactions WS can wrap server events inside `{ "events": [ ... ] }` batches!
                    val events = (rootObj["events"] as? JsonArray)?.mapNotNull { it as? JsonObject } ?: listOf(rootObj)

                    for (ev in events) {
                        val evType = (ev["event_type"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                        if ((evType == "interaction.connected" || evType == "interaction.created") && !sentTurn) {
                            sentTurn = true
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) event=$evType -> sending text input (${prompt.length} chars)")
                            send(
                                Frame.Text(
                                    buildJsonObject {
                                        put("event_type", "input")
                                        put("content", buildJsonArray {
                                            add(buildJsonObject {
                                                put("type", "text")
                                                put("text", prompt)
                                            })
                                        })
                                        put("mode", "queue")
                                    }.toString(),
                                ),
                            )
                        } else if (evType == "error") {
                            val errObj = ev["error"] as? JsonObject
                            fatalError = (errObj?.get("message") as? JsonPrimitive)?.contentOrNull ?: rawTxt.take(180)
                            AppLog.w(LogTags.GEMINI, "LiveWS($model) server error event: $fatalError")
                            finished = true
                            break
                        } else if (evType == "output.transcript.delta" || evType == "output.transcript.stop") {
                            val src = (ev["source"] as? JsonPrimitive)?.contentOrNull ?: "model"
                            val tid = (ev["transcript_id"] as? JsonPrimitive)?.contentOrNull ?: "main"
                            val chunk = (ev["text"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            if (src == "model" && chunk.isNotEmpty()) {
                                if (firstChunkMs < 0L) {
                                    firstChunkMs = currentTimeMillis() - t0
                                    AppLog.d(LogTags.GEMINI, "LiveWS($model) first transcript chunk at ${firstChunkMs}ms")
                                }
                                val prev = transcriptMap[tid].orEmpty()
                                transcriptMap[tid] = if (evType == "output.transcript.delta") prev + chunk else if (chunk.length >= prev.length) chunk else prev
                            }
                        } else if (evType == "step.delta") {
                            val delta = ev["delta"] as? JsonObject
                            val dType = (delta?.get("type") as? JsonPrimitive)?.contentOrNull
                            val chunk = (delta?.get("text") as? JsonPrimitive)?.contentOrNull
                            if (dType == "text" && !chunk.isNullOrEmpty()) {
                                if (firstChunkMs < 0L) {
                                    firstChunkMs = currentTimeMillis() - t0
                                    AppLog.d(LogTags.GEMINI, "LiveWS($model) first text delta at ${firstChunkMs}ms")
                                }
                                directText.append(chunk)
                            }
                        } else if (evType == "output.audio.stop") {
                            // Do NOT break immediately — trailing output.transcript.stop may arrive right after!
                            audioStopped = true
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) output.audio.stop at ${currentTimeMillis() - t0}ms (draining transcript up to 2.5s)")
                        } else if (evType == "interaction.status_update") {
                            val u = ev["usage"] as? JsonObject
                            val tot = (u?.get("total_tokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                                ?: (u?.get("totalTokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                            if (tot != null && tot > 0) usageTokens = tot
                            val st = (ev["status"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) status_update=$st usage=$usageTokens")
                            if (st == "idle" || st == "completed") {
                                if (directText.isNotEmpty() || transcriptMap.isNotEmpty()) {
                                    finished = true
                                    break
                                }
                            } else if (st == "failed" || st == "cancelled") {
                                fatalError = "Live interaction status=$st"
                                finished = true
                                break
                            }
                        } else if (evType == "interaction.completed" || evType == "interaction.cancelled") {
                            AppLog.d(LogTags.GEMINI, "LiveWS($model) terminal event=$evType")
                            finished = true
                            break
                        }
                    }
                }
            }
        }

        val finalText = directText.toString().trim().ifEmpty { transcriptMap.values.joinToString(" ").trim() }
        AppLog.d(LogTags.GEMINI, "LiveWS($model) done | frames=$frameCount firstChunkMs=$firstChunkMs finalChars=${finalText.length} elapsed=${currentTimeMillis() - t0}ms")
        if (finalText.isNotEmpty()) {
            return finalText to (if (usageTokens > 0) usageTokens else estTokens)
        }
        throw IllegalStateException(fatalError ?: "Live WS timed out / empty")
    }

    private suspend fun callBidiGenerateContentWs(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        estTokens: Int,
        voiceName: String = "Fola",
        useTextModality: Boolean = false,
    ): Pair<String, Int> {
        val t0 = currentTimeMillis()
        val modeLabel = if (useTextModality) "TEXT" else "AUDIO"
        val directText = StringBuilder()
        val transcriptText = StringBuilder()
        var usageTokens = 0
        var closeError: String? = null
        var frameCount = 0
        var firstChunkMs = -1L
        val wsUrl = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=$apiKey"

        withTimeoutOrNull(75_000L) {
            client.webSocket(wsUrl) {
                AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) connected (${currentTimeMillis() - t0}ms), sending setup")
                val setupFrame = buildJsonObject {
                    put("setup", buildJsonObject {
                        put("model", "models/$model")
                        put("generationConfig", buildJsonObject {
                            put("responseModalities", buildJsonArray { add(modeLabel) })
                            put("thinkingConfig", buildJsonObject { put("thinkingLevel", "MINIMAL") })
                            if (!useTextModality) {
                                put("speechConfig", buildJsonObject {
                                    put("voiceConfig", buildJsonObject {
                                        put("prebuiltVoiceConfig", buildJsonObject { put("voiceName", voiceName.ifBlank { "Fola" }) })
                                    })
                                })
                            }
                        })
                        if (!useTextModality) {
                            put("outputAudioTranscription", buildJsonObject {})
                        }
                        put("systemInstruction", buildJsonObject {
                            put("parts", buildJsonArray {
                                add(buildJsonObject { put("text", systemInstruction) })
                            })
                        })
                    })
                }.toString()
                send(Frame.Text(setupFrame))

                var sentInput = false
                var generationCompleteSeen = false
                while (true) {
                    val hasOutput = directText.isNotEmpty() || transcriptText.isNotEmpty()
                    // Smart per-frame timeout:
                    //  - Fail fast (12s) if stalled before first token
                    //  - Allow uninterrupted streaming (8s/frame) while model is generating long Quant analysis
                    //  - After `generationComplete: true`, drain trailing `outputTranscription` chunks for 2.5s
                    //    so sentences are NEVER cut off mid-word while avoiding 20s+ playback waits!
                    val frameWaitMs = when {
                        generationCompleteSeen && hasOutput -> 2_500L
                        hasOutput -> 8_000L
                        else -> 12_000L
                    }
                    val recv = withTimeoutOrNull(frameWaitMs) { incoming.receiveCatching() }
                    if (recv == null) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) frameWait=${frameWaitMs}ms expired (genDone=$generationCompleteSeen, frames=$frameCount, direct=${directText.length}, transcript=${transcriptText.length})")
                        break
                    }
                    val frame = recv.getOrNull()
                    if (frame == null) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) channel closed (frames=$frameCount, direct=${directText.length}, transcript=${transcriptText.length})")
                        break
                    }
                    frameCount++

                    // CRITICAL: Google BidiGenerateContent sends UTF-8 JSON inside Frame.Binary!
                    val rawTxt = decodeWsFrameText(frame) ?: continue
                    val msg = runCatching { json.parseToJsonElement(rawTxt).jsonObject }.getOrNull() ?: continue

                    if (msg.containsKey("setupComplete") && !sentInput) {
                        sentInput = true
                        val inputType = if (model == "gemini-4-live") "clientContent(turnComplete=true)" else "realtimeInput.text"
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) setupComplete (${currentTimeMillis() - t0}ms) -> sending $inputType (${prompt.length} chars)")
                        // On gemini-4-live, clientContent with turnComplete=true triggers generation immediately without VAD delay;
                        // on gemini-live-1, realtimeInput.text triggers an immediate text turn.
                        val inputFrame = if (model == "gemini-4-live") {
                            buildJsonObject {
                                put("clientContent", buildJsonObject {
                                    put("turns", buildJsonArray {
                                        add(buildJsonObject {
                                            put("role", "user")
                                            put("parts", buildJsonArray {
                                                add(buildJsonObject { put("text", prompt) })
                                            })
                                        })
                                    })
                                    put("turnComplete", true)
                                })
                            }.toString()
                        } else {
                            buildJsonObject {
                                put("realtimeInput", buildJsonObject { put("text", prompt) })
                            }.toString()
                        }
                        send(Frame.Text(inputFrame))
                    }

                    val usage = msg["usageMetadata"] as? JsonObject
                    val tot = (usage?.get("totalTokenCount") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
                    if (tot != null && tot > 0) usageTokens = tot

                    val sc = msg["serverContent"] as? JsonObject ?: continue
                    val parts = (sc["modelTurn"] as? JsonObject)?.get("parts") as? JsonArray
                    parts?.forEach { p ->
                        val po = p as? JsonObject ?: return@forEach
                        if ((po["thought"] as? JsonPrimitive)?.contentOrNull == "true") return@forEach
                        val t = (po["text"] as? JsonPrimitive)?.contentOrNull
                        if (!t.isNullOrEmpty()) {
                            if (firstChunkMs < 0L) {
                                firstChunkMs = currentTimeMillis() - t0
                                AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) first direct text at ${firstChunkMs}ms")
                            }
                            directText.append(t)
                        }
                    }
                    val outTr = ((sc["outputTranscription"] as? JsonObject)?.get("text") as? JsonPrimitive)?.contentOrNull
                    if (!outTr.isNullOrEmpty()) {
                        if (firstChunkMs < 0L) {
                            firstChunkMs = currentTimeMillis() - t0
                            AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) first transcript chunk at ${firstChunkMs}ms")
                        }
                        transcriptText.append(outTr)
                    }

                    if ((sc["generationComplete"] as? JsonPrimitive)?.contentOrNull == "true" && !generationCompleteSeen) {
                        generationCompleteSeen = true
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) generationComplete=true at ${currentTimeMillis() - t0}ms (chars=${directText.length + transcriptText.length})")
                    }
                    val turnComplete = (sc["turnComplete"] as? JsonPrimitive)?.contentOrNull == "true"
                    val interactionStatus = (sc["interactionStatus"] as? JsonPrimitive)?.contentOrNull
                    val turnDone = turnComplete || interactionStatus == "IDLE"
                    if (turnDone && (directText.isNotEmpty() || transcriptText.isNotEmpty())) {
                        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) turnDone (turnComplete=$turnComplete status=$interactionStatus) at ${currentTimeMillis() - t0}ms")
                        break
                    }
                }

                if (directText.isEmpty() && transcriptText.isEmpty()) {
                    val reason = withTimeoutOrNull(1_000L) { closeReason.await() }
                    if (reason != null) {
                        closeError = "WS closed ${reason.code}: ${reason.message}"
                        AppLog.w(LogTags.GEMINI, "BidiWS($model/$modeLabel) $closeError")
                    }
                }
            }
        }

        val finalText = directText.toString().trim().ifEmpty { transcriptText.toString().trim() }
        AppLog.d(LogTags.GEMINI, "BidiWS($model/$modeLabel) finished | frames=$frameCount firstChunkMs=$firstChunkMs directChars=${directText.length} transcriptChars=${transcriptText.length} tok=$usageTokens elapsed=${currentTimeMillis() - t0}ms")
        if (finalText.isNotEmpty()) {
            return finalText to (if (usageTokens > 0) usageTokens else estTokens)
        }
        throw IllegalStateException(closeError ?: "Timed out waiting for response")
    }

    private suspend fun callInteractionsRest(
        apiKey: String,
        model: String,
        systemInstruction: String,
        prompt: String,
        estTokens: Int,
    ): Pair<String, Int> {
        val t0 = currentTimeMillis()
        val reqBody = buildJsonObject {
            put("model", model)
            put("store", false)
            put("system_instruction", systemInstruction)
            put("input", prompt)
            if (model == "gemini-helium" || model == "gemini-4-hydrogen") {
                put("generation_config", buildJsonObject { put("thinking_level", "low") })
            }
        }.toString()
        val timeoutMs = if (model == "gemini-helium" || model == "gemini-4-hydrogen") 16_000L else 14_000L
        val resp = withTimeout(timeoutMs) {
            client.post("https://generativelanguage.googleapis.com/v1beta/interactions") {
                contentType(ContentType.Application.Json)
                header("x-goog-api-key", apiKey)
                setBody(reqBody)
            }
        }
        val raw = resp.bodyAsText()
        AppLog.d(LogTags.GEMINI, "REST($model) HTTP ${resp.status.value} (${currentTimeMillis() - t0}ms, body=${raw.length}B)")
        if (resp.status.value !in 200..299) {
            throw IllegalStateException("HTTP ${resp.status.value} ${extractApiErrorMessage(raw)}")
        }
        val root = json.parseToJsonElement(raw).jsonObject
        val text = extractInteractionsText(root)
            ?: throw IllegalStateException("Could not parse text from Interactions response")
        val usage = root["usage"] as? JsonObject
        val tot = (usage?.get("total_tokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: (usage?.get("totalTokens") as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
            ?: estTokens
        return text to tot
    }

    /**
     * Fetches the latest published GitHub Release metadata (including APK asset download URL)
     * from `https://api.github.com/repos/skyliner2008/LuxAlgo-AI-PersonalAIBot/releases/latest`.
     */
    suspend fun fetchLatestGitHubRelease(): Result<AppReleaseInfo> = runCatching {
        val t0 = currentTimeMillis()
        val resp = withTimeout(12_000L) {
            client.get(AppUpdateHelper.LATEST_RELEASE_API) {
                header("Accept", "application/vnd.github+json")
                header("User-Agent", "PersonalAIBot-Trading")
            }
        }
        val raw = resp.bodyAsText()
        AppLog.i(LogTags.APP, "GitHub Releases check HTTP ${resp.status.value} (${currentTimeMillis() - t0}ms)")
        if (resp.status.value == 404) {
            error("No published GitHub Release found yet")
        }
        if (resp.status.value !in 200..299) {
            error("GitHub API HTTP ${resp.status.value}")
        }
        AppUpdateHelper.parseGitHubReleaseJson(raw, json)
            ?: error("Could not parse GitHub Release payload")
    }
}
