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
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.lazy.itemsIndexed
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
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.TradingViewSearchResult
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem
import kotlin.math.round

enum class MarketSessionKind {
    CRYPTO_24_7,
    FOREX_OPEN,
    FOREX_CLOSED,
    US_OPEN,
    US_EXTENDED,
    US_CLOSED,
    SET_OPEN,
    SET_CLOSED,
}

/**
 * Pure KMP market session & live bid/ask spread helper (zero java.time dependency).
 */
object WatchlistSessionHelper {
    private const val MS_PER_DAY = 86_400_000L

    private fun floorDiv(a: Long, b: Long): Long = if (a >= 0L) a / b else ((a + 1L) / b) - 1L

    private data class UtcDateTime(
        val year: Int,
        val month: Int, // 1..12
        val day: Int,   // 1..31
        val dow: Int,   // 1=Mon..7=Sun
        val minOfDay: Int,
    )

    private fun toUtcDateTime(epochMs: Long): UtcDateTime {
        val days = floorDiv(epochMs, MS_PER_DAY)
        val msInDay = epochMs - days * MS_PER_DAY
        val minOfDay = (msInDay / 60_000L).toInt()
        val dow = (((days + 3L) % 7L + 7L) % 7L).toInt() + 1

        // Howard Hinnant civil-from-days algorithm
        val z = days + 719_468L
        val era = floorDiv(z, 146_097L)
        val doe = z - era * 146_097L
        val yoe = (doe - doe / 1_460L + doe / 36_524L - doe / 146_096L) / 365L
        var y = yoe + era * 400L
        val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
        val mp = (5L * doy + 2L) / 153L
        val d = (doy - (153L * mp + 2L) / 5L + 1L).toInt()
        val m = (if (mp < 10L) mp + 3L else mp - 9L).toInt()
        if (m <= 2) y += 1L
        return UtcDateTime(y.toInt(), m, d, dow, minOfDay)
    }

    private fun isUsDstUtc(utc: UtcDateTime): Boolean {
        if (utc.month in 4..10) return true
        if (utc.month < 3 || utc.month > 11) return false
        val daysSinceSunday = utc.dow % 7 // Sun=0, Mon=1..Sat=6
        val prevSun = utc.day - daysSinceSunday
        return if (utc.month == 3) {
            if (prevSun < 8) false
            else if (utc.dow == 7 && utc.day in 8..14) utc.minOfDay >= 7 * 60
            else true
        } else {
            // November: ends 1st Sunday 06:00 UTC
            if (prevSun < 1) true
            else if (utc.dow == 7 && utc.day in 1..7) utc.minOfDay < 6 * 60
            else false
        }
    }

    private fun shiftMinutes(dow: Int, minOfDay: Int, deltaMin: Int): Pair<Int, Int> {
        var total = minOfDay + deltaMin
        var nextDow = dow
        while (total < 0) {
            total += 1440
            nextDow = if (nextDow == 1) 7 else nextDow - 1
        }
        while (total >= 1440) {
            total -= 1440
            nextDow = if (nextDow == 7) 1 else nextDow + 1
        }
        return nextDow to total
    }

