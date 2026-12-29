package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.chart.*
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.components.ChartAlertOverlayHelper
import com.personalaibot.trading.ui.components.ChartPositionOverlayHelper
import com.personalaibot.trading.ui.components.IndicatorLibraryDialog
import com.personalaibot.trading.ui.components.VelaCandlestickChart

/**
 * Screen 2: Interactive Chart (กราฟ) — Standalone Vela Mobile Chart:
 *  - Draggable Right Price Axis (vertical candle scaling) + Draggable Bottom Time Axis (horizontal candle scaling)
 *  - Clean Modal Timeframe Picker (1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 1d, 1w)
 *  - Clean Modal Chart / Candle Type Picker (Candles, Hollow Candles, Heikin Ashi, OHLC Bars, Line, Area)
 *  - Full Indicator Library (27 Verified Native Studies + Custom `.pine` Import), Overlays + Sub-Panes
 */
@Composable
fun ChartScreen(
    state: TradingUiState,
    strings: Strings,
    onSelectTimeframe: (String) -> Unit,
    onSelectChartStyle: (ChartStyle) -> Unit,
    onToggleIndicator: (String) -> Unit,
    onClearIndicators: () -> Unit,
    onPickPineFile: () -> Unit,
    onImportPineText: (fileName: String, source: String) -> Unit,
    onDeleteCustomPine: (String) -> Unit,
    onRunPine: (String) -> Unit,
    onSubmitOrder: (action: String, notionalUsd: Double, tpPct: Double?, slPct: Double?) -> Unit,
    onQuickAddAlert: (symbol: String, cond: String, target: Double, note: String) -> Unit,
    onQuickAddAlertLadder: (symbol: String, levels: List<AlertLadderLevel>, skippedCount: Int) -> Unit = { _, _, _ -> },
    onOpenWatchlist: () -> Unit,
    onSelectSymbol: (WatchlistItem) -> Unit = {},
    onClosePosition: (posId: String) -> Unit = {},
    onRearmAlert: (alertId: String) -> Unit = {},
    onDeleteAlert: (alertId: String) -> Unit = {},
    onLoadMoreHistory: () -> Unit = {},
) {
    var showOverlays by remember { mutableStateOf(true) }
    var showTfDialog by remember { mutableStateOf(false) }
    var showStyleDialog by remember { mutableStateOf(false) }
    var showTradeDialog by remember { mutableStateOf(false) }
    var showIndicatorLibrary by remember { mutableStateOf(false) }
    var openLibraryOnChartTab by remember { mutableStateOf(false) }
    var showIntelDialog by remember { mutableStateOf(false) }
    var showQuickAlertDialog by remember { mutableStateOf(false) }
    var alertSeedPrice by remember { mutableStateOf<Double?>(null) }

    val activeSymbolAlerts = remember(state.alerts, state.activeSymbol) {
        ChartAlertOverlayHelper.filterActiveForSymbol(state.alerts, state.activeSymbol)
    }
    val chartSymbolAllAlerts = remember(state.alerts, state.activeSymbol, state.activeDisplaySymbol) {
        ChartCleanupHelper.alertsForSymbol(state.alerts, state.activeSymbol, state.activeDisplaySymbol)
    }
    val activeSymbolPositions = remember(state.positions, state.activeSymbol, state.activeDisplaySymbol) {
        ChartPositionOverlayHelper.filterActiveForSymbol(state.positions, state.activeSymbol, state.activeDisplaySymbol)
    }
    val canStepSymbols = remember(state.watchlist) {
        ChartSymbolStepperHelper.orderedWatchlist(state.watchlist).size >= 2
    }
    val symbolPositionLabel = remember(state.watchlist, state.activeSymbol) {
        ChartSymbolStepperHelper.positionLabel(state.watchlist, state.activeSymbol)
    }

    val cacheFirstBarTime = state.bars.firstOrNull()?.time ?: 0L
    val cacheLastBar = state.bars.lastOrNull()
    val indicatorBundle = remember(
        state.activeSymbol,
        state.activeTimeframe,
        state.bars.size,
        cacheFirstBarTime,
        cacheLastBar?.time,
        cacheLastBar?.close,
        cacheLastBar?.high,
        cacheLastBar?.low,
        cacheLastBar?.volume,
        state.activeIndicatorIds,
        state.customPineScripts,
    ) {
        IndicatorEngine.computeBundleCached(
            symbol = state.activeSymbol,
            timeframe = state.activeTimeframe,
            bars = state.bars,
            activeIds = state.activeIndicatorIds,
            customPineScripts = state.customPineScripts,
        )
    }
    val overlaySummary = remember(state.activeIndicatorIds, state.customPineScripts) {
        ChartOverlaySummaryHelper.summarize(
            activeIds = state.activeIndicatorIds,
            catalog = IndicatorEngine.catalog,
            customScripts = state.customPineScripts,
        )
    }

    val isUp = state.activeChangePct >= 0.0
    val decimals = if (state.activePrice >= 50.0) 2 else if (state.activePrice >= 5.0) 3 else 5

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(VelaColors.ChartBg)
            .statusBarsPadding(),
    ) {
        // Top Vela Quote Overlay Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    AssetEmblem(symbol = state.activeSymbol, size = 22.dp)
                    Text(
                        text = "${state.activeDisplaySymbol}  ·  ${state.activeExchange}  ·  ${state.activeTimeframe}",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Box(
                        modifier = Modifier
                            .size(14.dp)
                            .clip(CircleShape)
                            .background(VelaColors.BullPillBg),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(if (state.liveFeedOnline) VelaColors.BullBright else VelaColors.AccentCyan),
                        )
                    }
                }
                Spacer(Modifier.height(2.dp))
                val sign = if (isUp) "+" else "-"
                val lastBar = state.bars.lastOrNull()
                Text(
                    text = "C ${formatPrice(state.activePrice, decimals)}  $sign${formatPrice(kotlin.math.abs(state.activeChangeAbs), decimals)} ($sign${formatPercent(state.activeChangePct)})",
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = if (isUp) VelaColors.BullBright else VelaColors.BearBright,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (lastBar != null) {
                    Text(
                        text = "O ${formatPrice(lastBar.open, decimals)}  H ${formatPrice(lastBar.high, decimals)}  L ${formatPrice(lastBar.low, decimals)}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }

            // Compact grouped Prev/Next Watchlist symbol stepper (< 1/9 >) + volatility & optional live P&L badges
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (canStepSymbols) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.SurfaceCard)
                            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp)),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(26.dp)
                                .clickable {
                                    ChartSymbolStepperHelper.stepSymbol(state.watchlist, state.activeSymbol, -1)
                                        ?.let(onSelectSymbol)
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.ChevronLeft,
                                contentDescription = strings.chartPrevSymbolCd,
                                tint = VelaColors.TextSecondary,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                        if (symbolPositionLabel != null) {
                            Text(
                                text = symbolPositionLabel,
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                                modifier = Modifier
                                    .clickable { onOpenWatchlist() }
                                    .padding(horizontal = 3.dp, vertical = 4.dp),
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(26.dp)
                                .clickable {
                                    ChartSymbolStepperHelper.stepSymbol(state.watchlist, state.activeSymbol, +1)
                                        ?.let(onSelectSymbol)
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.ChevronRight,
                                contentDescription = strings.chartNextSymbolCd,
                                tint = VelaColors.TextSecondary,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }
                val volSummary = remember(state.bars, state.activePrice) {
                    ChartVolatilityHelper.classify(state.bars, state.activePrice)
                }
                if (activeSymbolPositions.isNotEmpty() || volSummary.valid) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        if (volSummary.valid) {
                            val volColor = when (volSummary.regime) {
                                VolatilityRegime.SPIKE -> VelaColors.BearBright
                                VolatilityRegime.EXPANDING -> VelaColors.WarnAmber
                                VolatilityRegime.CALM -> VelaColors.AccentCyan
                                VolatilityRegime.NORMAL, VolatilityRegime.UNKNOWN -> VelaColors.TextSecondary
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(volColor.copy(alpha = 0.12f))
                                    .border(0.6.dp, volColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 5.dp, vertical = 1.5.dp),
                            ) {
                                Text(
                                    text = "${ChartVolatilityHelper.formatAtrPct(volSummary)} ${ChartVolatilityHelper.regimeLabel(volSummary.regime, state.lang)}",
                                    fontSize = 8.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = volColor,
                                    maxLines = 1,
                                )
                            }
                        }
                        activeSymbolPositions.firstOrNull()?.let { pos ->
                            val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(pnlColor.copy(alpha = 0.14f))
                                    .border(0.8.dp, pnlColor.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                                    .clickable { showTradeDialog = true }
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = ChartPositionOverlayHelper.formatPnlSummary(pos),
                                    fontSize = 9.5.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = pnlColor,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Compact MTF Higher-Timeframe Confluence Strip (tap any pill to switch TF!)
        val activeMtfMap = if (state.mtfSymbol == state.activeSymbol) state.mtfTrends else emptyMap()
        val mtfStates = remember(activeMtfMap, state.activeTimeframe, state.bars) {
            ChartMtfHelper.HTF_TIMEFRAMES.map { tf ->
                val raw = activeMtfMap[tf]
                val dir = if (raw != null) {
                    MtfTrendDirection.fromCode(raw)
                } else if (tf == state.activeTimeframe && state.bars.size >= 20) {
                    ChartMtfHelper.classifyTrend(tf, state.bars).direction
                } else {
                    MtfTrendDirection.NEUTRAL
                }
                MtfTrendState(tf, dir, 0.0)
            }
        }
        val mtfOverall = remember(mtfStates) { ChartMtfHelper.summarizeConfluence(mtfStates) }
        ChartMtfConfluenceStrip(
            strings = strings,
            mtfOverall = mtfOverall,
            mtfStates = mtfStates,
            activeMtfMap = activeMtfMap,
            activeTimeframe = state.activeTimeframe,
            barsSize = state.bars.size,
            onSelectTimeframe = onSelectTimeframe,
        )

        // Decluttered native-Vela telemetry bar: 3 essential pills + 1-tap Details sheet
        ChartTelemetryBar(
            bars = state.bars,
            activePrice = state.activePrice,
            mtfStates = mtfStates,
            activeSymbolAlerts = activeSymbolAlerts,
            lang = state.lang,
            onOpenQuickAlert = { showQuickAlertDialog = true },
        )

        // Quick Active-Indicator Chips & 1-Tap Remove Bar (hidden when empty to maximize chart height)
        val activeChips = remember(state.activeIndicatorIds, state.customPineScripts) {
            ActiveIndicatorChipHelper.resolveChips(
                activeIds = state.activeIndicatorIds,
                catalog = IndicatorEngine.catalog,
                customScripts = state.customPineScripts,
            )
        }
        ActiveIndicatorChipsBar(
            activeChips = activeChips,
            strings = strings,
            onToggleIndicator = onToggleIndicator,
            onClearIndicators = onClearIndicators,
        )

        // Full-Bleed Interactive Vela Candlestick Chart (with Overlays, Sub-Panes & Y/X-Axis Drag Scaling!)
        VelaCandlestickChart(
            displaySymbol = state.activeDisplaySymbol,
            timeframe = state.activeTimeframe,
            chartStyle = state.chartStyle,
            bars = state.bars,
            indicatorBundle = indicatorBundle,
            decisionMarks = state.decisionMarks,
            showOverlays = showOverlays,
            autoLabel = strings.chartAutoScale,
            activeAlerts = activeSymbolAlerts,
            activePositions = activeSymbolPositions,
            onQuickAlertAtPrice = { px ->
                alertSeedPrice = px
                showQuickAlertDialog = true
            },
            onOpenIndicators = {
                openLibraryOnChartTab = true
                showIndicatorLibrary = true
            },
            onRequestMoreHistory = onLoadMoreHistory,
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        )

        // Bottom Chart Control Strip (extracted to ChartControlBars.kt)
        ChartBottomControlBar(
            displaySymbol = state.activeDisplaySymbol,
            activeTimeframe = state.activeTimeframe,
            chartStyle = state.chartStyle,
            strings = strings,
            showOverlays = showOverlays,
            hasActiveOverlays = overlaySummary.hasActive,
            activeOverlayCount = overlaySummary.totalCount,
            activePositionCount = activeSymbolPositions.size,
            activeAlertCount = activeSymbolAlerts.size,
            onOpenWatchlist = onOpenWatchlist,
            onOpenTimeframePicker = { showTfDialog = true },
            onOpenStylePicker = { showStyleDialog = true },
            onOpenIndicatorLibrary = {
                openLibraryOnChartTab = false
                showIndicatorLibrary = true
            },
            onOpenTradeDialog = { showTradeDialog = true },
            onOpenQuickAlert = {
                alertSeedPrice = null
                showQuickAlertDialog = true
            },
            onOpenIntelDialog = { showIntelDialog = true },
        )
    }

    if (showTfDialog) {
        TimeframePickerDialog(
            title = strings.chartTimeframeTitle,
            activeTimeframe = state.activeTimeframe,
            onPick = { tf ->
                showTfDialog = false
                onSelectTimeframe(tf)
            },
            onDismiss = { showTfDialog = false },
        )
    }

    if (showStyleDialog) {
        ChartStylePickerDialog(
            strings = strings,
            activeStyle = state.chartStyle,
            onPick = { st ->
                showStyleDialog = false
                onSelectChartStyle(st)
            },
            onDismiss = { showStyleDialog = false },
        )
    }

    if (showTradeDialog) {
        QuickTradeTicketDialog(
            state = state,
            strings = strings,
            activePositions = activeSymbolPositions,
            onClosePosition = { posId ->
                showTradeDialog = false
                onClosePosition(posId)
            },
            onSubmit = { side, notional, tp, sl ->
                showTradeDialog = false
                onSubmitOrder(side, notional, tp, sl)
            },
            onDismiss = { showTradeDialog = false },
        )
    }

    if (showIndicatorLibrary) {
        IndicatorLibraryDialog(
            lang = state.lang,
            strings = strings,
            activeIndicatorIds = state.activeIndicatorIds,
            customPineScripts = state.customPineScripts,
            initialCategory = null,
            initialOnChartTab = openLibraryOnChartTab,
            onToggleIndicator = onToggleIndicator,
            onClearAll = onClearIndicators,
            onPickPineFile = onPickPineFile,
            onImportPineText = onImportPineText,
            onDeleteCustomPine = onDeleteCustomPine,
            onOpenChart = { showIndicatorLibrary = false },
            onDismiss = { showIndicatorLibrary = false },
        )
    }

    if (showIntelDialog) {
        Intel360Dialog(
            state = state,
            strings = strings,
            onDismiss = { showIntelDialog = false },
        )
    }

    if (showQuickAlertDialog) {
        val seedPx = alertSeedPrice ?: (state.activePrice * 1.005)
        QuickAlertFromChartDialog(
            displaySymbol = state.activeDisplaySymbol,
            currentPrice = state.activePrice,
            initialTargetPrice = seedPx,
            decimals = decimals,
            lang = state.lang,
            strings = strings,
            existingAlerts = chartSymbolAllAlerts,
            onRearmAlert = onRearmAlert,
            onDeleteAlert = onDeleteAlert,
            onCreate = { condition, target, note ->
                showQuickAlertDialog = false
                onQuickAddAlert(state.activeSymbol, condition, target, note)
            },
            onCreateLadder = { levels, skipped ->
                showQuickAlertDialog = false
                onQuickAddAlertLadder(state.activeSymbol, levels, skipped)
            },
            onDismiss = { showQuickAlertDialog = false },
        )
    }
}
