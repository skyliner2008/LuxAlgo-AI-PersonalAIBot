package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.ui.watchlist.*

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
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
        // Top Header: "My Watchlist v" + "+" (Add/Search) & Edit/Delete Mode button
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.clickable {
                    val idx = categories.indexOfFirst { it.first == state.activeCategory }
                    val next = categories[(idx + 1) % categories.size].first
                    onSelectCategory(next)
                },
            ) {
                Text(
                    text = categories.find { it.first == state.activeCategory }?.second ?: strings.watchlistTitle,
                    fontSize = 27.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    letterSpacing = (-0.5).sp,
                )
                Spacer(Modifier.width(6.dp))
                Icon(
                    imageVector = Icons.Rounded.KeyboardArrowDown,
                    contentDescription = null,
                    tint = VelaColors.TextSecondary,
                    modifier = Modifier.size(22.dp),
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                CircleHeaderButton(onClick = { if (!state.refreshingWatchlist) onRefresh() }) {
                    if (state.refreshingWatchlist) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            color = VelaColors.AccentCyan,
                            strokeWidth = 2.dp,
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = strings.wlRefresh,
                            tint = VelaColors.AccentCyan,
                            modifier = Modifier.size(19.dp),
                        )
                    }
                }
                CircleHeaderButton(onClick = { showSearchDialog = true }) {
                    Icon(Icons.Rounded.Add, contentDescription = strings.searchTitle, tint = VelaColors.TextPrimary, modifier = Modifier.size(22.dp))
                }
                if (editMode) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(18.dp))
                            .background(VelaColors.BullPillBg)
                            .border(1.dp, VelaColors.AccentCyan, RoundedCornerShape(18.dp))
                            .clickable { editMode = false }
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        Text(strings.doneEditing, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                    }
                } else {
                    CircleHeaderButton(onClick = { editMode = true }) {
                        Icon(
                            imageVector = Icons.Rounded.Edit,
                            contentDescription = strings.editWatchlist,
                            tint = VelaColors.TextPrimary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }

        // Category Horizontal Tab Strip with underline indicator
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            categories.forEach { (cat, label) ->
                val selected = cat == state.activeCategory
                Column(
                    modifier = Modifier
                        .clickable { onSelectCategory(cat) }
                        .padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = label,
                        fontSize = 15.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                        color = if (selected) VelaColors.TextPrimary else VelaColors.TextSecondary,
                    )
                    Spacer(Modifier.height(8.dp))
                    Box(
                        modifier = Modifier
                            .width(if (selected) 88.dp else 0.dp)
                            .height(2.5.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(if (selected) Color(0xFFB7C5DF) else Color.Transparent),
                    )
                }
            }
        }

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

@Composable
private fun CircleHeaderButton(
    onClick: () -> Unit,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = Modifier
            .size(38.dp)
            .clip(CircleShape)
            .background(VelaColors.SurfaceElevated)
            .border(1.dp, VelaColors.BorderSubtle, CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}
