package com.personalaibot.trading.model

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.memory.ArchivalFactRow
import com.personalaibot.trading.memory.GraphEdgeRecord
import com.personalaibot.trading.memory.MemorySearchHit
import com.personalaibot.trading.memory.MemoryStatsSnapshot
import com.personalaibot.trading.update.AppUpdateState
import com.personalaibot.trading.voice.VoiceLiveState
import kotlinx.serialization.Serializable
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

enum class BottomTab {
    WATCHLIST,
    CHART,
    QUANT,
    ALERTS,
    MENU,
}

enum class QuantSubTab {
    CHAT,
    AUTOBOT,
}

data class GeminiVoicePreset(
    val id: String,
    val gender: String, // "male", "female", "neutral"
    val styleEn: String,
    val styleTh: String,
)

object GeminiVoiceCatalog {
    val presets: List<GeminiVoicePreset> = listOf(
        GeminiVoicePreset("Fola", "neutral", "Natural Live (Default)", "ธรรมชาติ ชัดเจน (ค่าเริ่มต้น)"),
        GeminiVoicePreset("Charon", "male", "Informative & Calm", "สุขุม น่าเชื่อถือ (นักวิเคราะห์)"),
        GeminiVoicePreset("Puck", "male", "Upbeat & Agile", "กระฉับกระเฉง คล่องแคล่ว"),
        GeminiVoicePreset("Orus", "male", "Firm & Executive", "หนักแน่น มืออาชีพ"),
        GeminiVoicePreset("Fenrir", "male", "Energetic & Bold", "มีพลัง กระตือรือร้น"),
        GeminiVoicePreset("Kore", "female", "Firm & Clear", "ชัดเจน มั่นใจ"),
        GeminiVoicePreset("Aoede", "female", "Breezy & Natural", "สดใส เป็นธรรมชาติ"),
        GeminiVoicePreset("Zephyr", "female", "Bright & Friendly", "สดใส ร่าเริง"),
        GeminiVoicePreset("Leda", "female", "Youthful & Smooth", "นุ่มนวล ทันสมัย"),
        GeminiVoicePreset("Sulafat", "female", "Warm & Gentle", "อบอุ่น สุภาพ"),
    )

    fun sanitize(raw: String): String {
        val clean = raw.trim()
        return presets.find { it.id.equals(clean, ignoreCase = true) }?.id ?: "Fola"
    }
}

data class AiPersonaConfig(
    val agentName: String = "PersonalAIBot",
    val userName: String = "",
    val voiceName: String = "Fola",
    val gender: String = "male",        // "male", "female", "neutral"
    val politeness: String = "khrap",   // "khrap", "kha", "casual"
    val aiLanguage: String = "auto",    // "auto", "th", "en", "zh", "vi", "id"
    val tradingStyle: String = "SMC / ICT 15m",
    val riskRule: String = "Max 1% risk/trade",
) {
    fun resolvedLanguage(uiLang: AppLang): AppLang =
        if (aiLanguage.equals("auto", ignoreCase = true)) uiLang else AppLang.fromCode(aiLanguage)

    fun buildPersonaDirective(uiLang: AppLang): String {
        val targetLang = resolvedLanguage(uiLang)
        val safeAgent = agentName.trim().ifBlank { "PersonalAIBot" }
        val userClause = if (userName.isNotBlank()) " Address the user warmly as \"${userName.trim()}\"." else ""
        val genderTone = when (gender) {
            "female" -> "Speak with a polished, warm, confident female trading analyst persona."
            "male" -> "Speak with a sharp, calm, professional male trading analyst persona."
            else -> "Speak with a balanced, concise, objective quant analyst persona."
        }
        val politenessRule = when {
            targetLang == AppLang.TH && politeness == "khrap" ->
                "ตอบเป็นภาษาไทยที่สุภาพ เป็นธรรมชาติ และใช้คำลงท้ายว่า \"ครับ\" (ใช้สรรพนามแทนตัวว่า \"ผม\") เสมอ"
            targetLang == AppLang.TH && politeness == "kha" ->
                "ตอบเป็นภาษาไทยที่สุภาพ นุ่มนวล เป็นธรรมชาติ และใช้คำลงท้ายว่า \"ค่ะ\" / \"คะ\" (ใช้สรรพนามแทนตัวว่า \"ดิฉัน\" หรือ \"หนู\" หรือชื่อ \"$safeAgent\") เสมอ"
            targetLang == AppLang.TH ->
                "ตอบเป็นภาษาไทยที่เป็นกันเอง กระชับ ไม่ต้องใช้คำลงท้ายครับ/ค่ะ"
            else ->
                "Respond strictly in ${targetLang.englishName} (${targetLang.label}) with a ${if (politeness == "casual") "friendly, direct" else "polite, professional"} tone."
        }
        return "Your name is \"$safeAgent\".$userClause $genderTone $politenessRule"
    }
}

