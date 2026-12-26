package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem

/**
 * Pure KMP watchlist spread-outlier & live open-session filter helper.
 * Reuses [WatchlistSessionHelper.resolveSession] so `Open Now` counts match
 * [WatchlistMoversHelper.summarize] identically.
 */
object WatchlistSpreadAuditHelper {
    const val FX_WIDE_BPS = 5.0
    const val CRYPTO_WIDE_BPS = 15.0
    const val EQUITY_WIDE_BPS = 25.0

    fun isSessionOpen(session: MarketSessionKind): Boolean =
        session == MarketSessionKind.CRYPTO_24_7 ||
            session == MarketSessionKind.FOREX_OPEN ||
            session == MarketSessionKind.US_OPEN ||
            session == MarketSessionKind.SET_OPEN

    fun computeSpreadBps(bid: Double?, ask: Double?): Double? {
        if (bid == null || ask == null) return null
        if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return null
        val spread = ask - bid
        if (spread <= 0.0) return null
        val mid = (bid + ask) / 2.0
        val bps = (spread / mid) * 10_000.0
        return if (bps.isFinite()) bps else null
    }

    fun wideThresholdBps(item: WatchlistItem): Double {
        val cls = item.assetClass.trim().lowercase()
        val sym = item.symbol.trim().uppercase()
        val feed = item.feedMode.trim().lowercase()
        return when {
            cls == "fx" || cls == "forex" || cls.contains("metal") || cls.contains("gold") ||
                sym.startsWith("FX:") || sym.startsWith("OANDA:") -> FX_WIDE_BPS
            cls == "crypto" || feed == "crypto" || sym.endsWith("USDT") ||
                item.exchange.equals("BINANCE", ignoreCase = true) -> CRYPTO_WIDE_BPS
            else -> EQUITY_WIDE_BPS
        }
    }

    fun isWideSpread(item: WatchlistItem): Boolean {
        val bps = computeSpreadBps(item.bid, item.ask) ?: return false
        return bps > wideThresholdBps(item)
    }

    fun countWideSpreads(items: List<WatchlistItem>): Int = items.count { isWideSpread(it) }

    fun filterOpenNow(
        items: List<WatchlistItem>,
        nowUtcMs: Long,
        enabled: Boolean,
    ): List<WatchlistItem> {
        if (!enabled) return items
        return items.filter { item ->
            isSessionOpen(WatchlistSessionHelper.resolveSession(item, nowUtcMs))
        }
    }

    fun wideBadgeLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "สเปรดกว้าง"
        AppLang.EN -> "WIDE"
        AppLang.ZH -> "点差宽"
        AppLang.VI -> "RỘNG"
        AppLang.ID -> "LEBAR"
    }

    fun wideCountLabel(count: Int, lang: AppLang): String = when (lang) {
        AppLang.TH -> "กว้าง $count"
        AppLang.EN -> "Wide $count"
        AppLang.ZH -> "宽点差 $count"
        AppLang.VI -> "Rộng $count"
        AppLang.ID -> "Lebar $count"
    }
}
