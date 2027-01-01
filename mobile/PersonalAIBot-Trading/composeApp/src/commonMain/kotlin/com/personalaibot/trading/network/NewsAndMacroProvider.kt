package com.personalaibot.trading.network

import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

data class MobileNewsItem(
    val id: String,
    val title: String,
    val link: String,
    val source: String,
    val publishedLabel: String,
    val tags: List<String>,
)

data class MobileEconomicEvent(
    val id: String,
    val title: String,
    val country: String,
    val dateLabel: String,
    val impact: String, // High, Medium, Low, Holiday
    val forecast: String,
    val previous: String,
)

data class MobileNewsMacroBundle(
    val symbol: String,
    val news: List<MobileNewsItem>,
    val sourcesOk: List<String>,
    val calendarEvents: List<MobileEconomicEvent>,
    val highImpactCount: Int,
)

/**
 * Standalone On-Device Free News Aggregator + Forex Factory Economic Calendar Provider.
 * Zero API keys required:
 *  - Forex Factory Weekly Calendar (`nfs.faireconomy.media/ff_calendar_thisweek.json` + XML fallback)
 *  - Yahoo Finance RSS, Google News RSS, FXStreet RSS, CoinDesk RSS, CoinTelegraph RSS, CNBC RSS
 */
object NewsAndMacroProvider {

    private val client = HttpClient()
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private const val UA = "LuxAlgoAI-PersonalAIBot/1.63 (Android KMP)"

    private val ITEM_RE = Regex("<item\\b[^>]*>([\\s\\S]*?)</item>", RegexOption.IGNORE_CASE)
    private val EVENT_RE = Regex("<event\\b[^>]*>([\\s\\S]*?)</event>", RegexOption.IGNORE_CASE)
    private val CDATA_RE = Regex("<!\\[CDATA\\[([\\s\\S]*?)]]>")
    private val HTML_TAG_RE = Regex("<[^>]+>")
    private val WS_RE = Regex("\\s+")

    private val CATALYST_RULES = listOf(
        "FOMC/Fed" to Regex("\\b(fomc|fed|powell|federal reserve|rate cut|rate hike|interest rate|ecb|boj)\\b", RegexOption.IGNORE_CASE),
        "CPI/Inflation" to Regex("\\b(cpi|pce|inflation|ppi)\\b", RegexOption.IGNORE_CASE),
        "NFP/Jobs" to Regex("\\b(nfp|non-?farm|payroll|unemployment|jobless)\\b", RegexOption.IGNORE_CASE),
        "Earnings" to Regex("\\b(earnings|eps|revenue|guidance|10-q|8-k|quarter)\\b", RegexOption.IGNORE_CASE),
        "Gold/FX" to Regex("\\b(gold|xau|silver|dollar|dxy|eurusd|usdjpy|forex)\\b", RegexOption.IGNORE_CASE),
        "Crypto" to Regex("\\b(bitcoin|btc|ethereum|eth|solana|crypto|etf|binance)\\b", RegexOption.IGNORE_CASE),
    )

    private fun decodeXml(raw: String): String =
        CDATA_RE.replace(raw, "$1")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .replace(HTML_TAG_RE, " ")
            .replace(WS_RE, " ")
            .trim()

    private fun tagValue(block: String, tag: String): String {
        val re = Regex("<$tag(?:\\s[^>]*)?>([\\s\\S]*?)</$tag>", RegexOption.IGNORE_CASE)
        return re.find(block)?.groupValues?.getOrNull(1)?.let { decodeXml(it) } ?: ""
    }

    internal fun classifyTags(title: String): List<String> {
        val matched = CATALYST_RULES.filter { (_, re) -> re.containsMatchIn(title) }.map { it.first }
        return if (matched.isNotEmpty()) matched.take(3) else listOf("Market")
    }

    internal fun parseRss(xml: String, source: String, maxItems: Int = 10): List<MobileNewsItem> {
        val out = ArrayList<MobileNewsItem>()
        for (m in ITEM_RE.findAll(xml)) {
            val block = m.groupValues[1]
            val title = tagValue(block, "title")
            if (title.length < 6) continue
            val link = tagValue(block, "link")
            val pub = tagValue(block, "pubDate").take(22)
            out.add(
                MobileNewsItem(
                    id = "${source.lowercase()}-${out.size}-${title.take(24).hashCode()}",
                    title = title,
                    link = link,
                    source = source,
                    publishedLabel = pub,
                    tags = classifyTags(title),
                ),
            )
            if (out.size >= maxItems) break
        }
        return out
    }