data class TradeProposalItem(
    val id: String,
    val symbol: String,
    val displaySymbol: String,
    val timeframe: String,
    val side: String, // "buy" or "sell"
    val confidence: Int,
    val entryPrice: Double,
    val takeProfitPrice: Double,
    val stopLossPrice: Double,
    val tpPct: Double,
    val slPct: Double,
    val notionalUsd: Double,
    val reason: String,
    val createdAt: String,
)

enum class WatchlistCategory {
    MY_WATCHLIST,
    CRYPTO_MAJORS,
    US_TECH,
    SET_THAILAND,
    FOREX_GOLD,
}

enum class ChartStyle(val id: String) {
    CANDLES("candles"),
    HOLLOW_CANDLES("hollow"),
    HEIKIN_ASHI("heikin_ashi"),
    BARS("bars"),
    LINE("line"),
    AREA("area"),
    ;

    companion object {
        fun fromId(id: String): ChartStyle = entries.find { it.id == id } ?: CANDLES
    }
}

val AVAILABLE_TIMEFRAMES = listOf("1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w")

@Serializable
data class MarketBar(
    val time: Long,
    val open: Double,
    val high: Double,
    val low: Double,
    val close: Double,
    val volume: Double = 0.0,
)

@Serializable
data class WatchlistItem(
    val symbol: String,
    val displayTitle: String,
    val subtitle: String,
    val exchange: String,
    val feedMode: String,
    val assetClass: String,
    val price: Double,
    val changePct: Double,
    val decimals: Int,
    val categories: List<WatchlistCategory> = listOf(WatchlistCategory.MY_WATCHLIST),
    val rating: String? = null,
    val bid: Double? = null,
    val ask: Double? = null,
    val pinned: Boolean = false,
)

@Serializable
data class TradingViewSearchResult(
    val symbol: String,
    val ticker: String = "",
    val exchange: String = "",
    val description: String = "",
    val market: String = "",
    val close: Double = 0.0,
    val changePct: Double? = null,
    val rating: String? = null,
    val rsi: Double? = null,
)

@Serializable
data class PineStrategyItem(
    val id: String,
    val name: String,
    val description: String = "",
    val enabledForLiveScan: Boolean = false,
)

@Serializable
data class PineSignal(
    val action: String,
    val price: Double,
    val time: Long = 0L,
    val message: String = "",
)

@Serializable
data class DecisionMark(
    val id: String,
    val time: Long,
    val symbol: String,
    val price: Double,
    val action: String,
    val title: String,
    val summary: String,
)

@Serializable
data class PositionItem(
    val id: String = "",
    val symbol: String,
    val side: String = "long",
    val quantity: Double,
    val marketValue: Double = 0.0,
    val averageEntryPrice: Double = 0.0,
    val currentPrice: Double = 0.0,
    val takeProfit: Double? = null,
    val stopLoss: Double? = null,
    val unrealizedPnl: Double = 0.0,
    val unrealizedPnlPct: Double = 0.0,
    val openedAtMs: Long = 0L,
)

@Serializable
data class RiskGuardrailsConfig(
    val maxDailyLossUsd: Double = 5_000.0,
    val maxPositionNotionalUsd: Double = 25_000.0,
    val riskPerTradePct: Double = 0.75,
    val killSwitchArmed: Boolean = false,
)

