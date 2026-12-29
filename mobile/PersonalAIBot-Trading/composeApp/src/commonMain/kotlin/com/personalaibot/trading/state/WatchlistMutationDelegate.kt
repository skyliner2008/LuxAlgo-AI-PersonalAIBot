package com.personalaibot.trading.state

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.OnDevicePineEngine
import com.personalaibot.trading.logging.AppLog
import com.personalaibot.trading.logging.LogTags
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.storage.PlatformFilePicker
import com.personalaibot.trading.ui.screens.WatchlistOrderHelper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Watchlist mutation & indicator/custom-Pine persistence delegate.
 * Extracted from [ChartAndWatchlistCoordinator] (Wave 95, Cycle 539) — zero caller/i18n drift.
 */
internal class WatchlistMutationDelegate(
    private val json: Json,
    private val state: MutableStateFlow<TradingUiState>,
    private val onPersistWatchlist: (List<WatchlistItem>) -> Unit,
    private val onOpenSymbolOnChart: (WatchlistItem) -> Unit,
    private val onSilentRefresh: () -> Unit,
    private val onToast: (String) -> Unit,
) {
    fun toggleWatchlistFromSearch(res: TradingViewSearchResult) {
        val exists = state.value.watchlist.any { it.symbol.equals(res.symbol, ignoreCase = true) }
        if (exists) {
            removeWatchlistSymbol(res.symbol)
        } else {
            val item = MarketAndOfflineCoordinator.buildWatchlistItemFromSearch(res)
            val next = listOf(item) + state.value.watchlist
            state.update { it.copy(watchlist = next) }
            onPersistWatchlist(next)
            onToast(if (state.value.lang == AppLang.TH) "เพิ่ม ${item.displayTitle} เข้า Watchlist แล้ว" else "Added ${item.displayTitle} to Watchlist")
            onSilentRefresh()
        }
    }

    fun addSearchResultAndOpen(res: TradingViewSearchResult) {
        val existing = state.value.watchlist.find { it.symbol.equals(res.symbol, ignoreCase = true) }
        val item = existing ?: MarketAndOfflineCoordinator.buildWatchlistItemFromSearch(res).also { newItem ->
            val next = listOf(newItem) + state.value.watchlist
            state.update { it.copy(watchlist = next) }
            onPersistWatchlist(next)
        }
        onOpenSymbolOnChart(item)
    }

    fun addCustomSymbol(rawInput: String) {
        val clean = rawInput.trim().uppercase()
        if (clean.isEmpty()) return
        val existing = state.value.watchlist.find {
            it.symbol.equals(clean, ignoreCase = true) || it.displayTitle.equals(clean, ignoreCase = true)
        }
        if (existing != null) {
            onToast(if (state.value.lang == AppLang.TH) "${existing.displayTitle} อยู่ในรายการแล้ว" else "${existing.displayTitle} is already in Watchlist")
            return
        }
        val syntheticRes = TradingViewSearchResult(
            symbol = clean,
            ticker = clean.substringAfter(":"),
            exchange = if (clean.contains(":")) clean.substringBefore(":") else if (clean.endsWith("USDT")) "BINANCE" else "LIVE",
            description = "$clean · Custom Watchlist",
            close = 100.0,
            changePct = 0.0,
        )
        val item = MarketAndOfflineCoordinator.buildWatchlistItemFromSearch(syntheticRes)
        val next = listOf(item) + state.value.watchlist
        state.update { it.copy(watchlist = next) }
        onPersistWatchlist(next)
        onToast(if (state.value.lang == AppLang.TH) "เพิ่ม ${item.displayTitle} แล้ว" else "Added ${item.displayTitle}")
        onSilentRefresh()
    }

    fun removeWatchlistSymbol(symbol: String) {
        val cur = state.value.watchlist
        if (cur.size <= 1) {
            onToast(if (state.value.lang == AppLang.TH) "ต้องมีอย่างน้อย 1 สินทรัพย์ในรายการ" else "Keep at least 1 asset in Watchlist")
            return
        }
        val removed = cur.find { it.symbol.equals(symbol, ignoreCase = true) }
        val next = cur.filterNot { it.symbol.equals(symbol, ignoreCase = true) }
        state.update { it.copy(watchlist = next) }
        onPersistWatchlist(next)
        removed?.let {
            onToast(if (state.value.lang == AppLang.TH) "ลบ ${it.displayTitle} ออกจากรายการแล้ว" else "Removed ${it.displayTitle} from Watchlist")
        }
    }

    fun toggleWatchlistPin(symbol: String) {
        val cur = state.value.watchlist
        val next = WatchlistOrderHelper.togglePinned(cur, symbol)
        val toggled = next.find { it.symbol.equals(symbol, ignoreCase = true) } ?: return
        state.update { it.copy(watchlist = next) }
        onPersistWatchlist(next)
        val msg = when (state.value.lang) {
            AppLang.TH -> if (toggled.pinned) "ปักหมุด ${toggled.displayTitle} ไว้บนสุดแล้ว" else "ยกเลิกปักหมุด ${toggled.displayTitle}"
            AppLang.EN -> if (toggled.pinned) "Pinned ${toggled.displayTitle} to top" else "Unpinned ${toggled.displayTitle}"
            AppLang.ZH -> if (toggled.pinned) "已置顶 ${toggled.displayTitle}" else "已取消置顶 ${toggled.displayTitle}"
            AppLang.VI -> if (toggled.pinned) "Đã ghim ${toggled.displayTitle} lên đầu" else "Đã bỏ ghim ${toggled.displayTitle}"
            AppLang.ID -> if (toggled.pinned) "Menyematkan ${toggled.displayTitle} ke atas" else "Batal sematkan ${toggled.displayTitle}"
        }
        onToast(msg)
    }

    fun moveWatchlistSymbol(symbol: String, delta: Int) {
        val cur = state.value
        val next = WatchlistOrderHelper.moveInCategory(cur.watchlist, symbol, cur.activeCategory, delta)
        if (next === cur.watchlist) return
        state.update { it.copy(watchlist = next) }
        onPersistWatchlist(next)
    }

    private fun persistActiveIndicators(ids: Set<String>) {
        LocalPrefs.putString("active_indicators_v1", ids.joinToString(","))
    }

    private fun persistCustomPineScripts(list: List<CustomPineScript>) {
        try {
            val safe = list.map {
                if (it.source.length > 180_000) it.copy(source = MarketAndOfflineCoordinator.compactPineForStorage(it.source)) else it
            }
            LocalPrefs.putString("custom_pine_scripts_v1", json.encodeToString(safe))
        } catch (e: Exception) {
            AppLog.w(LogTags.APP, "persistCustomPineScripts failed: ${e.message}")
        }
    }

    fun toggleIndicator(indicatorId: String) {
        val cur = state.value.activeIndicatorIds
        val next = if (indicatorId in cur) cur - indicatorId else cur + indicatorId
        state.update { it.copy(activeIndicatorIds = next) }
        persistActiveIndicators(next)
        val label = IndicatorEngine.catalog.find { it.id == indicatorId }?.shortName
            ?: state.value.customPineScripts.find { it.id == indicatorId }?.name
            ?: indicatorId
        val added = indicatorId in next
        AppLog.i(LogTags.APP, "Indicator ${if (added) "ENABLED" else "DISABLED"}: $indicatorId (total=${next.size})")
        onToast(if (added) "+ $label (${next.size})" else "− $label")
    }

    fun clearAllIndicators() {
        state.update { it.copy(activeIndicatorIds = emptySet()) }
        persistActiveIndicators(emptySet())
        onToast("Cleared chart indicators")
    }

    fun importPineFromDeviceFile(onImported: (CustomPineScript?) -> Unit = {}) {
        PlatformFilePicker.pickPineFile { picked ->
            if (picked == null) {
                onImported(null)
                return@pickPineFile
            }
            onImported(importPineSource(picked.fileName, picked.content))
        }
    }

    fun importPineSource(fileName: String, source: String): CustomPineScript? {
        val cleanSrc = source.trim()
        if (cleanSrc.isEmpty()) {
            onToast("Pine Script is empty")
            return null
        }
        val meta = OnDevicePineEngine.parseMetadata(cleanSrc, fileName)
        val slug = meta.title
            .lowercase()
            .replace(Regex("[^a-z0-9]+"), "-")
            .trim('-')
            .take(36)
            .ifBlank { "pine-${currentTimeMillis() % 10_000}" }
        val id = "pine-$slug"
        val entry = CustomPineScript(
            id = id,
            name = meta.title,
            fileName = fileName.ifBlank { "$slug.pine" },
            source = cleanSrc,
            overlay = meta.overlay,
            addedAt = currentTimeMillis(),
        )
        val updatedScripts = listOf(entry) + state.value.customPineScripts.filterNot { it.id == id }
        val updatedActive = state.value.activeIndicatorIds + id
        state.update {
            it.copy(
                customPineScripts = updatedScripts,
                activeIndicatorIds = updatedActive,
            )
        }
        persistCustomPineScripts(updatedScripts)
        persistActiveIndicators(updatedActive)
        AppLog.i(
            LogTags.APP,
            "Imported Custom Pine Script: id=$id name='${entry.name}' chars=${cleanSrc.length} features=${meta.detectedFeatures.joinToString()}",
        )
        onToast("✓ Imported ${entry.name} (${meta.detectedFeatures.take(2).joinToString(", ")})")
        return entry
    }

    fun deleteCustomPineScript(id: String) {
        val updatedScripts = state.value.customPineScripts.filterNot { it.id == id }
        val updatedActive = state.value.activeIndicatorIds - id
        state.update {
            it.copy(
                customPineScripts = updatedScripts,
                activeIndicatorIds = updatedActive,
            )
        }
        persistCustomPineScripts(updatedScripts)
        persistActiveIndicators(updatedActive)
        onToast("Deleted custom Pine script")
    }
}
