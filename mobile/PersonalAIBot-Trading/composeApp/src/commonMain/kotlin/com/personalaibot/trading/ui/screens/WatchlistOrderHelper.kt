package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem

/**
 * Pure KMP helper for Watchlist pin-to-top sorting, category-safe reordering,
 * and empty-search quick-add suggestion filtering.
 */
object WatchlistOrderHelper {
    val QUICK_ADD_SUGGESTIONS: List<String> = listOf(
        "BTCUSDT",
        "ETHUSDT",
        "SOLUSDT",
        "OANDA:XAUUSD",
        "FX:EURUSD",
        "NASDAQ:NVDA",
        "NASDAQ:AAPL",
        "SET:PTT",
        "SET:DELTA",
    )

    fun sortPinnedFirst(items: List<WatchlistItem>): List<WatchlistItem> {
        val pinned = ArrayList<WatchlistItem>()
        val regular = ArrayList<WatchlistItem>()
        for (item in items) {
            if (item.pinned) pinned.add(item) else regular.add(item)
        }
        return pinned + regular
    }

    fun togglePinned(items: List<WatchlistItem>, symbol: String): List<WatchlistItem> {
        val updated = items.map { item ->
            if (item.symbol.equals(symbol, ignoreCase = true)) item.copy(pinned = !item.pinned) else item
        }
        return sortPinnedFirst(updated)
    }

    /**
     * Moves [symbol] up ([delta] < 0) or down ([delta] > 0) within its visible
     * pinned/unpinned group inside [category], preserving relative order of unrelated items.
     */
    fun moveInCategory(
        allItems: List<WatchlistItem>,
        symbol: String,
        category: WatchlistCategory,
        delta: Int,
    ): List<WatchlistItem> {
        if (delta == 0) return allItems
        val sorted = sortPinnedFirst(allItems)
        val targetGlobalIdx = sorted.indexOfFirst { it.symbol.equals(symbol, ignoreCase = true) }
        if (targetGlobalIdx == -1) return allItems
        val target = sorted[targetGlobalIdx]
        if (category !in target.categories) return allItems

        val sameGroupIndices = sorted.indices.filter { idx ->
            val candidate = sorted[idx]
            category in candidate.categories && candidate.pinned == target.pinned
        }
        val posInGroup = sameGroupIndices.indexOf(targetGlobalIdx)
        val nextPosInGroup = posInGroup + if (delta < 0) -1 else 1
        if (nextPosInGroup !in sameGroupIndices.indices) return allItems

        val swapGlobalIdx = sameGroupIndices[nextPosInGroup]
        val mutable = sorted.toMutableList()
        val tmp = mutable[targetGlobalIdx]
        mutable[targetGlobalIdx] = mutable[swapGlobalIdx]
        mutable[swapGlobalIdx] = tmp
        return mutable
    }

    fun availableQuickAddSuggestions(
        existingSymbols: Set<String>,
        suggestions: List<String> = QUICK_ADD_SUGGESTIONS,
    ): List<String> {
        val normalizedExisting = existingSymbols.flatMap { raw ->
            val upper = raw.trim().uppercase()
            val bare = upper.substringAfter(':')
            listOf(upper, bare)
        }.toSet()

        return suggestions.filter { candidate ->
            val upper = candidate.trim().uppercase()
            val bare = upper.substringAfter(':')
            upper !in normalizedExisting && bare !in normalizedExisting
        }
    }
}