    internal fun parseForexFactoryJson(raw: String): List<MobileEconomicEvent> {
        val el = runCatching { json.parseToJsonElement(raw) }.getOrNull() as? JsonArray ?: return emptyList()
        return el.mapIndexedNotNull { idx, item ->
            val obj = item as? JsonObject ?: return@mapIndexedNotNull null
            val title = (obj["title"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty()
            if (title.isEmpty()) return@mapIndexedNotNull null
            val country = (obj["country"] as? JsonPrimitive)?.contentOrNull?.trim()?.uppercase().orEmpty()
            val date = (obj["date"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty().take(16).replace('T', ' ')
            val impact = (obj["impact"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty().ifEmpty { "Low" }
            val forecast = (obj["forecast"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty()
            val previous = (obj["previous"] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty()
            MobileEconomicEvent("ff-$idx-$country", title, country, date, impact, forecast, previous)
        }
    }

    internal fun parseForexFactoryXml(xml: String): List<MobileEconomicEvent> {
        val out = ArrayList<MobileEconomicEvent>()
        for ((idx, m) in EVENT_RE.findAll(xml).withIndex()) {
            val block = m.groupValues[1]
            val title = tagValue(block, "title")
            if (title.isEmpty()) continue
            val country = tagValue(block, "country").uppercase()
            val date = "${tagValue(block, "date")} ${tagValue(block, "time")}".trim()
            val impact = tagValue(block, "impact").ifEmpty { "Low" }
            out.add(
                MobileEconomicEvent(
                    id = "ff-xml-$idx-$country",
                    title = title,
                    country = country,
                    dateLabel = date,
                    impact = impact,
                    forecast = tagValue(block, "forecast"),
                    previous = tagValue(block, "previous"),
                ),
            )
        }
        return out
    }

    private suspend fun getText(url: String): String =
        client.get(url) { header("User-Agent", UA) }.bodyAsText()

    suspend fun fetchBundle(rawSymbol: String): MobileNewsMacroBundle = coroutineScope {
        val bare = rawSymbol.trim().uppercase().substringAfterLast(':').ifEmpty { "BTCUSDT" }
        val isCrypto = bare.endsWith("USDT") || bare.startsWith("BTC") || bare.startsWith("ETH") || bare.startsWith("SOL")
        val isMetalOrFx = bare.contains("XAU") || bare.contains("XAG") || (bare.length == 6 && !isCrypto)
        val yahooTicker = when {
            bare.contains("XAU") -> "GC=F"
            bare.contains("XAG") -> "SI=F"
            bare.endsWith("USDT") -> "${bare.removeSuffix("USDT")}-USD"
            isMetalOrFx -> "$bare=X"
            else -> bare
        }
        val gQuery = when {
            bare.contains("XAU") -> "XAUUSD+OR+gold+federal+reserve"
            isCrypto -> "${bare.removeSuffix("USDT")}+crypto"
            else -> "$bare+market+news"
        }

        val feedSpecs = buildList {
            add("Yahoo" to "https://feeds.finance.yahoo.com/rss/2.0/headline?s=$yahooTicker&region=US&lang=en-US")
            add("GoogleNews" to "https://news.google.com/rss/search?q=$gQuery&hl=en-US&gl=US&ceid=US:en")
            add("CNBC" to "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664")
            if (isCrypto) {
                add("CoinDesk" to "https://www.coindesk.com/arc/outboundfeeds/rss/")
                add("CoinTelegraph" to "https://cointelegraph.com/rss")
            } else {
                add("FXStreet" to "https://www.fxstreet.com/rss/news")
            }
        }

        val newsDeferred = feedSpecs.map { (name, url) ->
            async {
                name to runCatching { parseRss(getText(url), name, maxItems = 8) }.getOrDefault(emptyList())
            }
        }
        val calDeferred = async {
            val fromJson = runCatching {
                parseForexFactoryJson(getText("https://nfs.faireconomy.media/ff_calendar_thisweek.json"))
            }.getOrDefault(emptyList())
            if (fromJson.isNotEmpty()) fromJson else runCatching {
                parseForexFactoryXml(getText("https://nfs.faireconomy.media/ff_calendar_thisweek.xml"))
            }.getOrDefault(emptyList())
        }

        val newsPairs = newsDeferred.awaitAll()
        val sourcesOk = newsPairs.filter { it.second.isNotEmpty() }.map { it.first }
        val seen = HashSet<String>()
        val mergedNews = ArrayList<MobileNewsItem>()
        for ((_, list) in newsPairs) {
            for (item in list) {
                val key = item.title.lowercase().filter { it.isLetterOrDigit() }.take(40)
                if (seen.add(key)) mergedNews.add(item)
            }
        }
        val calEvents = calDeferred.await()
        MobileNewsMacroBundle(
            symbol = bare,
            news = mergedNews.take(25),
            sourcesOk = sourcesOk,
            calendarEvents = calEvents,
            highImpactCount = calEvents.count { it.impact.equals("High", ignoreCase = true) },
        )
    }
}
