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

    private val providerCircuitBreaker = MarketProviderCircuitBreaker()
    private val binanceProvider = BinanceMarketProvider(client, json)
    private val yahooProvider = YahooMarketProvider(client, json)
    private val tradingViewProvider = TradingViewMarketProvider(client, json, providerCircuitBreaker)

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
        val rem = GeminiAutoRouterHelper.remainingCooldownMs(modelCooldownUntil[model], currentTimeMillis())
        if (rem == null) modelCooldownUntil.remove(model)
        return rem
    }

    private fun noteModelErrorCooldown(model: String, errorMsg: String?) {
        val cooldownMs = GeminiAutoRouterHelper.classifyErrorCooldownMs(errorMsg)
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

        // 1. Crypto via Binance Public API (skipped immediately while circuit breaker is OPEN)
        val isCrypto = upper.startsWith("BINANCE:") ||
            bare.endsWith("USDT") ||
            bare in setOf("BTCUSD", "ETHUSD", "SOLUSD", "BNBUSD", "XRPUSD", "BTC-USD", "ETH-USD", "SOL-USD")
        if (isCrypto && !providerCircuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE)) {
            val binanceSym = bare.replace("-", "").let {
                if (it.endsWith("USDT")) it else if (it.endsWith("USD")) "${it}T" else "${it}USDT"
            }
            val bars = runCatching { binanceProvider.fetchKlines(binanceSym, timeframe, limit) }
                .onFailure {
                    val tripped = providerCircuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                    AppLog.w(
                        LogTags.MARKET,
                        "Binance klines failed ($binanceSym $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}",
                    )
                }
                .getOrNull()
            if (!bars.isNullOrEmpty()) {
                providerCircuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                AppLog.i(LogTags.MARKET, "fetchLiveBars OK [BINANCE] | $binanceSym $timeframe bars=${bars.size} last=${bars.last().close} (${currentTimeMillis() - t0}ms)")
                return bars to "BINANCE"
            }
        }

        // 2. Forex / Gold / US Stocks / Thai SET Stocks (or Binance failover) via Yahoo Finance
        if (!providerCircuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO)) {
            val yahooTicker = YahooMarketProvider.mapToYahooTicker(upper)
            val yBars = runCatching { yahooProvider.fetchBars(yahooTicker, timeframe) }
                .onFailure {
                    val tripped = providerCircuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
                    AppLog.w(
                        LogTags.MARKET,
                        "Yahoo bars failed ($yahooTicker $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}",
                    )
                }
                .getOrNull()
            if (!yBars.isNullOrEmpty()) {
                providerCircuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
                val exchange = if (upper.contains(":")) upper.substringBefore(":") else "LIVE"
                AppLog.i(LogTags.MARKET, "fetchLiveBars OK [Yahoo->$exchange] | $yahooTicker $timeframe bars=${yBars.size} last=${yBars.last().close} (${currentTimeMillis() - t0}ms)")
                return yBars.takeLast(limit) to exchange
            }
        }

        AppLog.w(LogTags.MARKET, "fetchLiveBars EMPTY | symbol=$upper tf=$timeframe (${currentTimeMillis() - t0}ms)")
        return null
    }

    /**
     * Fetch older historical OHLCV bars strictly before [beforeTimeMs] for seamless left-edge scrollback.
     * Supports both Binance (`endTime`) and Yahoo Finance (`period1`/`period2`) with circuit-breaker failover.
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
        if (isCrypto && !providerCircuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE)) {
            val binanceSym = bare.replace("-", "").let {
                if (it.endsWith("USDT")) it else if (it.endsWith("USD")) "${it}T" else "${it}USDT"
            }
            val older = runCatching {
                binanceProvider.fetchKlines(binanceSym, timeframe, limit, endTimeMs = beforeTimeMs - 1L)
            }.onFailure {
                val tripped = providerCircuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                AppLog.w(
                    LogTags.MARKET,
                    "Binance older klines failed ($binanceSym $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}",
                )
            }.getOrNull()
            if (older != null) {
                providerCircuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                val filtered = older.filter { it.time < beforeTimeMs }
                AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [BINANCE] | $binanceSym $timeframe added=${filtered.size} (${currentTimeMillis() - t0}ms)")
                return filtered
            }
        }

        if (providerCircuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_YAHOO)) return emptyList()
        val yahooTicker = YahooMarketProvider.mapToYahooTicker(upper)
        val window = ChartHistoryPaginationHelper.computeYahooBackfillWindow(
            timeframe = timeframe,
            beforeTimeMs = beforeTimeMs,
            nowMs = currentTimeMillis(),
        ) ?: return emptyList()
        val older = runCatching {
            yahooProvider.fetchBarsPeriod(yahooTicker, timeframe, window.first, window.second)
        }.onFailure {
            val tripped = providerCircuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
            AppLog.w(
                LogTags.MARKET,
                "Yahoo older bars failed ($yahooTicker $timeframe): ${it.message}${if (tripped) " [CIRCUIT OPEN 45s]" else ""}",
            )
        }.getOrNull() ?: return emptyList()
        providerCircuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_YAHOO)
        val filtered = older.filter { it.time < beforeTimeMs }
        AppLog.i(LogTags.MARKET, "fetchOlderLiveBars [Yahoo] | $yahooTicker $timeframe added=${filtered.size} (${currentTimeMillis() - t0}ms)")
        return filtered.takeLast(limit)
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
        if (symbols.isEmpty() || providerCircuitBreaker.isOpen(MarketProviderCircuitBreaker.PROVIDER_BINANCE)) return emptyMap()
        return runCatching { binanceProvider.fetchTickers(symbols) }
            .onSuccess { providerCircuitBreaker.recordSuccess(MarketProviderCircuitBreaker.PROVIDER_BINANCE) }
            .onFailure {
                val tripped = providerCircuitBreaker.recordFailure(MarketProviderCircuitBreaker.PROVIDER_BINANCE)
                if (tripped) AppLog.w(LogTags.MARKET, "Binance tickers tripped [CIRCUIT OPEN 45s]: ${it.message}")
            }
            .getOrThrow()
    }

    suspend fun searchTradingViewDirect(query: String, limit: Int = 18): List<TradingViewSearchResult> =
        tradingViewProvider.searchDirect(query, limit)

    suspend fun fetchTradingViewGlobalQuotes(tickers: List<String>): Map<String, LiveQuoteUpdate> =
        tradingViewProvider.fetchGlobalQuotes(tickers)

    suspend fun fetchTradingViewTaDirect(symbol: String): IntelSummarySnapshot? =
        tradingViewProvider.fetchTaDirect(symbol)

    suspend fun fetchTradingViewBatchQuotes(market: String, tickers: List<String>): Map<String, Pair<Double, Double>> =
        tradingViewProvider.fetchBatchQuotes(market, tickers)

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

    private fun isFatalAuthError(message: String?): Boolean = GeminiAutoRouterHelper.isFatalAuthError(message)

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
                val decision = GeminiAutoRouterHelper.evaluateTpmBudget(curTpm.usedTpm, estTokens, tpmLimit)
                if (!decision.allowLiveTurn) {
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

        val summary = if (errors.isNotEmpty()) {
            errors.takeLast(3).joinToString(" | ").take(360)
        } else {
            val retrySec = GeminiAutoRouterHelper.earliestCooldownRetrySec(cascade, modelCooldownUntil, currentTimeMillis())
            if (retrySec != null) "All models cooling down (earliest retry in ${retrySec}s)"
            else "All Gemini models unavailable"
        }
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
                                transcriptMap[tid] = GeminiAutoRouterHelper.mergeLiveTranscript(
                                    current = prev,
                                    chunk = chunk,
                                    isFinal = evType == "output.transcript.stop",
                                )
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