    fun resolveSession(item: WatchlistItem, nowUtcMs: Long): MarketSessionKind {
        val sym = item.symbol.uppercase()
        val exch = item.exchange.uppercase()
        val cls = item.assetClass.lowercase()
        val feed = item.feedMode.lowercase()

        if (cls == "crypto" || feed == "crypto" || sym.endsWith("USDT") || exch == "BINANCE") {
            return MarketSessionKind.CRYPTO_24_7
        }

        val utc = toUtcDateTime(nowUtcMs)

        // SET Thailand (ICT = UTC+7, Mon-Fri 10:00-12:30 & 14:00-16:30)
        if (exch == "SET" || sym.startsWith("SET:") || feed == "thailand") {
            val (bkkDow, bkkMin) = shiftMinutes(utc.dow, utc.minOfDay, 7 * 60)
            val isWeekday = bkkDow in 1..5
            val morning = bkkMin in (10 * 60) until (12 * 60 + 30)
            val afternoon = bkkMin in (14 * 60) until (16 * 60 + 30)
            return if (isWeekday && (morning || afternoon)) MarketSessionKind.SET_OPEN else MarketSessionKind.SET_CLOSED
        }

        // US Equities (Eastern Time, Mon-Fri 09:30-16:00 regular, 04:00-09:30 & 16:00-20:00 extended)
        if (exch in setOf("NASDAQ", "NYSE", "AMEX", "ARCA") || feed == "america") {
            val offsetMin = if (isUsDstUtc(utc)) -4 * 60 else -5 * 60
            val (etDow, etMin) = shiftMinutes(utc.dow, utc.minOfDay, offsetMin)
            if (etDow !in 1..5) return MarketSessionKind.US_CLOSED
            return when {
                etMin in (9 * 60 + 30) until (16 * 60) -> MarketSessionKind.US_OPEN
                etMin in (4 * 60) until (9 * 60 + 30) || etMin in (16 * 60) until (20 * 60) -> MarketSessionKind.US_EXTENDED
                else -> MarketSessionKind.US_CLOSED
            }
        }

        // Forex & Precious Metals (24/5: Sun 22:00 UTC -> Fri 22:00 UTC)
        val isOpenFx = when (utc.dow) {
            6 -> false
            7 -> utc.minOfDay >= 22 * 60
            5 -> utc.minOfDay < 22 * 60
            else -> true
        }
        return if (isOpenFx) MarketSessionKind.FOREX_OPEN else MarketSessionKind.FOREX_CLOSED
    }

    fun formatSpread(bid: Double?, ask: Double?, spreadLabel: String): String? {
        if (bid == null || ask == null) return null
        if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return null
        val spread = ask - bid
        if (spread <= 0.0) return null
        val mid = (bid + ask) / 2.0
        val bps = (spread / mid) * 10_000.0
        if (!bps.isFinite()) return null
        val formatted = if (bps < 0.1) "<0.1" else {
            val tenths = round(bps * 10.0).toLong()
            "${tenths / 10}.${tenths % 10}"
        }
        return "$spreadLabel ${formatted}bp"
    }

    fun formatUtcClock(epochMs: Long): String {
        if (epochMs <= 0L) return ""
        val days = floorDiv(epochMs, MS_PER_DAY)
        val secInDay = ((epochMs - days * MS_PER_DAY) / 1000L).toInt().coerceIn(0, 86_399)
        val hh = (secInDay / 3600).toString().padStart(2, '0')
        val mm = ((secInDay % 3600) / 60).toString().padStart(2, '0')
        val ss = (secInDay % 60).toString().padStart(2, '0')
        return "$hh:$mm:$ss UTC"
    }
}

private fun sessionLabel(kind: MarketSessionKind, strings: Strings): String = when (kind) {
    MarketSessionKind.CRYPTO_24_7 -> strings.wlSessionCrypto
    MarketSessionKind.FOREX_OPEN -> strings.wlSessionFxOpen
    MarketSessionKind.FOREX_CLOSED -> strings.wlSessionFxClosed
    MarketSessionKind.US_OPEN -> strings.wlSessionUsOpen
    MarketSessionKind.US_EXTENDED -> strings.wlSessionUsExt
    MarketSessionKind.US_CLOSED -> strings.wlSessionUsClosed
    MarketSessionKind.SET_OPEN -> strings.wlSessionSetOpen
    MarketSessionKind.SET_CLOSED -> strings.wlSessionSetClosed
}

private fun sessionColor(kind: MarketSessionKind): Color = when (kind) {
    MarketSessionKind.CRYPTO_24_7 -> VelaColors.AccentCyan
    MarketSessionKind.FOREX_OPEN, MarketSessionKind.US_OPEN, MarketSessionKind.SET_OPEN -> VelaColors.BullBright
    MarketSessionKind.US_EXTENDED -> Color(0xFFF59E0B)
    MarketSessionKind.FOREX_CLOSED, MarketSessionKind.US_CLOSED, MarketSessionKind.SET_CLOSED -> VelaColors.TextMuted
}

