package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * Focused Binance Public REST provider (live OHLCV klines + 24h ticker batch quotes).
 * Extracted from `StandaloneMarketClient` in Cycle 304.
 */
internal class BinanceMarketProvider(
    private val client: HttpClient,
    private val json: Json,
) {
    suspend fun fetchKlines(
        binanceSym: String,
        timeframe: String,
        limit: Int,
        endTimeMs: Long? = null,
    ): List<MarketBar> {
        val cleanSym = MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(binanceSym, "").trim().uppercase()
        if (cleanSym.isEmpty()) return emptyList()
        val normTf = MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(timeframe, "").trim().lowercase()
        val interval = when (normTf) {
            "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w" -> normTf
            else -> "15m"
        }
        val raw = client.get("https://api.binance.com/api/v3/klines") {
            parameter("symbol", cleanSym)
            parameter("interval", interval)
            parameter("limit", limit.coerceIn(30, 1000))
            if (endTimeMs != null && endTimeMs > 0L) {
                parameter("endTime", endTimeMs)
            }
        }.bodyAsText()
        val arr = (json.parseToJsonElement(raw) as? JsonArray) ?: return emptyList()
        val parsed = arr.mapNotNull { rowEl ->
            val r = rowEl as? JsonArray ?: return@mapNotNull null
            if (r.size < 6) return@mapNotNull null
            val time = (r[0] as? JsonPrimitive)?.longOrNull?.takeIf { it > 0L } ?: return@mapNotNull null
            val open = (r[1] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return@mapNotNull null
            val high = (r[2] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return@mapNotNull null
            val low = (r[3] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return@mapNotNull null
            val close = (r[4] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: return@mapNotNull null
            val volume = (r[5] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
            MarketBar(
                time = time,
                open = open,
                high = high,
                low = low,
                close = close,
                volume = volume,
            )
        }
        return MarketBarNormalizer.sanitize(parsed)
    }

    suspend fun fetchTickers(symbols: List<String>): Map<String, StandaloneMarketClient.LiveQuoteUpdate> {
        if (symbols.isEmpty()) return emptyMap()
        val clean = symbols.map {
            MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(it, "").trim().uppercase().substringAfter(":")
        }.filter { it.length > 4 && it.endsWith("USDT") }.distinct()
        if (clean.isEmpty()) return emptyMap()
        val queryJson = clean.joinToString(",", "[", "]") { "\"$it\"" }
        val raw = client.get("https://api.binance.com/api/v3/ticker/24hr") {
            parameter("symbols", queryJson)
        }.bodyAsText()
        val arr = (json.parseToJsonElement(raw) as? JsonArray) ?: return emptyMap()
        val out = mutableMapOf<String, StandaloneMarketClient.LiveQuoteUpdate>()
        for (el in arr) {
            val o = el as? JsonObject ?: continue
            val sym = MarketBarNormalizer.HIDDEN_TF_CHARS_RE
                .replace((o["symbol"] as? JsonPrimitive)?.content ?: continue, "")
                .trim()
                .uppercase()
            if (sym.isEmpty()) continue
            val px = (o["lastPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val pct = (o["priceChangePercent"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() } ?: 0.0
            val bid = (o["bidPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            val ask = (o["askPrice"] as? JsonPrimitive)?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            val validAsk = if (bid != null && ask != null && ask >= bid) ask else null
            val validBid = if (validAsk != null) bid else null
            out[sym] = StandaloneMarketClient.LiveQuoteUpdate(price = px, changePct = pct, bid = validBid, ask = validAsk)
        }
        return out
    }
}
