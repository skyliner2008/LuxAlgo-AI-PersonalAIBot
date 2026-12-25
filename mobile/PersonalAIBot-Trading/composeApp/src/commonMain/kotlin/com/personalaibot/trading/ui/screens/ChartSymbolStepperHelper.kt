package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistItem

/**
 * Pure KMP helper for 1-handed Prev/Next symbol stepping on the Mobile Chart header,
 * following [WatchlistOrderHelper.sortPinnedFirst] order with case-insensitive & bare-ticker matching.
 */
object ChartSymbolStepperHelper {

    fun orderedWatchlist(watchlist: List<WatchlistItem>): List<WatchlistItem> {
        if (watchlist.isEmpty()) return emptyList()
        val seen = LinkedHashSet<String>()
        val deduped = ArrayList<WatchlistItem>(watchlist.size)
        for (item in watchlist) {
            val key = item.symbol.trim().uppercase()
            if (key.isNotEmpty() && seen.add(key)) {
                deduped.add(item)
            }
        }
        return WatchlistOrderHelper.sortPinnedFirst(deduped)
    }

    private fun indexOfSymbol(ordered: List<WatchlistItem>, currentSymbol: String): Int {
        val target = currentSymbol.trim().uppercase()
        if (target.isEmpty()) return -1
        val exactIdx = ordered.indexOfFirst { it.symbol.trim().uppercase() == target }
        if (exactIdx >= 0) return exactIdx
        val targetBare = target.substringAfter(':')
        return ordered.indexOfFirst { it.symbol.trim().uppercase().substringAfter(':') == targetBare }
    }

    fun stepSymbol(
        watchlist: List<WatchlistItem>,
        currentSymbol: String,
        delta: Int,
    ): WatchlistItem? {
        if (delta == 0) return null
        val ordered = orderedWatchlist(watchlist)
        if (ordered.size < 2) return null

        val dir = if (delta > 0) 1 else -1
        val curIdx = indexOfSymbol(ordered, currentSymbol)
        if (curIdx < 0) {
            return if (dir > 0) ordered.first() else ordered.last()
        }
        val nextIdx = ((curIdx + dir) % ordered.size + ordered.size) % ordered.size
        return ordered[nextIdx]
    }

    fun positionLabel(
        watchlist: List<WatchlistItem>,
        currentSymbol: String,
    ): String? {
        val ordered = orderedWatchlist(watchlist)
        if (ordered.size < 2) return null
        val curIdx = indexOfSymbol(ordered, currentSymbol)
        if (curIdx < 0) return null
        return "${curIdx + 1}/${ordered.size}"
    }
}
