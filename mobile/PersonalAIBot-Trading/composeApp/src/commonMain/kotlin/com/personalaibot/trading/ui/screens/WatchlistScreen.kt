package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.ui.watchlist.*

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.VelaColors

/**
 * Screen 1: Watchlist (เฝ้าดู) — Standalone Vela Mobile Watchlist with FULL Add & Delete:
 *  - "+" button opens live TradingView + Binance Search with dedicated "+ เพิ่ม / ✓" Add/Remove toggle & Custom Ticker add!
 *  - Edit button (pencil icon) OR Long-Press any row enters Edit Mode with crisp red Delete buttons!
 *  - All additions & deletions persist locally on-device!
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WatchlistScreen(
    state: TradingUiState,
    strings: Strings,
    onSelectCategory: (WatchlistCategory) -> Unit,
    onOpenSymbol: (WatchlistItem) -> Unit,
    onSearchQuery: (String) -> Unit,
    onToggleSearchResult: (TradingViewSearchResult) -> Unit,
    onOpenSearchResult: (TradingViewSearchResult) -> Unit,
    onAddCustomSymbol: (String) -> Unit,
    onDeleteSymbol: (String) -> Unit,
    onRefresh: () -> Unit,
    onTogglePin: (String) -> Unit = {},
    onMoveSymbol: (String, Int) -> Unit = { _, _ -> },
) {
    var showSearchDialog by remember { mutableStateOf(false) }
    var editMode by remember { mutableStateOf(false) }
    var symbolNotes by remember {
        mutableStateOf(
            WatchlistNotesHelper.decodeNotes(LocalPrefs.getString(WatchlistNotesHelper.PREF_KEY_NOTES, "")),
        )
    }
    var editingNoteItem by remember { mutableStateOf<WatchlistItem?>(null) }
    var assetFilter by remember { mutableStateOf(WatchlistAssetFilter.ALL) }
    var openNowOnly by remember { mutableStateOf(false) }
    var breadthExpanded by remember { mutableStateOf(false) }
    val nowUtcMs = remember(state.lastWatchlistSyncMs, state.watchlist.size) { currentTimeMillis() }

    LaunchedEffect(state.activeCategory) {
        assetFilter = WatchlistAssetFilter.ALL
        openNowOnly = false
    }

    val categories = listOf(
        WatchlistCategory.MY_WATCHLIST to strings.catWatchlist,
        WatchlistCategory.CRYPTO_MAJORS to strings.catCrypto,
        WatchlistCategory.US_TECH to strings.catUsTech,
        WatchlistCategory.SET_THAILAND to strings.catSetThai,
        WatchlistCategory.FOREX_GOLD to strings.catForexGold,
    )

    val categoryItems = remember(state.watchlist, state.activeCategory) {
        state.watchlist.filter { state.activeCategory in it.categories }
    }

    val filterCounts = remember(categoryItems) {
        WatchlistFilterHelper.countByFilter(categoryItems)
    }

    val filteredItems = remember(categoryItems, assetFilter) {
        WatchlistFilterHelper.filterAndSort(categoryItems, assetFilter)
    }
    val visibleItems = remember(filteredItems, nowUtcMs, openNowOnly) {
        WatchlistSpreadAuditHelper.filterOpenNow(filteredItems, nowUtcMs, openNowOnly)
    }

    val maxAbsMove = remember(filteredItems) {
        WatchlistFilterHelper.computeReferenceMaxMove(filteredItems)
    }
    val peerRangeMetrics = remember(filteredItems) {
        WatchlistRangeHelper.computePeerMetrics(filteredItems)
    }

    val filterPills = remember(strings) {
        listOf(
            WatchlistAssetFilter.ALL to strings.wlFilterAll,
            WatchlistAssetFilter.CRYPTO to strings.wlFilterCrypto,
            WatchlistAssetFilter.FX_METALS to strings.wlFilterFxMetals,
            WatchlistAssetFilter.STOCKS to strings.wlFilterStocks,
        )
    }

    val existingSymbols = remember(state.watchlist) {
        state.watchlist.map { it.symbol.uppercase() }.toSet()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ObsidianBg)
            .statusBarsPadding(),
    ) {
        WatchlistHeaderSection(
            categories = categories,
            activeCategory = state.activeCategory,
            refreshingWatchlist = state.refreshingWatchlist,
            editMode = editMode,
            strings = strings,
            onSelectCategory = onSelectCategory,
            onRefresh = onRefresh,
            onOpenSearch = { showSearchDialog = true },
            onToggleEditMode = { editMode = it },
        )

        HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)

        // Asset-Class Quick Filter Pills with Live Counts
        val showFilterRow = remember(filterCounts, assetFilter) {
            assetFilter != WatchlistAssetFilter.ALL ||
                listOf(
                    WatchlistAssetFilter.CRYPTO,
                    WatchlistAssetFilter.FX_METALS,
                    WatchlistAssetFilter.STOCKS,
                ).count { (filterCounts[it] ?: 0) > 0 } >= 2
        }
        if (showFilterRow) {
            WatchlistFilterPillsRow(
                filterPills = filterPills,
                filterCounts = filterCounts,
                assetFilter = assetFilter,
                onSelectFilter = { assetFilter = it },
            )
        }

        // Market Breadth & Top Movers Summary Strip (extracted to WatchlistBreadthCard.kt)
        WatchlistBreadthCard(
            filteredItems = filteredItems,
            nowUtcMs = nowUtcMs,
            lang = state.lang,
            openNowOnly = openNowOnly,
            breadthExpanded = breadthExpanded,
            onToggleOpenNow = { openNowOnly = !openNowOnly },
            onToggleExpanded = { breadthExpanded = !breadthExpanded },
            onOpenSymbol = onOpenSymbol,
        )

        // Table Column Header: "สัญลักษณ์" | Sync clock | "ล่าสุด · %เปลี่ยน"
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(text = strings.colSymbol, fontSize = 12.sp, color = VelaColors.TextMuted)
                val syncLabel = if (state.refreshingWatchlist) {
                    strings.wlRefreshing
                } else {
                    WatchlistSessionHelper.formatUtcClock(state.lastWatchlistSyncMs)
                }
                if (syncLabel.isNotBlank()) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(5.dp)
                                .clip(CircleShape)
                                .background(
                                    if (state.liveFeedOnline) VelaColors.BullBright else VelaColors.TextMuted,
                                ),
                        )
                        Text(
                            text = syncLabel,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            color = if (state.refreshingWatchlist) VelaColors.AccentCyan else VelaColors.TextSecondary,
                        )
                    }
                }
            }
            Text(
                text = if (editMode) strings.removeSymbol else strings.colLastChange,
                fontSize = 12.sp,
                color = if (editMode) VelaColors.BearBright else VelaColors.TextMuted,
            )
        }

        val allocation = remember(state.positions, state.watchlist) {
            WatchlistAllocationHelper.summarize(state.positions, state.watchlist)
        }
        WatchlistAllocationRow(allocation = allocation, lang = state.lang)

        // Watchlist Rows with native Pull-to-Refresh
        PullToRefreshBox(
            isRefreshing = state.refreshingWatchlist,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 18.dp),
            ) {
                if (visibleItems.isEmpty()) {
                    item(key = "wl_empty_filter") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 24.dp, vertical = 48.dp)
                                .clickable(enabled = assetFilter != WatchlistAssetFilter.ALL || openNowOnly) {
                                    assetFilter = WatchlistAssetFilter.ALL
                                    openNowOnly = false
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = strings.wlFilterEmpty,
                                fontSize = 13.sp,
                                color = VelaColors.TextMuted,
                            )
                        }
                    }
                } else {
                    itemsIndexed(visibleItems, key = { _, item -> item.symbol }) { idx, item ->
                        val prevSameGroup = idx > 0 && visibleItems[idx - 1].pinned == item.pinned
                        val nextSameGroup = idx < visibleItems.lastIndex && visibleItems[idx + 1].pinned == item.pinned
                        WatchlistAssetRow(
                            item = item,
                            strings = strings,
                            lang = state.lang,
                            note = symbolNotes[WatchlistNotesHelper.normalizeSymbolKey(item.symbol)],
                            nowUtcMs = nowUtcMs,
                            maxAbsMove = maxAbsMove,
                            rangeMetrics = peerRangeMetrics[item.symbol],
                            editMode = editMode,
                            canMoveUp = prevSameGroup,
                            canMoveDown = nextSameGroup,
                            removeLabel = strings.removeSymbol,
                            onClick = { if (!editMode) onOpenSymbol(item) },
                            onLongClick = { editMode = !editMode },
                            onEditNote = { editingNoteItem = item },
                            onTogglePin = { onTogglePin(item.symbol) },
                            onMoveUp = { onMoveSymbol(item.symbol, -1) },
                            onMoveDown = { onMoveSymbol(item.symbol, 1) },
                            onDelete = { onDeleteSymbol(item.symbol) },
                        )
                    }
                }
            }
        }
    }

    if (showSearchDialog) {
        SymbolSearchDialog(
            strings = strings,
            searching = state.searching,
            results = state.searchResults,
            existingSymbols = existingSymbols,
            onQueryChange = onSearchQuery,
            onToggleAdd = onToggleSearchResult,
            onOpen = { res ->
                showSearchDialog = false
                onOpenSearchResult(res)
            },
            onAddCustom = { raw ->
                onAddCustomSymbol(raw)
            },
            onDismiss = { showSearchDialog = false },
        )
    }

    editingNoteItem?.let { targetItem ->
        val noteKey = WatchlistNotesHelper.normalizeSymbolKey(targetItem.symbol)
        WatchlistNoteEditorDialog(
            item = targetItem,
            lang = state.lang,
            initial = symbolNotes[noteKey] ?: WatchlistSymbolNote(),
            onSave = { tags, noteText ->
                val updated = WatchlistNotesHelper.upsertNote(
                    existing = symbolNotes,
                    symbol = targetItem.symbol,
                    tags = tags,
                    note = noteText,
                    nowMs = currentTimeMillis(),
                )
                symbolNotes = updated
                LocalPrefs.putString(WatchlistNotesHelper.PREF_KEY_NOTES, WatchlistNotesHelper.encodeNotes(updated))
                editingNoteItem = null
            },
            onDismiss = { editingNoteItem = null },
        )
    }
}
