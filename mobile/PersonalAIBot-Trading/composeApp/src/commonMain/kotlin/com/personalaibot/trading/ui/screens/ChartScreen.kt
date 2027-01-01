package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.ui.components.VelaWebGlChartView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import androidx.compose.ui.Modifier
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.chart.*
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

    // Bar-by-Bar Chart Replay state
    var replayActive by remember { mutableStateOf(false) }
    var replayIndex by remember { mutableIntStateOf(60) }
    var replayPlaying by remember { mutableStateOf(false) }
    var replaySpeedMs by remember { mutableLongStateOf(800L) }

    // Chart Renderer Mode: "native" (Compose Canvas) vs "webgl" (Embedded Vela WebGL2 + Vela-pinets)
    var useVelaWebGl by remember {
        mutableStateOf(LocalPrefs.getString("chart_renderer_mode", "native") == "webgl")
    }

    LaunchedEffect(state.activeSymbol, state.activeTimeframe) {
        replayActive = false
        replayPlaying = false
    }
    LaunchedEffect(replayActive, replayPlaying, replaySpeedMs, state.bars.size) {
        while (replayActive && replayPlaying) {
            delay(replaySpeedMs)
            if (replayIndex >= state.bars.size) {
                replayPlaying = false
            } else {
                replayIndex += 1
            }
        }
    }
    val effectiveBars = remember(state.bars, replayActive, replayIndex) {
        if (replayActive && state.bars.size >= 25) {
            state.bars.take(replayIndex.coerceIn(25, state.bars.size))
        } else {
            state.bars
        }
    }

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

    val cacheFirstBarTime = effectiveBars.firstOrNull()?.time ?: 0L
    val cacheLastBar = effectiveBars.lastOrNull()
    val indicatorBundle = remember(
        state.activeSymbol,
        state.activeTimeframe,
        effectiveBars.size,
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
            bars = effectiveBars,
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
        // Top Vela Quote Overlay Header (extracted to ChartQuoteHeader.kt)
        ChartQuoteHeader(
            state = state,
            strings = strings,
            isUp = isUp,
            decimals = decimals,
            canStepSymbols = canStepSymbols,
            symbolPositionLabel = symbolPositionLabel,
            activeSymbolPositions = activeSymbolPositions,
            onSelectSymbol = onSelectSymbol,
            onOpenWatchlist = onOpenWatchlist,
            onOpenTradeDialog = { showTradeDialog = true },
        )

        // Compact MTF Higher-Timeframe Confluence Strip (tap any pill to switch TF!)
        val activeMtfMap = if (state.mtfSymbol == state.activeSymbol) state.mtfTrends else emptyMap()
        val mtfStates = remember(
            activeMtfMap,
            state.activeTimeframe,
            state.bars.size,
            cacheFirstBarTime,
            cacheLastBar?.time,
            cacheLastBar?.close,
        ) {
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

        // Bar-by-Bar Replay Strip (shown when Replay Mode active)
        if (replayActive && state.bars.size >= 25) {
            ChartReplayControlBar(
                totalBars = state.bars.size,
                replayIndex = replayIndex,
                playing = replayPlaying,
                speedMs = replaySpeedMs,
                onStepBack = {
                    replayPlaying = false
                    replayIndex = (replayIndex - 1).coerceAtLeast(25)
                },
                onTogglePlay = { replayPlaying = !replayPlaying },
                onStepForward = {
                    replayPlaying = false
                    replayIndex = (replayIndex + 1).coerceAtMost(state.bars.size)
                },
                onCycleSpeed = {
                    replaySpeedMs = when {
                        replaySpeedMs > 600L -> 400L
                        replaySpeedMs > 250L -> 200L
                        else -> 800L
                    }
                },
                onSeek = { idx ->
                    replayPlaying = false
                    replayIndex = idx.coerceIn(25, state.bars.size)
                },
                onExit = {
                    replayPlaying = false
                    replayActive = false
                },
            )
        }

        // Compact Renderer Switcher: Native Compose vs Embedded Vela WebGL2 + Vela-pinets
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = if (state.lang == AppLang.TH) {
                    if (useVelaWebGl) "โหมดกราฟ: Vela WebGL2 · ออฟไลน์" else "โหมดกราฟ: Native Compose"
                } else {
                    if (useVelaWebGl) "Renderer: Vela WebGL2 · Offline" else "Renderer: Native Compose"
                },
                modifier = Modifier
                    .weight(1f)
                    .padding(end = 6.dp),
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                color = if (useVelaWebGl) VelaColors.AccentCyan else VelaColors.TextMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                listOf(false to "Native", true to "Vela WebGL").forEach { (isWebGl, label) ->
                    val selected = useVelaWebGl == isWebGl
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(
                                if (selected) {
                                    if (isWebGl) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated
                                } else {
                                    VelaColors.SurfaceCard
                                },
                            )
                            .border(
                                0.7.dp,
                                if (selected) {
                                    if (isWebGl) VelaColors.AccentCyan else VelaColors.BorderStrong
                                } else {
                                    VelaColors.BorderSubtle
                                },
                                RoundedCornerShape(6.dp),
                            )
                            .clickable {
                                useVelaWebGl = isWebGl
                                LocalPrefs.putString("chart_renderer_mode", if (isWebGl) "webgl" else "native")
                            }
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = label,
                            fontSize = 9.5.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            softWrap = false,
                            color = if (selected) {
                                if (isWebGl) VelaColors.AccentCyan else VelaColors.TextPrimary
                            } else {
                                VelaColors.TextMuted
                            },
                        )
                    }
                }
            }
        }

        // Full-Bleed Interactive Chart (Native Compose OR Offline Embedded Vela WebGL2 + Vela-pinets)
        if (useVelaWebGl) {
            VelaWebGlChartView(
                symbol = state.activeSymbol,
                timeframe = state.activeTimeframe,
                bars = effectiveBars,
                activeIndicatorIds = state.activeIndicatorIds,
                customPineScripts = state.customPineScripts,
                replayKey = if (replayActive) "replay-$replayIndex" else "live",
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
            )
        } else {
            VelaCandlestickChart(
                displaySymbol = state.activeDisplaySymbol,
                timeframe = state.activeTimeframe,
                chartStyle = state.chartStyle,
                bars = effectiveBars,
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
        }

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
        MarketLabDialog(
            state = state,
            onStartReplay = {
                if (state.bars.size >= 25) {
                    replayIndex = (state.bars.size * 6 / 10).coerceIn(25, state.bars.size)
                    replayPlaying = false
                    replayActive = true
                }
            },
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
