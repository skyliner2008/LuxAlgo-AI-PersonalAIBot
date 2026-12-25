package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem

/**
 * Screen 1: Watchlist (เฝ้าดู) — Standalone Vela Mobile Watchlist with FULL Add & Delete:
 *  - "+" button opens live TradingView + Binance Search with dedicated "+ เพิ่ม / ✓" Add/Remove toggle & Custom Ticker add!
 *  - Edit button (pencil icon) OR Long-Press any row enters Edit Mode with crisp red Delete buttons!
 *  - All additions & deletions persist locally on-device!
 */
@OptIn(ExperimentalFoundationApi::class)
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
) {
    var showSearchDialog by remember { mutableStateOf(false) }
    var editMode by remember { mutableStateOf(false) }

    val categories = listOf(
        WatchlistCategory.MY_WATCHLIST to strings.catWatchlist,
        WatchlistCategory.CRYPTO_MAJORS to strings.catCrypto,
        WatchlistCategory.US_TECH to strings.catUsTech,
        WatchlistCategory.SET_THAILAND to strings.catSetThai,
        WatchlistCategory.FOREX_GOLD to strings.catForexGold,
    )

    val filteredItems = remember(state.watchlist, state.activeCategory) {
        state.watchlist.filter { state.activeCategory in it.categories }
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

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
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

        // Table Column Header: "สัญลักษณ์" | "ล่าสุด · %เปลี่ยน"
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text = strings.colSymbol, fontSize = 12.sp, color = VelaColors.TextMuted)
            Text(
                text = if (editMode) strings.removeSymbol else strings.colLastChange,
                fontSize = 12.sp,
                color = if (editMode) VelaColors.BearBright else VelaColors.TextMuted,
            )
        }

        // Watchlist Rows
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 18.dp),
        ) {
            items(filteredItems, key = { it.symbol }) { item ->
                WatchlistAssetRow(
                    item = item,
                    editMode = editMode,
                    removeLabel = strings.removeSymbol,
                    onClick = { if (!editMode) onOpenSymbol(item) },
                    onLongClick = { editMode = !editMode },
                    onDelete = { onDeleteSymbol(item.symbol) },
                )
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

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun WatchlistAssetRow(
    item: WatchlistItem,
    editMode: Boolean,
    removeLabel: String,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onDelete: () -> Unit,
) {
    val isUp = item.changePct >= 0.0
    val arrow = if (isUp) "▲" else "▼"
    val pillBg = if (isUp) VelaColors.BullPillBg else VelaColors.BearPillBg
    val pillFg = if (isUp) VelaColors.BullBright else VelaColors.BearBright

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .combinedClickable(onClick = onClick, onLongClick = onLongClick)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f),
        ) {
            AssetEmblem(symbol = item.symbol, assetClass = item.assetClass, size = 40.dp)
            Spacer(Modifier.width(13.dp))
            Column {
                Text(
                    text = item.displayTitle,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = item.subtitle,
                    fontSize = 13.sp,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        if (editMode) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(VelaColors.BearPillBg)
                    .border(1.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(10.dp))
                    .clickable(onClick = onDelete)
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Icon(Icons.Rounded.DeleteOutline, contentDescription = removeLabel, tint = VelaColors.BearBright, modifier = Modifier.size(16.dp))
                Text(removeLabel, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.BearBright)
            }
        } else {
            Column(horizontalAlignment = Alignment.End) {
                val priceHighlight = if (item.changePct > 0.05 || item.displayTitle == "XAUUSD") {
                    Color(0xFF102822)
                } else {
                    Color.Transparent
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(priceHighlight)
                        .padding(horizontal = 6.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = formatPrice(item.price, item.decimals),
                        fontSize = 17.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextPrimary,
                    )
                }
                Spacer(Modifier.height(4.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(pillBg)
                        .padding(horizontal = 8.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "$arrow ${formatPercent(item.changePct)}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        fontFamily = FontFamily.Monospace,
                        color = pillFg,
                    )
                }
            }
        }
    }
}

@Composable
private fun SymbolSearchDialog(
    strings: Strings,
    searching: Boolean,
    results: List<TradingViewSearchResult>,
    existingSymbols: Set<String>,
    onQueryChange: (String) -> Unit,
    onToggleAdd: (TradingViewSearchResult) -> Unit,
    onOpen: (TradingViewSearchResult) -> Unit,
    onAddCustom: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.searchTitle, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.size(20.dp).clickable(onClick = onDismiss),
                    )
                }
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = query,
                    onValueChange = {
                        query = it
                        onQueryChange(it)
                    },
                    placeholder = { Text(strings.searchPlaceholder, fontSize = 12.sp, color = VelaColors.TextMuted) },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.AccentCyan) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                // Direct Custom Add pill whenever user types a ticker
                if (query.trim().length >= 2) {
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                            .clickable {
                                onAddCustom(query.trim())
                                query = ""
                            }
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "+ ${query.trim().uppercase()} (${strings.addCustomTicker})",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.AccentCyan,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Icon(Icons.Rounded.Add, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                    }
                }

                Spacer(Modifier.height(10.dp))
                if (searching) {
                    Text("Searching TradingView & Binance live...", fontSize = 12.sp, color = VelaColors.AccentCyan)
                } else {
                    LazyColumn(modifier = Modifier.height(270.dp)) {
                        items(results, key = { it.symbol }) { res ->
                            val isAdded = res.symbol.uppercase() in existingSymbols
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpen(res) }
                                    .padding(vertical = 9.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text(res.symbol, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        text = res.description.ifEmpty { res.exchange } + if (res.close > 0.0) " · ${formatPrice(res.close)}" else "",
                                        fontSize = 11.sp,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                // Dedicated Add / Remove Toggle Button on EVERY search result!
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(if (isAdded) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                        .border(1.dp, if (isAdded) VelaColors.BullBright else VelaColors.AccentCyan, RoundedCornerShape(10.dp))
                                        .clickable { onToggleAdd(res) }
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    if (isAdded) {
                                        Icon(Icons.Rounded.Check, contentDescription = null, tint = VelaColors.BullBright, modifier = Modifier.size(13.dp))
                                    }
                                    Text(
                                        text = if (isAdded) strings.addedSymbol else strings.addSymbol,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (isAdded) VelaColors.BullBright else VelaColors.AccentCyan,
                                    )
                                }
                            }
                            HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.5.dp)
                        }
                    }
                }
            }
        }
    }
}
