package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.round

private const val FLAT_EPS_PCT = 1e-6

data class WatchlistMover(
    val symbol: String,
    val displayTitle: String,
    val changePct: Double,
)

data class WatchlistBreadthSummary(
    val total: Int,
    val advancers: Int,
    val decliners: Int,
    val flat: Int,
    val openSessions: Int,
    val topGainer: WatchlistMover?,
    val topLoser: WatchlistMover?,
    val avgChangePct: Double,
) {
    val advancerSharePct: Float get() = if (total > 0) (advancers.toFloat() / total.toFloat()) * 100f else 0f
    val declinerSharePct: Float get() = if (total > 0) (decliners.toFloat() / total.toFloat()) * 100f else 0f
    val advDecRatio: Double? get() = if (decliners > 0) advancers.toDouble() / decliners.toDouble() else null
    val advDecRatioInfinite: Boolean get() = decliners == 0 && advancers > 0
}

/**
 * Pure KMP watchlist market-breadth & top-movers summary (zero network calls).
 */
object WatchlistMoversHelper {

    fun summarize(items: List<WatchlistItem>, nowUtcMs: Long): WatchlistBreadthSummary {
        if (items.isEmpty()) {
            return WatchlistBreadthSummary(
                total = 0,
                advancers = 0,
                decliners = 0,
                flat = 0,
                openSessions = 0,
                topGainer = null,
                topLoser = null,
                avgChangePct = 0.0,
            )
        }

        var adv = 0
        var dec = 0
        var flat = 0
        var openCount = 0
        var sumPct = 0.0
        var validPctCount = 0
        var gainer: WatchlistMover? = null
        var loser: WatchlistMover? = null

        for (item in items) {
            val session = WatchlistSessionHelper.resolveSession(item, nowUtcMs)
            if (
                session == MarketSessionKind.CRYPTO_24_7 ||
                session == MarketSessionKind.FOREX_OPEN ||
                session == MarketSessionKind.US_OPEN ||
                session == MarketSessionKind.SET_OPEN
            ) {
                openCount++
            }

            val pct = item.changePct
            if (!pct.isFinite()) continue
            validPctCount++
            sumPct += pct
            when {
                pct > FLAT_EPS_PCT -> {
                    adv++
                    if (gainer == null || pct > gainer.changePct) {
                        gainer = WatchlistMover(item.symbol, item.displayTitle, pct)
                    }
                }
                pct < -FLAT_EPS_PCT -> {
                    dec++
                    if (loser == null || pct < loser.changePct) {
                        loser = WatchlistMover(item.symbol, item.displayTitle, pct)
                    }
                }
                else -> flat++
            }
        }

        return WatchlistBreadthSummary(
            total = validPctCount,
            advancers = adv,
            decliners = dec,
            flat = flat,
            openSessions = openCount,
            topGainer = gainer,
            topLoser = loser,
            avgChangePct = if (validPctCount > 0) sumPct / validPctCount.toDouble() else 0.0,
        )
    }

    fun formatRatio(summary: WatchlistBreadthSummary): String = when {
        summary.advDecRatioInfinite -> "∞"
        summary.advDecRatio != null -> (round(summary.advDecRatio!! * 100.0) / 100.0).toString()
        else -> "—"
    }

    fun formatSignedPct(value: Double): String {
        if (!value.isFinite()) return "—"
        val rounded = round(value * 100.0) / 100.0
        val sign = if (rounded > 0.0) "+" else ""
        return "$sign$rounded%"
    }
}