@Serializable
data class RiskHudSnapshot(
    val ruleName: String = "Prop 100K (5% Daily / 10% Max)",
    val currentEquity: Double = 100_000.0,
    val dailyHeadroom: Double = 5_000.0,
    val maxHeadroom: Double = 10_000.0,
    val dailyLossPctUsed: Double = 0.0,
    val maxLossPctUsed: Double = 0.0,
    val breached: String? = null,
)

@Serializable
data class SignalOpportunityItem(
    val symbol: String,
    val displaySymbol: String,
    val assetClass: String,
    val timeframe: String,
    val price: Double,
    val decimals: Int,
    val bias: String, // "long", "short", "neutral"
    val score: Int,
    val confidence: Int,
    val rsi: Double,
    val atrPct: Double,
    val tpPct: Double,
    val slPct: Double,
    val notionalUsd: Double,
    val pinned: Boolean = false,
    val tvRating: String = "NEUTRAL",
    val breakdown: String = "",
)

@Serializable
data class ClosedTradeRecord(
    val id: String,
    val symbol: String,
    val side: String, // "long" or "short"
    val quantity: Double,
    val entryPrice: Double,
    val exitPrice: Double,
    val netPnlUsd: Double,
    val returnPct: Double,
    val closeReason: String = "MANUAL", // "TP HIT", "SL HIT", "MANUAL"
    val feesUsd: Double = 0.0,
    val closedAtMs: Long = 0L,
    val openedAtMs: Long = 0L,
)

@Serializable
data class JournalSnapshot(
    val totalTrades: Int = 0,
    val closedTrades: Int = 0,
    val wins: Int = 0,
    val netPnl: Double = 0.0,
    val winRate: Double? = null,
    val profitFactor: Double? = null,
    val edgeScore: Double? = null,
    val maxDrawdownUsd: Double = 0.0,
    val maxDrawdownPct: Double = 0.0,
    val recentClosedTrades: List<ClosedTradeRecord> = emptyList(),
)

@Serializable
data class TpmGovernorSnapshot(
    val limitTpm: Int = 65_000,
    val usedTpm: Int = 0,
    val remainingTpm: Int = 65_000,
    val utilizationPct: Double = 0.0,
    val compactMode: Boolean = false,
    val throttled: Boolean = false,
    val requestsLastMin: Int = 0,
    val recommendedPulseIntervalSec: Int = 15,
)

@Serializable
data class LiveSessionSnapshot(
    val connected: Boolean = false,
    val provider: String = "gemini-live",
    val model: String = "gemini-live-1",
    val transport: String = "bidi-ws",
    val voice: String = "Fola",
    val outputMode: String = "text",
    val hasApiKey: Boolean = false,
    val tpm: TpmGovernorSnapshot = TpmGovernorSnapshot(),
    val pulseEnabled: Boolean = false,
    val pulseIntervalSec: Int = 15,
    val pulseCount: Int = 0,
)

@Serializable
data class LiveInsightItem(
    val id: String,
    val at: String,
    val symbol: String,
    val price: Double,
    val bias: String,
    val confidence: Int,
    val summary: String,
    val providerUsed: String,
    val modelUsed: String,
    val tokensUsed: Int = 0,
)

@Serializable
data class ToolTraceItem(
    val id: String,
    val name: String,
    val durationMs: Double = 0.0,
    val ok: Boolean = true,
    val resultPreview: String = "",
)

@Serializable
data class ChatMessageItem(
    val id: String,
    val role: String,
    val content: String,
    val createdAt: String,
    val providerUsed: String? = null,
    val modelUsed: String? = null,
    val toolCalls: List<ToolTraceItem> = emptyList(),
    val tokensUsed: Int? = null,
)

@Serializable
data class AgentStageItem(
    val role: String,
    val title: String,
    val status: String,
    val summary: String,
)

@Serializable
data class AgentRunItem(
    val id: String,
    val startedAt: String,
    val symbol: String,
    val providerUsed: String,
    val modelUsed: String,
    val finalAction: String,
    val orderSummary: String? = null,
    val stages: List<AgentStageItem> = emptyList(),
)

