package com.personalaibot.trading.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.outlined.CandlestickChart
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.rounded.AreaChart
import androidx.compose.material.icons.rounded.AutoGraph
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.indicators.IndicatorPlacement
import com.personalaibot.trading.model.AVAILABLE_TIMEFRAMES
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.chart.*
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.components.ChartAlertOverlayHelper
import com.personalaibot.trading.ui.components.ChartPositionOverlayHelper
import com.personalaibot.trading.ui.components.IndicatorLibraryDialog
import com.personalaibot.trading.ui.components.VelaCandlestickChart
import kotlin.math.abs

enum class MtfTrendDirection {
    BULL,
    BEAR,
    NEUTRAL,
    ;

    companion object {
        fun fromCode(raw: String?): MtfTrendDirection = when (raw?.uppercase()) {
            "BULL" -> BULL
            "BEAR" -> BEAR
            else -> NEUTRAL
        }
    }
}

data class MtfTrendState(
    val timeframe: String,
    val direction: MtfTrendDirection,
    val emaSpreadPct: Double,
)

data class AtrOrderPreview(
    val atr14: Double,
    val atrPct: Double,
    val slPct: Double,
    val tpPct: Double,
    val riskUsd: Double,
    val notionalUsd: Double,
    val riskReward: Double,
)

/**
 * Pure KMP Multi-Timeframe EMA(20/50) trend classifier & Wilder ATR(14) position-sizing preview helper.
 */
object ChartMtfHelper {
    val HTF_TIMEFRAMES: List<String> = listOf("15m", "1h", "4h", "1d")

    fun classifyTrend(timeframe: String, bars: List<MarketBar>): MtfTrendState {
        if (bars.size < 20) return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val closes = bars.map { it.close }
        val lastClose = closes.lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            ?: return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val ema20 = IndicatorMath.ema(closes, 20).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
            ?: return MtfTrendState(timeframe, MtfTrendDirection.NEUTRAL, 0.0)
        val ema50 = if (bars.size >= 50) {
            IndicatorMath.ema(closes, 50).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: ema20
        } else {
            ema20
        }
        val spreadPct = if (ema50 > 0.0) ((ema20 - ema50) / ema50) * 100.0 else 0.0
        val dir = when {
            lastClose > ema20 && ema20 > ema50 -> MtfTrendDirection.BULL
            lastClose < ema20 && ema20 < ema50 -> MtfTrendDirection.BEAR
            bars.size < 50 && lastClose > ema20 * 1.001 -> MtfTrendDirection.BULL
            bars.size < 50 && lastClose < ema20 * 0.999 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }
        return MtfTrendState(timeframe, dir, if (spreadPct.isFinite()) spreadPct else 0.0)
    }

    fun summarizeConfluence(trends: List<MtfTrendState>): MtfTrendDirection {
        val bull = trends.count { it.direction == MtfTrendDirection.BULL }
        val bear = trends.count { it.direction == MtfTrendDirection.BEAR }
        return when {
            bull >= 3 && bear == 0 -> MtfTrendDirection.BULL
            bear >= 3 && bull == 0 -> MtfTrendDirection.BEAR
            else -> MtfTrendDirection.NEUTRAL
        }
    }

    fun computeAtrOrderPreview(
        bars: List<MarketBar>,
        activePrice: Double,
        equity: Double,
        riskPct: Double = 0.75,
    ): AtrOrderPreview {
        val price = activePrice.takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val wilderAtr = IndicatorMath.atr(bars, 14).lastOrNull()?.takeIf { it.isFinite() && it > 0.0 }
        val atr14 = wilderAtr ?: run {
            val trs = mutableListOf<Double>()
            for (i in 1 until bars.size) {
                val h = bars[i].high
                val l = bars[i].low
                val pc = bars[i - 1].close
                if (h.isFinite() && l.isFinite() && pc.isFinite()) {
                    trs += maxOf(h - l, abs(h - pc), abs(l - pc))
                }
            }
            if (trs.isNotEmpty()) trs.takeLast(14).average() else price * 0.01
        }
        val atrPct = ((atr14 / price) * 100.0).coerceIn(0.25, 4.0)
        val slPct = (atrPct * 1.5).coerceIn(0.5, 2.8)
        val tpPct = (slPct * 2.0).coerceIn(1.0, 5.6)

        val safeEquity = equity.takeIf { it.isFinite() && it > 0.0 }?.coerceAtLeast(1_000.0) ?: 100_000.0
        val safeRiskPct = riskPct.coerceIn(0.1, 2.5)
        val riskBudget = safeEquity * (safeRiskPct / 100.0)
        val rawNotional = riskBudget / (slPct / 100.0)
        val maxCap = minOf(safeEquity * 0.25, 20_000.0).coerceAtLeast(500.0)
        val notionalUsd = ((rawNotional.coerceIn(500.0, maxCap) / 50.0).toInt() * 50.0).coerceAtLeast(500.0)
        val actualRiskUsd = notionalUsd * (slPct / 100.0)
        return AtrOrderPreview(
            atr14 = atr14,
            atrPct = atrPct,
            slPct = slPct,
            tpPct = tpPct,
            riskUsd = actualRiskUsd,
            notionalUsd = notionalUsd,
            riskReward = tpPct / slPct,
        )
    }
}