/**
 * Screen 1: Watchlist (เฝ้าดู) — Standalone Vela Mobile Watchlist with FULL Add & Delete:
 *  - "+" button opens live TradingView + Binance Search with dedicated "+ เพิ่ม / ✓" Add/Remove toggle & Custom Ticker add!
 *  - Edit button (pencil icon) OR Long-Press any row enters Edit Mode with crisp red Delete buttons!
 *  - All additions & deletions persist locally on-device!
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalMaterial3Api::class)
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
    val wideSpreadCount = remember(filteredItems) {
        WatchlistSpreadAuditHelper.countWideSpreads(filteredItems)
    }
    val highFrictionCount = remember(filteredItems) {
        WatchlistCostRatioHelper.countHighFriction(filteredItems)
    }
    val liquidityWindow = remember(nowUtcMs) {
        WatchlistLiquidityWindowHelper.evaluate(nowUtcMs)
    }
    val ratingSkew = remember(filteredItems) {
        WatchlistRatingSkewHelper.summarize(filteredItems)
    }
    val volSkew = remember(filteredItems) {
        WatchlistVolatilitySkewHelper.summarize(filteredItems)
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
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                filterPills.forEach { (filter, label) ->
                    val count = filterCounts[filter] ?: 0
                    val selected = assetFilter == filter
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(16.dp))
                            .background(
                                if (selected) VelaColors.AccentCyan.copy(alpha = 0.16f)
                                else VelaColors.SurfaceElevated,
                            )
                            .border(
                                0.8.dp,
                                if (selected) VelaColors.AccentCyan.copy(alpha = 0.7f)
                                else VelaColors.BorderSubtle,
                                RoundedCornerShape(16.dp),
                            )
                            .clickable { assetFilter = filter }
                            .padding(horizontal = 11.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        Text(
                            text = label,
                            fontSize = 11.5.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            color = if (selected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                            maxLines = 1,
                        )
                        Text(
                            text = "$count",
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            color = if (selected) VelaColors.AccentCyan else VelaColors.TextMuted,
                        )
                    }
                }
            }
        }

        // Market Breadth & Top Movers Summary Strip (zero extra API calls)
        if (filteredItems.isNotEmpty()) {
            val breadth = remember(filteredItems, nowUtcMs) {
                WatchlistMoversHelper.summarize(filteredItems, nowUtcMs)
            }
            if (breadth.total > 0) {
                val openLabel = when (state.lang) {
                    AppLang.TH -> "เปิด"
                    AppLang.EN -> "Open"
                    AppLang.ZH -> "开市"
                    AppLang.VI -> "Mở"
                    AppLang.ID -> "Buka"
                }
                val adLabel = when (state.lang) {
                    AppLang.TH -> "ขึ้น/ลง"
                    AppLang.EN -> "A/D"
                    AppLang.ZH -> "涨跌比"
                    AppLang.VI -> "A/D"
                    AppLang.ID -> "A/D"
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 4.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "▲ ${breadth.advancers}",
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BullBright,
                            )
                            Text(
                                text = "▼ ${breadth.decliners}",
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BearBright,
                            )
                            Text(
                                text = "$adLabel ${WatchlistMoversHelper.formatRatio(breadth)}",
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (liquidityWindow != null) {
                                val liqColor = when {
                                    liquidityWindow.isPeakLiquidity -> VelaColors.BullBright
                                    liquidityWindow.isThinLiquidity -> VelaColors.WarnAmber
                                    else -> VelaColors.AccentCyan
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(5.dp))
                                        .background(liqColor.copy(alpha = 0.14f))
                                        .border(0.6.dp, liqColor.copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                                        .padding(horizontal = 5.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = WatchlistLiquidityWindowHelper.pillText(liquidityWindow.kind, state.lang),
                                        fontSize = 8.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = liqColor,
                                        maxLines = 1,
                                    )
                                }
                            }
                            if (ratingSkew.state != WatchlistRatingSkewState.EMPTY) {
                                val rColor = when (ratingSkew.state) {
                                    WatchlistRatingSkewState.BULLISH -> VelaColors.BullBright
                                    WatchlistRatingSkewState.BEARISH -> VelaColors.BearBright
                                    WatchlistRatingSkewState.MIXED, WatchlistRatingSkewState.EMPTY -> VelaColors.TextSecondary
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(5.dp))
                                        .background(rColor.copy(alpha = 0.14f))
                                        .border(0.6.dp, rColor.copy(alpha = 0.4f), RoundedCornerShape(5.dp))
                                        .padding(horizontal = 5.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = WatchlistRatingSkewHelper.pillText(ratingSkew, state.lang),
                                        fontSize = 8.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = rColor,
                                        maxLines = 1,
                                    )
                                }
                            }
                            if (volSkew.state != WatchlistVolSkewState.EMPTY) {
                                val vColor = when (volSkew.state) {
                                    WatchlistVolSkewState.OUTLIER_SPIKE -> VelaColors.WarnAmber
                                    WatchlistVolSkewState.ACTIVE -> VelaColors.AccentCyan
                                    WatchlistVolSkewState.CALM, WatchlistVolSkewState.EMPTY -> VelaColors.TextSecondary
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(5.dp))
                                        .background(vColor.copy(alpha = 0.14f))
                                        .border(0.6.dp, vColor.copy(alpha = 0.4f), RoundedCornerShape(5.dp))
                                        .padding(horizontal = 5.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = WatchlistVolatilitySkewHelper.pillText(volSkew, state.lang),
                                        fontSize = 8.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = vColor,
                                        maxLines = 1,
                                    )
                                }
                            }
                            if (wideSpreadCount > 0) {
                                Text(
                                    text = WatchlistSpreadAuditHelper.wideCountLabel(wideSpreadCount, state.lang),
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.BearBright,
                                )
                            }
                            if (highFrictionCount > 0) {
                                Text(
                                    text = WatchlistCostRatioHelper.highFrictionCountLabel(highFrictionCount, state.lang),
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.WarnAmber,
                                )
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(if (openNowOnly) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                    .border(
                                        0.7.dp,
                                        if (openNowOnly) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                        RoundedCornerShape(6.dp),
                                    )
                                    .clickable { openNowOnly = !openNowOnly }
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = "$openLabel ${breadth.openSessions}/${filteredItems.size}",
                                    fontSize = 9.5.sp,
                                    fontWeight = if (openNowOnly) FontWeight.Bold else FontWeight.Medium,
                                    fontFamily = FontFamily.Monospace,
                                    color = if (openNowOnly) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                )
                            }
                        }
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(3.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(VelaColors.BorderSubtle),
                    ) {
                        if (breadth.advancers > 0) {
                            Box(modifier = Modifier.weight(breadth.advancers.toFloat()).height(3.dp).background(VelaColors.BullBright))
                        }
                        if (breadth.flat > 0) {
                            Box(modifier = Modifier.weight(breadth.flat.toFloat()).height(3.dp).background(VelaColors.TextMuted.copy(alpha = 0.5f)))
                        }
                        if (breadth.decliners > 0) {
                            Box(modifier = Modifier.weight(breadth.decliners.toFloat()).height(3.dp).background(VelaColors.BearBright))
                        }
                    }
                    if (breadth.topGainer != null || breadth.topLoser != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            breadth.topGainer?.let { g ->
                                val item = filteredItems.firstOrNull { it.symbol == g.symbol }
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(VelaColors.BullBright.copy(alpha = 0.10f))
                                        .clickable(enabled = item != null) { item?.let(onOpenSymbol) }
                                        .padding(horizontal = 7.dp, vertical = 3.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = g.displayTitle.take(10),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = VelaColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = WatchlistMoversHelper.formatSignedPct(g.changePct),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.BullBright,
                                    )
                                }
                            }
                            breadth.topLoser?.let { l ->
                                val item = filteredItems.firstOrNull { it.symbol == l.symbol }
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(VelaColors.BearBright.copy(alpha = 0.10f))
                                        .clickable(enabled = item != null) { item?.let(onOpenSymbol) }
                                        .padding(horizontal = 7.dp, vertical = 3.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = l.displayTitle.take(10),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = VelaColors.TextPrimary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        text = WatchlistMoversHelper.formatSignedPct(l.changePct),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.BearBright,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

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
        if (allocation.mode != AllocationSourceMode.EMPTY) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = WatchlistAllocationHelper.headerLabel(allocation, state.lang),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextMuted,
                    maxLines = 1,
                )
                allocation.slices.forEach { slice ->
                    val isDomWarn = allocation.isConcentrated && slice.bucket == allocation.dominantBucket
                    val chipColor = if (isDomWarn) VelaColors.WarnAmber else VelaColors.AccentCyan
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(chipColor.copy(alpha = if (isDomWarn) 0.14f else 0.10f))
                            .border(0.6.dp, chipColor.copy(alpha = if (isDomWarn) 0.55f else 0.30f), RoundedCornerShape(8.dp))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = WatchlistAllocationHelper.chipLabel(slice, state.lang),
                            fontSize = 9.5.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = if (isDomWarn) FontWeight.Bold else FontWeight.Medium,
                            color = chipColor,
                            maxLines = 1,
                        )
                    }
                }
                if (allocation.isConcentrated) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.BearPillBg)
                            .border(0.6.dp, VelaColors.WarnAmber.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = WatchlistAllocationHelper.concentrationBadge(state.lang),
                            fontSize = 9.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.WarnAmber,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WatchlistNoteEditorDialog(
    item: WatchlistItem,
    lang: AppLang,
    initial: WatchlistSymbolNote,
    onSave: (tags: List<String>, note: String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var tags by remember(initial) { mutableStateOf(initial.tags) }
    var noteText by remember(initial) { mutableStateOf(initial.note) }
    var customTag by remember { mutableStateOf("") }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(18.dp)),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${item.displayTitle} · ${WatchlistNotesHelper.editNoteCd(lang)}",
                        fontSize = 14.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    text = t5(
                        "แท็กแผนเทรด (สูงสุด 4)",
                        "Setup tags (max 4)",
                        "策略标签（最多 4 个）",
                        "Thẻ chiến lược (tối đa 4)",
                        "Tag setup (maks 4)",
                    ),
                    fontSize = 11.sp,
                    color = VelaColors.TextMuted,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    WatchlistNotesHelper.PRESET_TAGS.forEach { preset ->
                        val active = tags.any { it.equals(preset, ignoreCase = true) }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.22f) else VelaColors.SurfaceElevated)
                                .border(
                                    0.8.dp,
                                    if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                    RoundedCornerShape(8.dp),
                                )
                                .clickable { tags = WatchlistNotesHelper.toggleTag(tags, preset) }
                                .padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = "#$preset",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                            )
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = customTag,
                        onValueChange = { if (it.length <= WatchlistNotesHelper.MAX_TAG_LEN) customTag = it },
                        singleLine = true,
                        placeholder = {
                            Text(
                                t5("เพิ่มแท็กเอง...", "Custom tag...", "自定义标签...", "Thẻ tùy chỉnh...", "Tag kustom..."),
                                fontSize = 12.sp,
                                color = VelaColors.TextMuted,
                            )
                        },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.AccentCyan,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                        ),
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.AccentCyan.copy(alpha = 0.18f))
                            .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                            .clickable {
                                val next = WatchlistNotesHelper.toggleTag(tags, customTag)
                                tags = next
                                customTag = ""
                            }
                            .padding(horizontal = 12.dp, vertical = 14.dp),
                    ) {
                        Text(
                            text = t5("เพิ่ม", "Add", "添加", "Thêm", "Tambah"),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                    }
                }
                OutlinedTextField(
                    value = noteText,
                    onValueChange = { if (it.length <= WatchlistNotesHelper.MAX_NOTE_LEN) noteText = it },
                    label = {
                        Text(
                            t5("โน้ตสั้น (${noteText.length}/120)", "Quick note (${noteText.length}/120)", "备注 (${noteText.length}/120)", "Ghi chú (${noteText.length}/120)", "Catatan (${noteText.length}/120)"),
                            fontSize = 11.5.sp,
                        )
                    },
                    maxLines = 3,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.WarnAmber,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("ล้าง", "Clear", "清空", "Xóa", "Hapus"),
                        fontSize = 12.sp,
                        color = VelaColors.BearBright,
                        modifier = Modifier
                            .clickable {
                                tags = emptyList()
                                noteText = ""
                            }
                            .padding(vertical = 6.dp, horizontal = 4.dp),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable(onClick = onDismiss)
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = t5("ยกเลิก", "Cancel", "取消", "Hủy", "Batal"),
                                fontSize = 12.sp,
                                color = VelaColors.TextSecondary,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.BullBright)
                                .clickable { onSave(tags, noteText) }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        ) {
                            Text(
                                text = t5("บันทึก", "Save", "保存", "Lưu", "Simpan"),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF04130B),
                            )
                        }
                    }
                }
            }
        }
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

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun WatchlistAssetRow(
    item: WatchlistItem,
    strings: Strings,
    lang: AppLang,
    note: WatchlistSymbolNote? = null,
    nowUtcMs: Long,
    maxAbsMove: Double,
    rangeMetrics: WatchlistRangeMetrics? = null,
    editMode: Boolean,
    canMoveUp: Boolean,
    canMoveDown: Boolean,
    removeLabel: String,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onEditNote: () -> Unit = {},
    onTogglePin: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onDelete: () -> Unit,
) {
    val isUp = item.changePct >= 0.0
    val arrow = if (isUp) "▲" else "▼"
    val pillBg = if (isUp) VelaColors.BullPillBg else VelaColors.BearPillBg
    val pillFg = if (isUp) VelaColors.BullBright else VelaColors.BearBright
    val session = remember(item.symbol, item.exchange, item.assetClass, item.feedMode, nowUtcMs / 60_000L) {
        WatchlistSessionHelper.resolveSession(item, nowUtcMs)
    }
    val sColor = sessionColor(session)
    val spreadText = remember(item.bid, item.ask, strings.wlSpreadLabel) {
        WatchlistSessionHelper.formatSpread(item.bid, item.ask, strings.wlSpreadLabel)
    }
    val momentumBar = remember(item.changePct, item.bid, item.ask, item.assetClass, maxAbsMove) {
        WatchlistFilterHelper.computeMomentumBar(item, maxAbsMove)
    }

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
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = item.displayTitle,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (item.pinned) {
                        Icon(
                            imageVector = Icons.Rounded.Star,
                            contentDescription = strings.wlPin,
                            tint = VelaColors.WarnAmber,
                            modifier = Modifier.size(13.dp),
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(sColor.copy(alpha = 0.14f))
                            .border(0.6.dp, sColor.copy(alpha = 0.35f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 5.dp, vertical = 1.5.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(4.5.dp)
                                .clip(CircleShape)
                                .background(sColor),
                        )
                        Text(
                            text = sessionLabel(session, strings),
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                            color = sColor,
                            maxLines = 1,
                        )
                    }
                }
                Spacer(Modifier.height(2.dp))
                Text(
                    text = item.subtitle,
                    fontSize = 13.sp,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (note != null && (note.tags.isNotEmpty() || note.note.isNotBlank())) {
                    Spacer(Modifier.height(3.dp))
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        note.tags.take(2).forEach { tag ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                    .border(0.6.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(4.dp))
                                    .clickable(onClick = onEditNote)
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = "#$tag",
                                    fontSize = 8.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.AccentCyan,
                                    maxLines = 1,
                                )
                            }
                        }
                        WatchlistNotesHelper.noteSnippet(note, 18)?.let { snippet ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(VelaColors.WarnAmber.copy(alpha = 0.12f))
                                    .border(0.6.dp, VelaColors.WarnAmber.copy(alpha = 0.35f), RoundedCornerShape(4.dp))
                                    .clickable(onClick = onEditNote)
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = snippet,
                                    fontSize = 8.5.sp,
                                    color = VelaColors.WarnAmber,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .width(72.dp)
                            .height(3.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(Color(0xFF1A2230)),
                    ) {
                        if (momentumBar.fillFraction > 0f) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(momentumBar.fillFraction)
                                    .height(3.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(
                                        if (momentumBar.isBullish) VelaColors.BullBright else VelaColors.BearBright,
                                    ),
                            )
                        }
                    }
                    if (momentumBar.tightness != SpreadTightness.UNKNOWN) {
                        val dotColor = when (momentumBar.tightness) {
                            SpreadTightness.TIGHT -> VelaColors.BullBright
                            SpreadTightness.NORMAL -> VelaColors.WarnAmber
                            SpreadTightness.WIDE -> VelaColors.BearBright
                            SpreadTightness.UNKNOWN -> Color.Transparent
                        }
                        Box(
                            modifier = Modifier
                                .size(5.dp)
                                .clip(CircleShape)
                                .background(dotColor),
                        )
                    }
                    if (rangeMetrics != null) {
                        val rsColor = when (rangeMetrics.tier) {
                            RelativeStrengthTier.LEADER -> VelaColors.BullBright
                            RelativeStrengthTier.LAGGARD -> VelaColors.BearBright
                            RelativeStrengthTier.NEUTRAL -> VelaColors.TextMuted
                        }
                        Box(
                            modifier = Modifier
                                .width(36.dp)
                                .height(6.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(2.dp)
                                    .clip(RoundedCornerShape(1.dp))
                                    .background(Color(0xFF232C3C)),
                            )
                            Box(
                                modifier = Modifier
                                    .padding(start = (31f * rangeMetrics.rangePosition.coerceIn(0f, 1f)).dp)
                                    .size(5.dp)
                                    .clip(CircleShape)
                                    .background(rsColor),
                            )
                        }
                        Text(
                            text = "RS ${rangeMetrics.percentile}",
                            fontSize = 8.5.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = rsColor,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

        if (editMode) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.AccentCyan.copy(alpha = 0.15f))
                        .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                        .clickable(onClick = onEditNote),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Edit,
                        contentDescription = WatchlistNotesHelper.editNoteCd(lang),
                        tint = VelaColors.AccentCyan,
                        modifier = Modifier.size(14.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (item.pinned) VelaColors.WarnAmber.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                        .border(
                            0.8.dp,
                            if (item.pinned) VelaColors.WarnAmber.copy(alpha = 0.6f) else VelaColors.BorderSubtle,
                            RoundedCornerShape(8.dp),
                        )
                        .clickable(onClick = onTogglePin),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (item.pinned) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                        contentDescription = if (item.pinned) strings.wlUnpin else strings.wlPin,
                        tint = if (item.pinned) VelaColors.WarnAmber else VelaColors.TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                        .clickable(enabled = canMoveUp, onClick = onMoveUp),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowUp,
                        contentDescription = strings.wlMoveUp,
                        tint = if (canMoveUp) VelaColors.TextPrimary else VelaColors.TextMuted.copy(alpha = 0.35f),
                        modifier = Modifier.size(18.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceElevated)
                        .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                        .clickable(enabled = canMoveDown, onClick = onMoveDown),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowDown,
                        contentDescription = strings.wlMoveDown,
                        tint = if (canMoveDown) VelaColors.TextPrimary else VelaColors.TextMuted.copy(alpha = 0.35f),
                        modifier = Modifier.size(18.dp),
                    )
                }
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.BearPillBg)
                        .border(0.8.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                        .clickable(onClick = onDelete),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.DeleteOutline,
                        contentDescription = removeLabel,
                        tint = VelaColors.BearBright,
                        modifier = Modifier.size(16.dp),
                    )
                }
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
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    if (spreadText != null) {
                        val isWide = WatchlistSpreadAuditHelper.isWideSpread(item)
                        val costRatio = remember(item.bid, item.ask, item.changePct) {
                            WatchlistCostRatioHelper.evaluate(item)
                        }
                        if (isWide) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(VelaColors.BearPillBg)
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = WatchlistSpreadAuditHelper.wideBadgeLabel(lang),
                                    fontSize = 8.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.BearBright,
                                    maxLines = 1,
                                )
                            }
                        }
                        if (costRatio != null && costRatio.tier != WatchlistCostRatioTier.EFFICIENT) {
                            val fricColor = if (costRatio.tier == WatchlistCostRatioTier.HIGH_FRICTION) VelaColors.BearBright else VelaColors.WarnAmber
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(fricColor.copy(alpha = 0.14f))
                                    .padding(horizontal = 4.dp, vertical = 1.dp),
                            ) {
                                Text(
                                    text = WatchlistCostRatioHelper.badgeText(costRatio, lang),
                                    fontSize = 8.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = fricColor,
                                    maxLines = 1,
                                )
                            }
                        }
                        Text(
                            text = spreadText,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            color = if (isWide) VelaColors.BearBright else VelaColors.TextMuted,
                        )
                    }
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
}

@OptIn(ExperimentalLayoutApi::class)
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
                val quickSuggestions = remember(existingSymbols) {
                    WatchlistOrderHelper.availableQuickAddSuggestions(existingSymbols)
                }
                if (!searching && query.isBlank() && results.isEmpty() && quickSuggestions.isNotEmpty()) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = strings.wlQuickAddTitle,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextMuted,
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            quickSuggestions.forEach { sym ->
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(VelaColors.SurfaceElevated)
                                        .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                        .clickable { onAddCustom(sym) }
                                        .padding(horizontal = 9.dp, vertical = 5.dp),
                                ) {
                                    Icon(Icons.Rounded.Add, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(12.dp))
                                    Text(
                                        text = sym.substringAfter(':'),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextPrimary,
                                    )
                                }
                            }
                        }
                    }
                }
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
