package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.BottomTab
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
import com.personalaibot.trading.network.StandaloneMarketClient
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.storage.LocalPrefsBackupCodec
import com.personalaibot.trading.ui.screens.ChartMtfHelper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/**
 * Coordinates standalone Watchlist quote polling, chart bar loading, historical backfill pagination,
 * MTF trend alignment, symbol search/watchlist mutations, and Indicator/Custom Pine persistence.
 * Extracted from `TradingStore` (Cycle 329, Phase-3 Coordinator Trim).
 */
internal class ChartAndWatchlistCoordinator(
    private val scope: CoroutineScope,
    private val market: StandaloneMarketClient,
    private val json: Json,
    private val state: MutableStateFlow<TradingUiState>,
    private val onPersistWatchlist: (List<WatchlistItem>) -> Unit,
    private val onPositionsMarkToMarket: () -> Unit,
    private val onEvaluatePriceAlerts: () -> Unit,
    private val onRefreshIntel: () -> Unit,
    private val onToast: (String) -> Unit,
) {
    private var liveFeedJob: Job? = null
    private var consecutiveMarketFailures: Int = 0
    private var searchJob: Job? = null
    private var barLoadSeq: Long = 0L
    private var mtfLoadSeq: Long = 0L
    private var loadingOlderBars: Boolean = false
    private var historyExhaustedKey: String? = null
    private val mutations = WatchlistMutationDelegate(
        json = json,
        state = state,
        onPersistWatchlist = onPersistWatchlist,
        onOpenSymbolOnChart = { item -> openSymbolOnChart(item) },
        onSilentRefresh = { refreshWatchlistQuotesNow(silent = true) },
        onToast = onToast,
    )

    /** Periodic standalone direct market refresh with adaptive offline backoff (8s -> 16s -> 32s -> 60s cap). */
    fun startStandaloneLiveMarketLoop() {
        liveFeedJob?.cancel()
        liveFeedJob = scope.launch {
            while (isActive) {
                refreshWatchlistQuotesNow(silent = true)
                delay(MarketAndOfflineCoordinator.nextMarketPollDelayMs(consecutiveMarketFailures))
            }
        }
    }

    fun refreshWatchlistQuotesNow(silent: Boolean = false) {
        if (!silent && state.value.refreshingWatchlist) return
        scope.launch {
            if (!silent) {
                state.update { it.copy(refreshingWatchlist = true) }
            }
            try {
                val list = state.value.watchlist
                val cryptoSyms = list.filter { it.assetClass == "crypto" || it.symbol.endsWith("USDT") }.map { it.symbol }
                val tvSyms = list.map { it.symbol }

                val updates = mutableMapOf<String, StandaloneMarketClient.LiveQuoteUpdate>()
                runCatching {
                    updates.putAll(market.fetchTradingViewGlobalQuotes(tvSyms))
                }
                runCatching {
                    market.fetchBinanceTickers(cryptoSyms).forEach { (sym, bq) ->
                        val existing = updates[sym]
                        updates[sym] = bq.copy(rating = existing?.rating)
                    }
                }

                if (updates.isNotEmpty()) {
                    consecutiveMarketFailures = 0
                    val syncMs = currentTimeMillis()
                    state.update { cur ->
                        val nextList = MarketAndOfflineCoordinator.mergeQuoteUpdates(cur.watchlist, updates)
                        val activeQ = (updates[cur.activeSymbol.uppercase()] ?: updates[cur.activeSymbol.uppercase().substringAfter(":")])
                            ?.takeIf { it.price.isFinite() && it.price > 0.0 }
                        val nextActivePrice = activeQ?.price ?: cur.activePrice
                        val nextActiveChg = activeQ?.changePct?.takeIf { it.isFinite() } ?: cur.activeChangePct
                        val nextBars = if (activeQ != null && !cur.loadingBars && cur.bars.isNotEmpty()) {
                            val last = cur.bars.last()
                            cur.bars.dropLast(1) + last.copy(
                                close = nextActivePrice,
                                high = maxOf(last.high, nextActivePrice),
                                low = minOf(last.low, nextActivePrice),
                            )
                        } else cur.bars
                        cur.copy(
                            liveFeedOnline = true,
                            liveFeedSource = "Binance + TradingView Direct",
                            lastWatchlistSyncMs = syncMs,
                            watchlist = nextList,
                            activePrice = nextActivePrice,
                            activeChangePct = nextActiveChg,
                            activeChangeAbs = nextActivePrice * (nextActiveChg / 100.0),
                            bars = nextBars,
                        )
                    }
                    onPositionsMarkToMarket()
                    onEvaluatePriceAlerts()
                    if (!silent) {
                        val msg = when (state.value.lang) {
                            AppLang.TH -> "อัปเดตราคาสดเรียบร้อย (${updates.size} สินทรัพย์)"
                            AppLang.EN -> "Refreshed ${updates.size} live quotes"
                            AppLang.ZH -> "已刷新 ${updates.size} 个实时报价"
                            AppLang.VI -> "Đã cập nhật ${updates.size} báo giá trực tiếp"
                            AppLang.ID -> "Memperbarui ${updates.size} kuotasi langsung"
                        }
                        onToast(msg)
                    }
                } else {
                    consecutiveMarketFailures = (consecutiveMarketFailures + 1).coerceAtMost(6)
                    if (!silent) {
                        val msg = when (state.value.lang) {
                            AppLang.TH -> "ไม่สามารถเชื่อมต่อเน็ต ใช้ข้อมูลในเครื่อง"
                            AppLang.EN -> "Network offline — using local data"
                            AppLang.ZH -> "网络离线 — 使用本地数据"
                            AppLang.VI -> "Ngoại tuyến — đang dùng dữ liệu cục bộ"
                            AppLang.ID -> "Offline — menggunakan data lokal"
                        }
                        onToast(msg)
                    }
                }
            } finally {
                if (!silent) {
                    state.update { it.copy(refreshingWatchlist = false) }
                }
            }
        }
    }

    fun loadActiveSymbolLiveBars(symbol: String, timeframe: String) {
        val requestSeq = ++barLoadSeq
        loadingOlderBars = false
        historyExhaustedKey = null
        state.update { it.copy(loadingBars = true) }
        scope.launch {
            val fetched = runCatching {
                market.fetchLiveBars(symbol, timeframe, ChartHistoryPaginationHelper.INITIAL_CHART_BARS)
            }.getOrNull()
            // Ignore stale in-flight bar responses when user rapidly switches symbol/timeframe (incl. A->B->A)
            if (requestSeq != barLoadSeq) return@launch
            if (fetched != null && fetched.first.size >= 8) {
                val (bars, exchange) = fetched
                val last = bars.last().close
                val prev = bars.getOrNull(bars.size - 2)?.close ?: bars.first().open
                val chgAbs = last - prev
                val chgPct = if (prev > 0.0) (chgAbs / prev) * 100.0 else 0.0
                state.update { cur ->
                    if (requestSeq != barLoadSeq || cur.activeSymbol != symbol || cur.activeTimeframe != timeframe) cur
                    else cur.copy(
                        liveFeedOnline = true,
                        loadingBars = false,
                        activeExchange = exchange,
                        activePrice = last,
                        activeChangeAbs = chgAbs,
                        activeChangePct = chgPct,
                        bars = bars,
                        ema20 = SeedMarketData.computeEma(bars, 20),
                        ema50 = SeedMarketData.computeEma(bars, 50),
                    )
                }
                onRefreshIntel()
            } else {
                state.update { cur ->
                    if (requestSeq != barLoadSeq || cur.activeSymbol != symbol || cur.activeTimeframe != timeframe) cur
                    else cur.copy(loadingBars = false)
                }
                onRefreshIntel()
            }
        }
    }

    /** Seamless left-edge historical pagination (+500 bars, up to 3,000 total). */
    fun loadMoreHistoricalBars() {
        val cur = state.value
        val key = "${cur.activeSymbol}|${cur.activeTimeframe}"
        if (loadingOlderBars || cur.loadingBars || historyExhaustedKey == key) return
        if (cur.bars.size >= ChartHistoryPaginationHelper.MAX_HISTORY_BARS) return
        val oldestTimeMs = cur.bars.firstOrNull()?.time ?: return
        val requestSeq = barLoadSeq
        val symbol = cur.activeSymbol
        val timeframe = cur.activeTimeframe
        loadingOlderBars = true
        scope.launch {
            try {
                val older = runCatching {
                    market.fetchOlderLiveBars(
                        symbol = symbol,
                        timeframe = timeframe,
                        beforeTimeMs = oldestTimeMs,
                        limit = ChartHistoryPaginationHelper.PAGE_BACKFILL_BARS,
                    )
                }.getOrNull()
                if (requestSeq != barLoadSeq) return@launch
                if (older.isNullOrEmpty()) {
                    historyExhaustedKey = key
                    return@launch
                }
                val merged = ChartHistoryPaginationHelper.mergeOlderBars(
                    existingBars = state.value.bars,
                    olderBars = older,
                    maxBars = ChartHistoryPaginationHelper.MAX_HISTORY_BARS,
                )
                if (merged.size <= state.value.bars.size) {
                    historyExhaustedKey = key
                    return@launch
                }
                val added = merged.size - state.value.bars.size
                AppLog.i(LogTags.MARKET, "Backfilled +$added older bars for $symbol $timeframe (total=${merged.size})")
                state.update { latest ->
                    if (requestSeq != barLoadSeq || latest.activeSymbol != symbol || latest.activeTimeframe != timeframe) latest
                    else latest.copy(
                        bars = merged,
                        ema20 = SeedMarketData.computeEma(merged, 20),
                        ema50 = SeedMarketData.computeEma(merged, 50),
                    )
                }
            } finally {
                if (requestSeq == barLoadSeq) {
                    loadingOlderBars = false
                }
            }
        }
    }

    fun refreshMtfTrends(symbol: String) {
        val requestSeq = ++mtfLoadSeq
        scope.launch {
            val htfList = listOf("15m", "1h", "4h", "1d")
            val pairs = htfList.map { tf ->
                async {
                    val fetched = runCatching { market.fetchLiveBars(symbol, tf, 64) }.getOrNull()
                    val bars = fetched?.first
                    if (bars != null && bars.size >= 20) {
                        tf to ChartMtfHelper.classifyTrend(tf, bars).direction.name
                    } else null
                }
            }.awaitAll().filterNotNull().toMap()
            if (requestSeq != mtfLoadSeq || pairs.isEmpty()) return@launch
            state.update { cur ->
                if (requestSeq != mtfLoadSeq || cur.activeSymbol != symbol) cur
                else cur.copy(mtfTrends = pairs, mtfSymbol = symbol)
            }
        }
    }

    fun openSymbolOnChart(item: WatchlistItem) {
        AppLog.i(LogTags.MARKET, "openSymbolOnChart | ${item.symbol} (${item.displayTitle}) px=${item.price} tf=${state.value.activeTimeframe}")
        val sample = SeedMarketData.generateSampleBars(item.symbol, item.price, state.value.activeTimeframe)
        state.update { cur ->
            cur.copy(
                activeTab = BottomTab.CHART,
                activeSymbol = item.symbol,
                activeDisplaySymbol = item.displayTitle,
                activeExchange = item.exchange,
                activePrice = item.price,
                activeChangePct = item.changePct,
                activeChangeAbs = item.price * (item.changePct / 100.0),
                bars = sample,
                ema20 = SeedMarketData.computeEma(sample, 20),
                ema50 = SeedMarketData.computeEma(sample, 50),
                mtfTrends = if (cur.mtfSymbol == item.symbol) cur.mtfTrends else emptyMap(),
                mtfSymbol = item.symbol,
            )
        }
        loadActiveSymbolLiveBars(item.symbol, state.value.activeTimeframe)
        refreshMtfTrends(item.symbol)
    }

    fun selectTimeframe(tf: String) {
        AppLog.i(LogTags.MARKET, "selectTimeframe | ${state.value.activeSymbol} ${state.value.activeTimeframe} -> $tf")
        LocalPrefs.putString("active_tf", tf)
        val cur = state.value
        val placeholder = SeedMarketData.generateSampleBars(cur.activeSymbol, cur.activePrice, tf)
        state.update {
            it.copy(
                activeTimeframe = tf,
                bars = placeholder,
                ema20 = SeedMarketData.computeEma(placeholder, 20),
                ema50 = SeedMarketData.computeEma(placeholder, 50),
            )
        }
        loadActiveSymbolLiveBars(cur.activeSymbol, tf)
    }

    fun searchSymbols(query: String) {
        searchJob?.cancel()
        val q = query.trim()
        if (q.isEmpty()) {
            state.update { it.copy(searchResults = emptyList(), searching = false) }
            return
        }
        state.update { it.copy(searching = true) }
        searchJob = scope.launch {
            delay(220)
            val remote = runCatching { market.searchTradingViewDirect(q, 20) }.getOrNull()
            val localMatches = state.value.watchlist
                .filter {
                    it.symbol.contains(q, ignoreCase = true) ||
                        it.displayTitle.contains(q, ignoreCase = true) ||
                        it.subtitle.contains(q, ignoreCase = true)
                }
                .map {
                    TradingViewSearchResult(
                        symbol = it.symbol,
                        ticker = it.displayTitle,
                        exchange = it.exchange,
                        description = it.subtitle,
                        market = it.feedMode,
                        close = it.price,
                        changePct = it.changePct,
                        rating = it.rating,
                    )
                }
            val merged = ((remote ?: emptyList()) + localMatches).distinctBy { it.symbol.uppercase() }
            state.update { it.copy(searchResults = merged, searching = false) }
        }
    }

    /** Watchlist, indicator & custom-Pine mutations delegated to [WatchlistMutationDelegate] (Wave 95, Cycle 539). */
    fun toggleWatchlistFromSearch(res: TradingViewSearchResult) = mutations.toggleWatchlistFromSearch(res)
    fun addSearchResultAndOpen(res: TradingViewSearchResult) = mutations.addSearchResultAndOpen(res)
    fun addCustomSymbol(rawInput: String) = mutations.addCustomSymbol(rawInput)
    fun removeWatchlistSymbol(symbol: String) = mutations.removeWatchlistSymbol(symbol)
    fun toggleWatchlistPin(symbol: String) = mutations.toggleWatchlistPin(symbol)
    fun moveWatchlistSymbol(symbol: String, delta: Int) = mutations.moveWatchlistSymbol(symbol, delta)
    fun toggleIndicator(indicatorId: String) = mutations.toggleIndicator(indicatorId)
    fun clearAllIndicators() = mutations.clearAllIndicators()
    fun importPineFromDeviceFile(onImported: (CustomPineScript?) -> Unit = {}) = mutations.importPineFromDeviceFile(onImported)
    fun importPineSource(fileName: String, source: String): CustomPineScript? = mutations.importPineSource(fileName, source)
    fun deleteCustomPineScript(id: String) = mutations.deleteCustomPineScript(id)

    companion object {
        fun loadActiveIndicators(): Set<String> =
            LocalPrefsBackupCodec.decodeActiveIndicators(LocalPrefs.getString("active_indicators_v1", ""))

        fun loadCustomPineScripts(json: Json): List<CustomPineScript> {
            val raw = LocalPrefs.getString("custom_pine_scripts_v1", "")
            if (raw.isBlank()) return emptyList()
            val (parsed, dropped) = LocalPrefsBackupCodec.decodeCustomPineScripts(raw, json)
            if (dropped > 0) AppLog.w(LogTags.APP, "Recovered custom_pine_scripts_v1 (dropped=$dropped corrupt entries)")
            return parsed
        }
    }
}
