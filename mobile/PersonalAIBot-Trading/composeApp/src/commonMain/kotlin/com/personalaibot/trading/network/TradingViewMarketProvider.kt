package com.personalaibot.trading.network

import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.IntelSummarySnapshot
import com.personalaibot.trading.model.TradingViewSearchResult
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/**
 * Focused TradingView Symbol Search v3 & Global/Market Scanner provider.
 * Uses [MarketProviderCircuitBreaker] so degraded endpoints fail over immediately.
 * Extracted from `StandaloneMarketClient` in Cycle 304.
 */
internal class TradingViewMarketProvider(
    private val client: HttpClient,
    private val json: Json,
    private val circuitBreaker: MarketProviderCircuitBreaker,
) {
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    suspend fun searchDirect(query: String, limit: Int = 18): List<TradingViewSearchResult> {
        val q = HIDDEN_CHARS_RE.replace(query, "").trim()
        if (q.isEmpty()) return emptyList()
        val t0 = currentTimeMillis()
        AppLog.d(LogTags.MARKET, "searchTradingViewDirect start | query='$q' limit=$limit")

        val exchangeFilter = if (q.contains(":")) q.substringBefore(":").uppercase().trim() else ""
        val symbolText = if (q.contains(":")) q.substringAfter(":").trim() else q

        val v3Results = if (!circuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_V3)) {
            runCatching {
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
                val symbolsArr = ((json.parseToJsonElement(raw) as? JsonObject)?.get("symbols") as? JsonArray) ?: return@runCatching emptyList()
                val parsed = symbolsArr.mapNotNull { el ->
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
                circuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_V3)
                parsed
            }.onFailure {
                val tripped = circuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_V3)
                AppLog.w(
                    LogTags.MARKET,
                    "TradingView symbol_search/v3 failed for '$q': ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}",
                )
            }.getOrDefault(emptyList())
        } else {
            emptyList()
        }

        val candidates = if (v3Results.isNotEmpty()) {
            v3Results
        } else if (!circuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)) {
            val fallback = mutableListOf<TradingViewSearchResult>()
            for (mkt in listOf("cfd", "forex", "crypto", "america", "thailand")) {
                fallback.addAll(runCatching { queryScanner(mkt, q, 6) }.getOrDefault(emptyList()))
            }
            if (fallback.isNotEmpty()) circuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)
            fallback
        } else {
            emptyList()
        }

        if (candidates.isEmpty()) {
            AppLog.w(LogTags.MARKET, "searchTradingViewDirect EMPTY for '$q' (${currentTimeMillis() - t0}ms)")
            return emptyList()
        }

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

        val quoteMap = runCatching {
            fetchGlobalQuotes(ranked.map { it.symbol })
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

    suspend fun fetchGlobalQuotes(tickers: List<String>): Map<String, StandaloneMarketClient.LiveQuoteUpdate> {
        if (tickers.isEmpty()) return emptyMap()
        if (circuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)) return emptyMap()
        val normalized = tickers.map { t ->
            val u = HIDDEN_CHARS_RE.replace(t, "").uppercase().trim()
            if (u.contains(":")) u else if (u.endsWith("USDT")) "BINANCE:$u" else u
        }.filter { it.isNotEmpty() }.distinct()
        if (normalized.isEmpty()) return emptyMap()
        val body = buildJsonObject {
            put("symbols", buildJsonObject {
                put("tickers", buildJsonArray { normalized.forEach { add(it) } })
            })
            put("columns", buildJsonArray {
                add("close"); add("change"); add("Recommend.All"); add("bid"); add("ask")
            })
        }.toString()
        val raw = runCatching {
            client.post("https://scanner.tradingview.com/global/scan") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }.bodyAsText()
        }.onFailure {
            val tripped = circuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)
            if (tripped) AppLog.w(LogTags.MARKET, "TradingView global scan tripped [CIRCUIT OPEN 45s]: ${it.message}")
        }.getOrThrow()
        circuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)

        val data = ((json.parseToJsonElement(raw) as? JsonObject)?.get("data") as? JsonArray) ?: return emptyMap()
        val out = mutableMapOf<String, StandaloneMarketClient.LiveQuoteUpdate>()
        for (el in data) {
            val row = el as? JsonObject ?: continue
            val sym = (row["s"] as? JsonPrimitive)?.content?.uppercase() ?: continue
            val d = row["d"] as? JsonArray ?: continue
            val close = (d.getOrNull(0) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val chg = (d.getOrNull(1) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() } ?: 0.0
            val rec = (d.getOrNull(2) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() } ?: 0.0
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
            val q = StandaloneMarketClient.LiveQuoteUpdate(price = close, changePct = chg, bid = validBid, ask = validAsk, rating = rating)
            out[sym] = q
            out[sym.substringAfter(":")] = q
        }
        return out
    }

    suspend fun fetchTaDirect(symbol: String): IntelSummarySnapshot? {
        if (circuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)) return null
        val upper = HIDDEN_CHARS_RE.replace(symbol, "").uppercase().trim()
        if (upper.isEmpty()) return null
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
        val raw = runCatching {
            client.post("https://scanner.tradingview.com/$mkt/scan") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }.bodyAsText()
        }.onFailure {
            val tripped = circuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)
            if (tripped) AppLog.w(LogTags.MARKET, "TradingView TA scan tripped [CIRCUIT OPEN 45s]: ${it.message}")
        }.getOrThrow()
        circuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)

        val row = (((json.parseToJsonElement(raw) as? JsonObject)?.get("data") as? JsonArray)?.firstOrNull() as? JsonObject)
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

    suspend fun fetchBatchQuotes(market: String, tickers: List<String>): Map<String, Pair<Double, Double>> {
        if (tickers.isEmpty()) return emptyMap()
        if (circuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)) return emptyMap()
        val body = buildJsonObject {
            put("symbols", buildJsonObject {
                put("tickers", buildJsonArray { tickers.forEach { add(it) } })
            })
            put("columns", buildJsonArray { add("close"); add("change") })
        }.toString()
        val raw = runCatching {
            client.post("https://scanner.tradingview.com/$market/scan") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }.bodyAsText()
        }.onFailure {
            val tripped = circuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)
            if (tripped) AppLog.w(LogTags.MARKET, "TradingView batch scan tripped [CIRCUIT OPEN 45s]: ${it.message}")
        }.getOrThrow()
        circuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_TRADINGVIEW_SCAN)

        val data = ((json.parseToJsonElement(raw) as? JsonObject)?.get("data") as? JsonArray) ?: return emptyMap()
        val out = mutableMapOf<String, Pair<Double, Double>>()
        for (el in data) {
            val row = el as? JsonObject ?: continue
            val sym = (row["s"] as? JsonPrimitive)?.content ?: continue
            val d = row["d"] as? JsonArray ?: continue
            val close = (d.getOrNull(0) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val chg = (d.getOrNull(1) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() } ?: 0.0
            out[sym.uppercase()] = close to chg
        }
        return out
    }

    private suspend fun queryScanner(market: String, query: String, limit: Int): List<TradingViewSearchResult> {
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
        val data = ((json.parseToJsonElement(raw) as? JsonObject)?.get("data") as? JsonArray) ?: return emptyList()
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
}