@Serializable
data class PriceAlertItem(
    val id: String,
    val symbol: String,
    val condition: String, // "ABOVE" or "BELOW"
    val targetPrice: Double,
    val note: String,
    val active: Boolean = true,
    val triggered: Boolean = false,
    val createdAt: String = "",
)

@Serializable
data class IntelSummarySnapshot(
    val symbol: String = "BTCUSDT",
    val tvRating: String = "NEUTRAL",
    val tvRsi: Double? = null,
    val tvMacd: Double? = null,
    val tvEma20: Double? = null,
    val tvEma50: Double? = null,
    val supportLevel: Double? = null,
    val resistanceLevel: Double? = null,
    val trendBias: String = "NEUTRAL",
    val edgeSummary: List<String> = emptyList(),
)

data class TradingUiState(
    val lang: AppLang = AppLang.TH,
    val activeTab: BottomTab = BottomTab.WATCHLIST,
    val liveFeedOnline: Boolean = false,
    val liveFeedSource: String = "Standalone Direct",
    val refreshingWatchlist: Boolean = false,
    val lastWatchlistSyncMs: Long = 0L,
    val activeCategory: WatchlistCategory = WatchlistCategory.MY_WATCHLIST,
    val watchlist: List<WatchlistItem> = SeedMarketData.defaultWatchlist(),
    val activeSymbol: String = "BTCUSDT",
    val activeDisplaySymbol: String = "BTC-USD",
    val activeExchange: String = "BINANCE",
    val activeTimeframe: String = "15m",
    val chartStyle: ChartStyle = ChartStyle.CANDLES,
    val loadingBars: Boolean = false,
    val mtfTrends: Map<String, String> = emptyMap(),
    val mtfSymbol: String = "",
    val activePrice: Double = 47270.03,
    val activeChangeAbs: Double = 56.34,
    val activeChangePct: Double = 0.12,
    val bars: List<MarketBar> = SeedMarketData.generateSampleBars("BTCUSDT", 47270.03),
    val ema20: List<Double?> = emptyList(),
    val ema50: List<Double?> = emptyList(),
    val activeIndicatorIds: Set<String> = setOf("ema-20-50", "volume"),
    val customPineScripts: List<CustomPineScript> = emptyList(),
    val decisionMarks: List<DecisionMark> = emptyList(),
    val pineStrategies: List<PineStrategyItem> = listOf(
        PineStrategyItem("ema-rsi-momentum", "EMA 20/50 + RSI Momentum", "Trend crossover with RSI filter", true),
        PineStrategyItem("smc-bos-breakout", "SMC / ICT Structure BOS", "20-bar high/low break of structure", false),
        PineStrategyItem("mean-rev-bands", "Bollinger + RSI Reversal", "Oversold/overbought volatility bounce", false),
    ),
    val latestPineSignal: PineSignal? = null,
    val autonomyMode: String = "co-pilot",
    val killSwitchOn: Boolean = false,
    val riskGuardrails: RiskGuardrailsConfig = RiskGuardrailsConfig(),
    val quantSubTab: QuantSubTab = QuantSubTab.CHAT,
    val quantChatOpen: Boolean = false,
    val autoBotRunning: Boolean = false,
    val pendingProposal: TradeProposalItem? = null,
    val scannerRunning: Boolean = false,
    val opportunityFeed: List<SignalOpportunityItem> = emptyList(),
    val lastOpportunityScanMs: Long = 0L,
    val equity: Double = 100_000.0,
    val cash: Double = 100_000.0,
    val unrealizedPnl: Double = 0.0,
    val positions: List<PositionItem> = emptyList(),
    val riskHud: RiskHudSnapshot = RiskHudSnapshot(),
    val journal: JournalSnapshot = JournalSnapshot(),
    val liveSession: LiveSessionSnapshot = LiveSessionSnapshot(),
    val liveInsights: List<LiveInsightItem> = emptyList(),
    val agentRuns: List<AgentRunItem> = emptyList(),
    val chatMessages: List<ChatMessageItem> = emptyList(),
    val pinnedChatMessageIds: Set<String> = emptySet(),
    val chatSending: Boolean = false,
    val cycleRunning: Boolean = false,
    val pulseRunning: Boolean = false,
    val alerts: List<PriceAlertItem> = emptyList(),
    val searchResults: List<TradingViewSearchResult> = emptyList(),
    val searching: Boolean = false,
    val intelSummary: IntelSummarySnapshot = IntelSummarySnapshot(),
    val memoryStats: MemoryStatsSnapshot = MemoryStatsSnapshot(),
    val archivalFactsPreview: List<ArchivalFactRow> = emptyList(),
    val graphEdgesPreview: List<GraphEdgeRecord> = emptyList(),
    val memorySearchQuery: String = "",
    val memorySearchResults: List<MemorySearchHit> = emptyList(),
    val memorySearching: Boolean = false,
    val coreIdentity: Map<String, String> = emptyMap(),
    val aiPersona: AiPersonaConfig = AiPersonaConfig(),
    val onnxLoaded: Boolean = false,
    val onnxDownloadProgress: Float = -1f,
    val onnxStatus: String = "Ready to download (~205 MB offline · 768d)",
    val sleepCycleRunning: Boolean = false,
    val voiceLive: VoiceLiveState = VoiceLiveState(),
    val speakingMessageId: String? = null,
    val speakingMessageLoading: Boolean = false,
    val autoReadReplies: Boolean = false,
    val appUpdate: AppUpdateState = AppUpdateState(),
    val toastMessage: String? = null,
)

