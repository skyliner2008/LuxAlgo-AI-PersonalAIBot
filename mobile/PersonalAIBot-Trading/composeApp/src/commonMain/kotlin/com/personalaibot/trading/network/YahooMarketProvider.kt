package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

/**
 * Focused Yahoo Finance Chart API provider (Forex, Gold/Silver, US Equities, Thai SET, Crypto fallback).
 * Extracted from `StandaloneMarketClient` in Cycle 304.
 */
internal class YahooMarketProvider(
    private val client: HttpClient,
    private val json: Json,
) {
    suspend fun fetchBars(yahooSym: String, timeframe: String): List<MarketBar> {
        val cleanSym = HIDDEN_CHARS_RE.replace(yahooSym, "").trim()
        if (cleanSym.isEmpty()) return emptyList()
        val normTf = HIDDEN_CHARS_RE.replace(timeframe, "").trim().lowercase()
        val interval = yahooIntervalFor(normTf)
        val range = when (normTf) {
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
        val raw = client.get("https://query1.finance.yahoo.com/v8/finance/chart/$cleanSym") {
            parameter("interval", interval)
            parameter("range", range)
            header("User-Agent", "Mozilla/5.0")
        }.bodyAsText()
        return parseChartBars(raw, timeframe)
    }

    suspend fun fetchBarsPeriod(
        yahooSym: String,
        timeframe: String,
        period1Sec: Long,
        period2Sec: Long,
    ): List<MarketBar> {
        val cleanSym = HIDDEN_CHARS_RE.replace(yahooSym, "").trim()
        if (cleanSym.isEmpty() || period1Sec <= 0L || period2Sec < period1Sec) return emptyList()
        val interval = yahooIntervalFor(timeframe)
        val raw = client.get("https://query1.finance.yahoo.com/v8/finance/chart/$cleanSym") {
            parameter("interval", interval)
            parameter("period1", period1Sec)
            parameter("period2", period2Sec)
            header("User-Agent", "Mozilla/5.0")
        }.bodyAsText()
        return parseChartBars(raw, timeframe)
    }

    private fun parseChartBars(raw: String, timeframe: String): List<MarketBar> {
        val root = (json.parseToJsonElement(raw) as? JsonObject) ?: return emptyList()
        val result = (((root["chart"] as? JsonObject)?.get("result") as? JsonArray)?.firstOrNull() as? JsonObject)
            ?: return emptyList()
        val timestamps = result["timestamp"] as? JsonArray ?: return emptyList()
        val quote = (((result["indicators"] as? JsonObject)?.get("quote") as? JsonArray)?.firstOrNull() as? JsonObject)
            ?: return emptyList()
        val opens = quote["open"] as? JsonArray ?: return emptyList()
        val highs = quote["high"] as? JsonArray ?: return emptyList()
        val lows = quote["low"] as? JsonArray ?: return emptyList()
        val closes = quote["close"] as? JsonArray ?: return emptyList()
        val vols = quote["volume"] as? JsonArray

        val out = ArrayList<MarketBar>(timestamps.size)
        for (i in timestamps.indices) {
            val t = (timestamps[i] as? JsonPrimitive)?.longOrNull?.takeIf { it in 1L..8_640_000_000_000L } ?: continue
            val o = (opens.getOrNull(i) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val h = (highs.getOrNull(i) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val l = (lows.getOrNull(i) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val c = (closes.getOrNull(i) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it > 0.0 } ?: continue
            val v = (vols?.getOrNull(i) as? JsonPrimitive)?.doubleOrNull?.takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
            out.add(MarketBar(time = t * 1000L, open = o, high = h, low = l, close = c, volume = v))
        }
        val clean = MarketBarNormalizer.sanitize(out)
        return when (HIDDEN_CHARS_RE.replace(timeframe, "").trim().lowercase()) {
            "2h" -> MarketBarNormalizer.aggregateToTimeframe(clean, 2L * 3_600_000L)
            "4h" -> MarketBarNormalizer.aggregateToTimeframe(clean, 4L * 3_600_000L)
            else -> clean
        }
    }

    companion object {
        private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

        fun mapToYahooTicker(upper: String): String {
            val clean = HIDDEN_CHARS_RE.replace(upper, "").trim().uppercase()
            val exch = if (clean.contains(":")) clean.substringBefore(":") else ""
            val bare = clean.substringAfter(":")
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

        fun yahooIntervalFor(timeframe: String): String = when (HIDDEN_CHARS_RE.replace(timeframe, "").trim().lowercase()) {
            "1m" -> "1m"
            "3m", "5m" -> "5m"
            "15m" -> "15m"
            "30m" -> "30m"
            "1h", "2h", "4h" -> "60m"
            "1d" -> "1d"
            "1w" -> "1wk"
            else -> "15m"
        }
    }
}
