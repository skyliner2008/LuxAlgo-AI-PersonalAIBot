package com.personalaibot.trading.ui.components

import com.personalaibot.trading.indicators.IndicatorDefinition

/**
 * Pure KMP favorites codec and stable pinned-first sorting helper
 * for IndicatorLibraryDialog (persisted in LocalPrefs under PREF_KEY_FAVORITES).
 */
object IndicatorFavoritesHelper {
    const val PREF_KEY_FAVORITES = "indicator_favorites_v1"

    fun decodeFavoriteIds(raw: String?): Set<String> {
        if (raw.isNullOrBlank()) return emptySet()
        return raw.split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toCollection(LinkedHashSet())
    }

    fun encodeFavoriteIds(ids: Set<String>): String =
        ids.map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .sorted()
            .joinToString(",")

    fun toggleFavorite(ids: Set<String>, indicatorId: String): Set<String> {
        val clean = indicatorId.trim()
        if (clean.isEmpty()) return ids
        val next = LinkedHashSet(ids)
        if (!next.remove(clean)) {
            next.add(clean)
        }
        return next
    }

    fun sortPinnedFirst(
        items: List<IndicatorDefinition>,
        favoriteIds: Set<String>,
    ): List<IndicatorDefinition> {
        if (favoriteIds.isEmpty()) return items
        val pinned = mutableListOf<IndicatorDefinition>()
        val rest = mutableListOf<IndicatorDefinition>()
        for (item in items) {
            if (item.id in favoriteIds) pinned.add(item) else rest.add(item)
        }
        return pinned + rest
    }

    fun countFavorites(
        items: List<IndicatorDefinition>,
        favoriteIds: Set<String>,
    ): Int = items.count { it.id in favoriteIds }
}
