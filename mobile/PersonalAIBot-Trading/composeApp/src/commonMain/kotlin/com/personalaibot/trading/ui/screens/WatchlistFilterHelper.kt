package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs

enum class WatchlistAssetFilter {
    ALL,
    CRYPTO,
    FX_METALS,
    STOCKS,
}

enum class SpreadTightness {
    TIGHT,
    NORMAL,
    WIDE,
    UNKNOWN,
}

data class MomentumBarSpec(
    val fillFraction: Float,
    val isBullish: Boolean,
    val spreadBps: Double?,
    val tightness: SpreadTightness,
)

/**
 * Pure KMP helper for Watchlist asset-class quick filtering, live filter counts,
 * and compact intraday momentum + bid/ask spread visual bars (zero network calls).
 */
object WatchlistFilterHelper {

    fun classifyAssetFilter(item: WatchlistItem): WatchlistAssetFilter {
        val sym = item.symbol.trim().uppercase()
        val exch = item.exchange.trim().uppercase()
        val cls = item.assetClass.trim().lowercase()
        val feed = item.feedMode.trim().lowercase()

        if (cls == "crypto" || feed == "crypto" || sym.endsWith("USDT") || exch == "BINANCE") {
            return WatchlistAssetFilter.CRYPTO
        }
        if (
            cls in setOf("forex", "fx", "metal", "metals", "commodity", "commodities") ||
            exch in setOf("OANDA", "FX", "FX_IDC", "FOREXCOM", "COMEX") ||
            sym.startsWith("OANDA:") ||
            sym.startsWith("FX:") ||
            sym.contains("XAU") ||
            sym.contains("XAG")
        ) {
            return WatchlistAssetFilter.FX_METALS
        }
        return WatchlistAssetFilter.STOCKS
    }

    fun countByFilter(items: List<WatchlistItem>): Map<WatchlistAssetFilter, Int> {
        var crypto = 0
        var fxMetals = 0
        var stocks = 0
        for (item in items) {
            when (classifyAssetFilter(item)) {
                WatchlistAssetFilter.CRYPTO -> crypto++
                WatchlistAssetFilter.FX_METALS -> fxMetals++
                WatchlistAssetFilter.STOCKS -> stocks++
                WatchlistAssetFilter.ALL -> Unit
            }
        }
        return mapOf(
            WatchlistAssetFilter.ALL to items.size,
            WatchlistAssetFilter.CRYPTO to crypto,
            WatchlistAssetFilter.FX_METALS to fxMetals,
            WatchlistAssetFilter.STOCKS to stocks,
        )
    }

    fun filterAndSort(
        items: List<WatchlistItem>,
        filter: WatchlistAssetFilter,
    ): List<WatchlistItem> {
        val narrowed = if (filter == WatchlistAssetFilter.ALL) {
            items
        } else {
            items.filter { classifyAssetFilter(it) == filter }
        }
        return WatchlistOrderHelper.sortPinnedFirst(narrowed)
    }

    fun computeReferenceMaxMove(items: List<WatchlistItem>): Double {
        var maxMove = 2.0
        for (item in items) {
            val absChg = if (item.changePct.isFinite()) abs(item.changePct) else 0.0
            if (absChg > maxMove) maxMove = absChg
        }
        return maxMove.coerceAtMost(15.0)
    }

    fun computeMomentumBar(
        item: WatchlistItem,
        maxAbsChangePct: Double = 5.0,
    ): MomentumBarSpec {
        val safeChange = if (item.changePct.isFinite()) item.changePct else 0.0
        val safeMax = maxOf(0.5, if (maxAbsChangePct.isFinite()) maxAbsChangePct else 5.0)
        val rawFraction = (abs(safeChange) / safeMax).coerceIn(0.0, 1.0).toFloat()
        val fillFraction = if (abs(safeChange) > 0.005) maxOf(0.06f, rawFraction) else 0.0f

        val spreadBps = run {
            val bid = item.bid
            val ask = item.ask
            if (bid == null || ask == null) return@run null
            if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return@run null
            val spread = ask - bid
            if (spread <= 0.0) return@run 0.0
            val mid = (bid + ask) / 2.0
            val bps = (spread / mid) * 10_000.0
            if (bps.isFinite()) bps else null
        }

        val isCrypto = classifyAssetFilter(item) == WatchlistAssetFilter.CRYPTO
        val tightness = when {
            spreadBps == null -> SpreadTightness.UNKNOWN
            isCrypto && spreadBps < 2.0 -> SpreadTightness.TIGHT
            isCrypto && spreadBps < 10.0 -> SpreadTightness.NORMAL
            !isCrypto && spreadBps < 3.0 -> SpreadTightness.TIGHT
            !isCrypto && spreadBps < 15.0 -> SpreadTightness.NORMAL
            else -> SpreadTightness.WIDE
        }

        return MomentumBarSpec(
            fillFraction = fillFraction,
            isBullish = safeChange >= 0.0,
            spreadBps = spreadBps,
            tightness = tightness,
        )
    }
}