object SeedMarketData {
    fun defaultWatchlist(): List<WatchlistItem> = listOf(
        WatchlistItem(
            symbol = "FX:EURUSD",
            displayTitle = "EURUSD",
            subtitle = "EUR / USD",
            exchange = "FX",
            feedMode = "forex",
            assetClass = "forex",
            price = 1.06848,
            changePct = -0.14,
            decimals = 5,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "FX:GBPUSD",
            displayTitle = "GBPUSD",
            subtitle = "GBP / USD",
            exchange = "FX",
            feedMode = "forex",
            assetClass = "forex",
            price = 1.27711,
            changePct = -0.18,
            decimals = 5,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "FX:USDJPY",
            displayTitle = "USDJPY",
            subtitle = "USD / JPY",
            exchange = "FX",
            feedMode = "forex",
            assetClass = "forex",
            price = 161.646,
            changePct = 0.00,
            decimals = 3,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "FX:AUDUSD",
            displayTitle = "AUDUSD",
            subtitle = "AUD / USD",
            exchange = "FX",
            feedMode = "forex",
            assetClass = "forex",
            price = 0.64935,
            changePct = -0.15,
            decimals = 5,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "FX:USDCAD",
            displayTitle = "USDCAD",
            subtitle = "USD / CAD",
            exchange = "FX",
            feedMode = "forex",
            assetClass = "forex",
            price = 1.43697,
            changePct = 0.15,
            decimals = 5,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "OANDA:XAUUSD",
            displayTitle = "XAUUSD",
            subtitle = "XAU / USD",
            exchange = "OANDA",
            feedMode = "cfd",
            assetClass = "commodity",
            price = 3595.79,
            changePct = -0.10,
            decimals = 2,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.FOREX_GOLD),
        ),
        WatchlistItem(
            symbol = "BTCUSDT",
            displayTitle = "BTC-USD",
            subtitle = "Bitcoin · BINANCE",
            exchange = "BINANCE",
            feedMode = "crypto",
            assetClass = "crypto",
            price = 47270.03,
            changePct = 0.12,
            decimals = 2,
            categories = listOf(WatchlistCategory.MY_WATCHLIST, WatchlistCategory.CRYPTO_MAJORS),
        ),
        WatchlistItem(
            symbol = "ETHUSDT",
            displayTitle = "ETH-USD",
            subtitle = "Ethereum · BINANCE",
            exchange = "BINANCE",
            feedMode = "crypto",
            assetClass = "crypto",
            price = 3182.40,
            changePct = 1.42,
            decimals = 2,
            categories = listOf(WatchlistCategory.CRYPTO_MAJORS),
        ),
        WatchlistItem(
            symbol = "SOLUSDT",
            displayTitle = "SOL-USD",
            subtitle = "Solana · BINANCE",
            exchange = "BINANCE",
            feedMode = "crypto",
            assetClass = "crypto",
            price = 186.55,
            changePct = 2.84,
            decimals = 2,
            categories = listOf(WatchlistCategory.CRYPTO_MAJORS),
        ),
        WatchlistItem(
            symbol = "NASDAQ:NVDA",
            displayTitle = "NVDA",
            subtitle = "NVIDIA Corp · NASDAQ",
            exchange = "NASDAQ",
            feedMode = "america",
            assetClass = "equity",
            price = 138.90,
            changePct = 1.85,
            decimals = 2,
            categories = listOf(WatchlistCategory.US_TECH),
        ),
        WatchlistItem(
            symbol = "NASDAQ:AAPL",
            displayTitle = "AAPL",
            subtitle = "Apple Inc · NASDAQ",
            exchange = "NASDAQ",
            feedMode = "america",
            assetClass = "equity",
            price = 229.40,
            changePct = 0.62,
            decimals = 2,
            categories = listOf(WatchlistCategory.US_TECH),
        ),
        WatchlistItem(
            symbol = "NASDAQ:TSLA",
            displayTitle = "TSLA",
            subtitle = "Tesla Inc · NASDAQ",
            exchange = "NASDAQ",
            feedMode = "america",
            assetClass = "equity",
            price = 342.15,
            changePct = -0.94,
            decimals = 2,
            categories = listOf(WatchlistCategory.US_TECH),
        ),
        WatchlistItem(
            symbol = "SET:PTT",
            displayTitle = "PTT",
            subtitle = "PTT Public Co · SET",
            exchange = "SET",
            feedMode = "thailand",
            assetClass = "equity",
            price = 33.25,
            changePct = 0.76,
            decimals = 2,
            categories = listOf(WatchlistCategory.SET_THAILAND),
        ),
        WatchlistItem(
            symbol = "SET:DELTA",
            displayTitle = "DELTA",
            subtitle = "Delta Electronics · SET",
            exchange = "SET",
            feedMode = "thailand",
            assetClass = "equity",
            price = 148.50,
            changePct = 1.71,
            decimals = 2,
            categories = listOf(WatchlistCategory.SET_THAILAND),
        ),
        WatchlistItem(
            symbol = "SET:KBANK",
            displayTitle = "KBANK",
            subtitle = "Kasikornbank · SET",
            exchange = "SET",
            feedMode = "thailand",
            assetClass = "equity",
            price = 154.00,
            changePct = -0.32,
            decimals = 2,
            categories = listOf(WatchlistCategory.SET_THAILAND),
        ),
    )

    fun timeframeStepMs(tf: String): Long = when (tf) {
        "1m" -> 60_000L
        "3m" -> 3 * 60_000L
        "5m" -> 5 * 60_000L
        "15m" -> 15 * 60_000L
        "30m" -> 30 * 60_000L
        "1h" -> 60 * 60_000L
        "2h" -> 2 * 60 * 60_000L
        "4h" -> 4 * 60 * 60_000L
        "1d" -> 24 * 60 * 60_000L
        "1w" -> 7 * 24 * 60 * 60_000L
        else -> 15 * 60_000L
    }

    fun generateSampleBars(symbol: String, targetClose: Double, timeframe: String = "15m", count: Int = 120): List<MarketBar> {
        val seed = abs("$symbol-$timeframe".hashCode()).coerceAtLeast(7)
        val stepMs = timeframeStepMs(timeframe)
        val now = 1_766_500_000_000L
        val volatility = when {
            targetClose > 1000.0 -> targetClose * 0.0042
            targetClose > 50.0 -> targetClose * 0.0055
            else -> targetClose * 0.0018
        }

        val raw = mutableListOf<MarketBar>()
        var price = targetClose * 0.962
        for (i in 0 until count) {
            val wave = sin((i + seed % 17) * 0.23) * volatility * 0.65
            val impulse = if (i in (count - 26)..(count - 18)) volatility * 1.45 else 0.0
            val pullback = if (i in (count - 17)..(count - 8)) -volatility * 0.72 else 0.0
            val noise = (((seed * 31 + i * 7919) % 1000) / 1000.0 - 0.48) * volatility
            val open = price
            val close = (open + wave + impulse + pullback + noise).coerceAtLeast(targetClose * 0.7)
            val wickUp = abs((((seed + i * 101) % 100) / 100.0) * volatility * 0.85)
            val wickDown = abs((((seed + i * 211) % 100) / 100.0) * volatility * 0.85)
            val high = max(open, close) + wickUp
            val low = min(open, close) - wickDown
            raw.add(
                MarketBar(
                    time = now - (count - 1 - i) * stepMs,
                    open = open,
                    high = high,
                    low = low,
                    close = close,
                    volume = 120.0 + ((seed + i * 37) % 480),
                ),
            )
            price = close
        }

        val lastClose = raw.last().close
        val scale = if (lastClose > 0.0) targetClose / lastClose else 1.0
        return raw.map { b ->
            b.copy(
                open = b.open * scale,
                high = b.high * scale,
                low = b.low * scale,
                close = b.close * scale,
            )
        }
    }

    fun computeEma(bars: List<MarketBar>, period: Int): List<Double?> {
        if (bars.isEmpty()) return emptyList()
        val k = 2.0 / (period + 1.0)
        val out = MutableList<Double?>(bars.size) { null }
        var ema = bars.first().close
        for (i in bars.indices) {
            ema = if (i == 0) bars[i].close else bars[i].close * k + ema * (1.0 - k)
            if (i >= period / 2) out[i] = ema
        }
        return out
    }

    fun computeHeikinAshi(bars: List<MarketBar>): List<MarketBar> {
        if (bars.isEmpty()) return emptyList()
        val out = ArrayList<MarketBar>(bars.size)
        var prevHaOpen = (bars[0].open + bars[0].close) / 2.0
        var prevHaClose = (bars[0].open + bars[0].high + bars[0].low + bars[0].close) / 4.0
        for (i in bars.indices) {
            val b = bars[i]
            val haClose = (b.open + b.high + b.low + b.close) / 4.0
            val haOpen = if (i == 0) (b.open + b.close) / 2.0 else (prevHaOpen + prevHaClose) / 2.0
            val haHigh = max(b.high, max(haOpen, haClose))
            val haLow = min(b.low, min(haOpen, haClose))
            out.add(MarketBar(time = b.time, open = haOpen, high = haHigh, low = haLow, close = haClose, volume = b.volume))
            prevHaOpen = haOpen
            prevHaClose = haClose
        }
        return out
    }

    fun computeRsi14(bars: List<MarketBar>): Double? {
        if (bars.size < 16) return null
        var avgGain = 0.0
        var avgLoss = 0.0
        for (i in 1..14) {
            val diff = bars[i].close - bars[i - 1].close
            if (diff > 0) avgGain += diff else avgLoss += -diff
        }
        avgGain /= 14.0
        avgLoss /= 14.0
        for (i in 15 until bars.size) {
            val diff = bars[i].close - bars[i - 1].close
            val g = if (diff > 0) diff else 0.0
            val l = if (diff < 0) -diff else 0.0
            avgGain = (avgGain * 13.0 + g) / 14.0
            avgLoss = (avgLoss * 13.0 + l) / 14.0
        }
        if (avgLoss == 0.0) return 100.0
        val rs = avgGain / avgLoss
        return 100.0 - (100.0 / (1.0 + rs))
    }

    fun computeSupportResistance(bars: List<MarketBar>, lookback: Int = 40): Pair<Double, Double> {
        val slice = bars.takeLast(lookback)
        if (slice.isEmpty()) return 0.0 to 0.0
        val low = slice.minOf { it.low }
        val high = slice.maxOf { it.high }
        return low to high
    }
}