data class ActiveIndicatorChip(
    val id: String,
    val label: String,
    val accentHex: Long,
    val isSubPane: Boolean,
)

/**
 * Pure KMP helper resolving active chart indicator IDs into ordered chip models
 * (overlays first, sub-panes second) while silently dropping stale/deleted IDs.
 */
object ActiveIndicatorChipHelper {
    fun resolveChips(
        activeIds: Set<String>,
        catalog: List<IndicatorDefinition>,
        customScripts: List<CustomPineScript>,
    ): List<ActiveIndicatorChip> {
        if (activeIds.isEmpty()) return emptyList()
        val chips = mutableListOf<ActiveIndicatorChip>()
        for (s in customScripts) {
            if (s.id in activeIds) {
                chips += ActiveIndicatorChip(
                    id = s.id,
                    label = s.name.take(14).trimEnd(),
                    accentHex = 0xFF00E5FF,
                    isSubPane = !s.overlay,
                )
            }
        }
        for (ind in catalog) {
            if (ind.id in activeIds) {
                chips += ActiveIndicatorChip(
                    id = ind.id,
                    label = ind.shortName,
                    accentHex = ind.accentHex,
                    isSubPane = ind.placement == IndicatorPlacement.SUBPANE,
                )
            }
        }
        return chips.sortedBy { if (it.isSubPane) 1 else 0 }
    }
}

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
        val overallCol = when (mtfOverall) {
            MtfTrendDirection.BULL -> VelaColors.BullBright
            MtfTrendDirection.BEAR -> VelaColors.BearBright
            MtfTrendDirection.NEUTRAL -> VelaColors.TextMuted
        }
        val overallText = when (mtfOverall) {
            MtfTrendDirection.BULL -> strings.chartMtfBull
            MtfTrendDirection.BEAR -> strings.chartMtfBear
            MtfTrendDirection.NEUTRAL -> strings.chartMtfMixed
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = strings.chartMtfLabel,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(5.dp))
                        .background(overallCol.copy(alpha = 0.14f))
                        .border(0.7.dp, overallCol.copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                        .padding(horizontal = 6.dp, vertical = 1.5.dp),
                ) {
                    Text(
                        text = overallText,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = overallCol,
                        maxLines = 1,
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                mtfStates.forEach { mtf ->
                    val isCurrent = mtf.timeframe == state.activeTimeframe
                    val loaded = activeMtfMap.containsKey(mtf.timeframe) || (mtf.timeframe == state.activeTimeframe && state.bars.size >= 20)
                    val col = when {
                        !loaded -> VelaColors.TextMuted
                        mtf.direction == MtfTrendDirection.BULL -> VelaColors.BullBright
                        mtf.direction == MtfTrendDirection.BEAR -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    val glyph = when {
                        !loaded -> "·"
                        mtf.direction == MtfTrendDirection.BULL -> "▲"
                        mtf.direction == MtfTrendDirection.BEAR -> "▼"
                        else -> "–"
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (isCurrent) VelaColors.AccentCyan.copy(alpha = 0.16f) else col.copy(alpha = 0.10f))
                            .border(
                                width = if (isCurrent) 1.dp else 0.6.dp,
                                color = if (isCurrent) VelaColors.AccentCyan else col.copy(alpha = 0.35f),
                                shape = RoundedCornerShape(6.dp),
                            )
                            .clickable { onSelectTimeframe(mtf.timeframe) }
                            .padding(horizontal = 7.dp, vertical = 2.5.dp),
                    ) {
                        Text(
                            text = "${mtf.timeframe} $glyph",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = if (isCurrent) VelaColors.AccentCyan else col,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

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
        if (activeChips.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                activeChips.forEach { chip ->
                    val accent = Color(chip.accentHex)
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.SurfaceCard)
                            .border(0.7.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                            .clickable { onToggleIndicator(chip.id) }
                            .padding(horizontal = 6.dp, vertical = 2.5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(5.5.dp)
                                .clip(CircleShape)
                                .background(accent),
                        )
                        Text(
                            text = chip.label,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                        )
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "${strings.chartRemoveIndicatorCd}: ${chip.label}",
                            tint = VelaColors.TextMuted,
                            modifier = Modifier.size(11.dp),
                        )
                    }
                }
                if (activeChips.size >= 2) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.BearBright.copy(alpha = 0.12f))
                            .border(0.7.dp, VelaColors.BearBright.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                            .clickable { onClearIndicators() }
                            .padding(horizontal = 7.dp, vertical = 2.5.dp),
                    ) {
                        Text(
                            text = strings.chartClearIndicators,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.BearBright,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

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

        // Bottom Chart Control Strip (Cleanly above non-overlapping bottom nav!)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(VelaColors.ObsidianBg)
                .padding(top = 4.dp, bottom = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .padding(bottom = 6.dp)
                    .width(34.dp)
                    .height(3.5.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(VelaColors.BorderStrong),
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                // 1. Symbol Picker
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onOpenWatchlist)
                        .padding(horizontal = 4.dp, vertical = 4.dp),
                ) {
                    Text(
                        text = state.activeDisplaySymbol.take(10),
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Icon(Icons.Rounded.UnfoldMore, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(16.dp))
                }

                // 2. Timeframe Picker Button (Opens full 10-timeframe selector dialog!)
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                        .clickable { showTfDialog = true }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = state.activeTimeframe,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                }

                // 3. Candle / Chart Type Picker Button (Candles, Hollow, Heikin Ashi, Bars, Line, Area!)
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(9.dp))
                        .clickable { showStyleDialog = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = styleIcon(state.chartStyle),
                        contentDescription = strings.chartStyleTitle,
                        tint = VelaColors.TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }

                // 4. Full Indicator Library & Custom .pine Importer (with accurate active count badge!)
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (overlaySummary.hasActive) Color(0xFF102430) else Color.Transparent)
                        .border(
                            1.dp,
                            if (overlaySummary.hasActive) VelaColors.AccentCyan.copy(alpha = 0.5f) else Color.Transparent,
                            RoundedCornerShape(9.dp),
                        )
                        .clickable {
                            openLibraryOnChartTab = false
                            showIndicatorLibrary = true
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoGraph,
                        contentDescription = strings.chartIndicators,
                        tint = if (showOverlays) VelaColors.AccentCyan else VelaColors.TextPrimary,
                        modifier = Modifier.size(21.dp),
                    )
                    if (overlaySummary.hasActive) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 2.dp, end = 2.dp)
                                .clip(CircleShape)
                                .background(VelaColors.AccentCyan)
                                .padding(horizontal = 4.dp),
                        ) {
                            Text(
                                text = overlaySummary.totalCount.toString(),
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF061016),
                            )
                        }
                    }
                }

                // 5. Paper Order & OCO Bracket Ticket (⇄) with open-position badge
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (activeSymbolPositions.isNotEmpty()) Color(0xFF0E262E) else Color.Transparent)
                        .border(
                            1.dp,
                            if (activeSymbolPositions.isNotEmpty()) Color(0xFF06B6D4).copy(alpha = 0.5f) else Color.Transparent,
                            RoundedCornerShape(9.dp),
                        )
                        .clickable { showTradeDialog = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.SwapHoriz,
                        contentDescription = strings.chartTrade,
                        tint = if (activeSymbolPositions.isNotEmpty()) Color(0xFF06B6D4) else VelaColors.TextPrimary,
                        modifier = Modifier.size(23.dp),
                    )
                    if (activeSymbolPositions.isNotEmpty()) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 2.dp, end = 2.dp)
                                .clip(CircleShape)
                                .background(Color(0xFF06B6D4))
                                .padding(horizontal = 4.dp),
                        ) {
                            Text(
                                text = activeSymbolPositions.size.toString(),
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF061016),
                            )
                        }
                    }
                }

                // 6. Quick Price Alert from Chart (interactive dialog + active count badge)
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .background(if (activeSymbolAlerts.isNotEmpty()) VelaColors.WarnAmber.copy(alpha = 0.14f) else Color.Transparent)
                        .border(
                            1.dp,
                            if (activeSymbolAlerts.isNotEmpty()) VelaColors.WarnAmber.copy(alpha = 0.45f) else Color.Transparent,
                            RoundedCornerShape(9.dp),
                        )
                        .clickable {
                            alertSeedPrice = null
                            showQuickAlertDialog = true
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Notifications,
                        contentDescription = strings.alertsNewBtn,
                        tint = if (activeSymbolAlerts.isNotEmpty()) VelaColors.WarnAmber else Color(0xFFDCEBFF),
                        modifier = Modifier.size(21.dp),
                    )
                    if (activeSymbolAlerts.isNotEmpty()) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = 2.dp, end = 2.dp)
                                .clip(CircleShape)
                                .background(VelaColors.WarnAmber)
                                .padding(horizontal = 4.dp),
                        ) {
                            Text(
                                text = activeSymbolAlerts.size.toString(),
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF0A0D14),
                            )
                        }
                    }
                }

                // 7. Intel 360° (TradingView TA + Support/Resistance + Toggle EMA)
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(RoundedCornerShape(9.dp))
                        .clickable { showIntelDialog = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.MoreVert,
                        contentDescription = strings.chartIntel,
                        tint = VelaColors.TextPrimary,
                        modifier = Modifier.size(21.dp),
                    )
                }
            }
        }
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
