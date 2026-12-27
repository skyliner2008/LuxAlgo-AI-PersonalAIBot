package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private val PA_PATTERN_LABELS = setOf("SW↑", "SW↓", "EG↑", "EG↓", "PN↑", "PN↓")

private object ChartDrawCache {
    val GRID_COLOR = Color(0xFF151922)
    val VPVR_BULL_COLOR = Color(0x4500D69F)
    val VPVR_BEAR_COLOR = Color(0x45FF5252)
    val VPVR_POC_COLOR = Color(0xCCFBBF24)
    val CROSSHAIR_COLOR = Color.White.copy(alpha = 0.48f)
    val SUBPANE_REF_COLOR = Color(0x55718096)

    val DASH_POC = PathEffect.dashPathEffect(floatArrayOf(5f, 4f))
    val DASH_HLINE = PathEffect.dashPathEffect(floatArrayOf(6f, 5f))
    val DASH_SERIES = PathEffect.dashPathEffect(floatArrayOf(6f, 5f))
    val DASH_LIVE = PathEffect.dashPathEffect(floatArrayOf(6f, 6f))
    val DASH_ALERT = PathEffect.dashPathEffect(floatArrayOf(10f, 6f))
    val DASH_POSITION = PathEffect.dashPathEffect(floatArrayOf(9f, 5f))
    val DASH_CROSSHAIR = PathEffect.dashPathEffect(floatArrayOf(5f, 5f))
    val DASH_SUBPANE_REF = PathEffect.dashPathEffect(floatArrayOf(5f, 5f))

    val STROKE_BOX_BORDER = Stroke(width = 1.2f)
    val STROKE_AREA_LINE = Stroke(width = 3.0f)

    val AREA_FILL_BRUSH = Brush.verticalGradient(
        colors = listOf(VelaColors.AccentCyan.copy(alpha = 0.32f), Color.Transparent),
    )
}

private class BandScratchBuffer(initialCapacity: Int = 256) {
    var xs = FloatArray(initialCapacity)
    var ys = FloatArray(initialCapacity)

    fun ensure(size: Int) {
        if (xs.size < size) {
            xs = FloatArray(size)
            ys = FloatArray(size)
        }
    }
}

/**
 * Pure horizontal span projection & viewport culling for indicator boxes and lines.
 * Prevents `IllegalArgumentException: Cannot coerce value to an empty range` when panning/zooming
 * pushes `startIndex` near or past the right edge of the canvas (e.g. SMC V15.6 BOS/CHoCH & OB walls),
 * and culls completely off-screen shapes instead of pinning slivers to canvas edges.
 */
object ChartViewportSpanHelper {
    data class HorizontalSpan(val left: Float, val right: Float)

    fun clipHorizontalSpan(
        rawStartX: Float,
        rawEndX: Float?,
        canvasWidth: Float,
        minWidth: Float = 4f,
    ): HorizontalSpan? {
        if (!canvasWidth.isFinite() || canvasWidth <= 0f) return null
        if (!rawStartX.isFinite()) return null
        if (rawEndX == null) {
            if (rawStartX >= canvasWidth) return null
            val clampedLeft = rawStartX.coerceIn(0f, canvasWidth)
            val clampedRight = canvasWidth
            if (clampedRight <= clampedLeft) return null
            return HorizontalSpan(left = clampedLeft, right = clampedRight)
        }
        if (!rawEndX.isFinite()) return null
        val lo = min(rawStartX, rawEndX)
        val hi = max(rawStartX, rawEndX)
        if (hi <= 0f || lo >= canvasWidth) return null
        val clampedLeft = lo.coerceIn(0f, canvasWidth)
        var clampedRight = hi.coerceIn(clampedLeft, canvasWidth)
        val safeMinW = minWidth.coerceAtLeast(0f)
        if (clampedRight - clampedLeft < safeMinW) {
            clampedRight = (clampedLeft + safeMinW).coerceAtMost(canvasWidth)
        }
        if (clampedRight <= clampedLeft) return null
        return HorizontalSpan(left = clampedLeft, right = clampedRight)
    }
}

/**
 * Pure KMP touch-to-crosshair projection & full date-time axis badge formatting
 * for Vela/TradingView-style long-press X/Y crosshair scrub mode.
 */
object ChartCrosshairHelper {
    const val LONG_PRESS_ACTIVATE_MS = 260L

    data class CrosshairProjection(
        val barIndex: Int,
        val price: Double,
        val xFraction: Float,
        val yFraction: Float,
    )

    fun projectTouch(
        touchX: Float,
        touchY: Float,
        canvasWidth: Float,
        canvasHeight: Float,
        startIdx: Int,
        visibleBarCount: Int,
        priceHigh: Double,
        priceRange: Double,
    ): CrosshairProjection? {
        if (visibleBarCount <= 0) return null
        if (!touchX.isFinite() || !touchY.isFinite()) return null
        if (!canvasWidth.isFinite() || canvasWidth <= 0f) return null
        if (!canvasHeight.isFinite() || canvasHeight <= 0f) return null
        if (!priceHigh.isFinite() || !priceRange.isFinite() || priceRange <= 0.0) return null

        val plotW = canvasWidth * 0.92f
        val stepX = plotW / visibleBarCount.toFloat()
        if (stepX <= 0f) return null

        val slot = (touchX / stepX).toInt().coerceIn(0, visibleBarCount - 1)
        val barIndex = (startIdx + slot).coerceAtLeast(0)
        val barCenterX = slot * stepX + stepX * 0.5f
        val xFrac = (barCenterX / canvasWidth).coerceIn(0.02f, 0.98f)
        val yFrac = (touchY / canvasHeight).coerceIn(0f, 1f)
        val price = priceHigh - (yFrac.toDouble() * priceRange)
        if (!price.isFinite()) return null

        return CrosshairProjection(
            barIndex = barIndex,
            price = price,
            xFraction = xFrac,
            yFraction = yFrac,
        )
    }

    /** Formats epoch ms into Bangkok (UTC+7) full crosshair date-time tag (e.g. "พฤหัส 24 ธ.ค. 26 09:00"). */
    fun formatCrosshairDateTime(epochMs: Long, dateOnly: Boolean = false): String {
        if (epochMs <= 0L) return "--:--"
        val localSec = (epochMs / 1000L) + (7L * 3600L)
        val daySec = ((localSec % 86400L) + 86400L) % 86400L
        val hh = (daySec / 3600L).toString().padStart(2, '0')
        val mm = ((daySec % 3600L) / 60L).toString().padStart(2, '0')

        val daysSinceEpoch = if (localSec >= 0L) localSec / 86400L else (localSec - 86399L) / 86400L
        // 1970-01-01 was Thursday (index 4 where 0=Sun..6=Sat)
        val dow = (((daysSinceEpoch + 4L) % 7L) + 7L) % 7L
        val dowTh = listOf("อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.")
        val dStr = dowTh.getOrNull(dow.toInt()) ?: ""

        val z = daysSinceEpoch + 719468L
        val era = (if (z >= 0L) z else z - 146096L) / 146097L
        val doe = z - era * 146097L
        val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
        val year = yoe + era * 400L
        val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
        val mp = (5L * doy + 2L) / 153L
        val day = doy - (153L * mp + 2L) / 5L + 1L
        val month = mp + (if (mp < 10L) 3L else -9L)
        val adjYear = if (month <= 2L) year + 1L else year
        val yy = ((adjYear % 100L) + 100L) % 100L
        val monthsTh = listOf("ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.")
        val mStr = monthsTh.getOrNull((month - 1L).toInt()) ?: "$month"
        return if (dateOnly) {
            "$dStr $day $mStr ${yy.toString().padStart(2, '0')}"
        } else {
            "$dStr $day $mStr ${yy.toString().padStart(2, '0')} $hh:$mm"
        }
    }
}

private enum class ChartGestureMode {
    PENDING,
    PAN_ZOOM,
    CROSSHAIR_SCRUB,
}

/**
 * Pure matching & condition-suggestion logic for price-alert lines overlaid on the chart.
 */
object ChartAlertOverlayHelper {
    fun filterActiveForSymbol(alerts: List<PriceAlertItem>, activeSymbol: String): List<PriceAlertItem> {
        val normActive = activeSymbol.trim().uppercase()
        val bareActive = normActive.substringAfter(":")
        return alerts.filter { al ->
            if (!al.active || al.triggered) return@filter false
            if (!al.targetPrice.isFinite() || al.targetPrice <= 0.0) return@filter false
            val normAlert = al.symbol.trim().uppercase()
            val bareAlert = normAlert.substringAfter(":")
            normAlert == normActive || (bareActive.isNotEmpty() && bareAlert == bareActive)
        }
    }

    fun suggestedCondition(targetPrice: Double, currentPrice: Double): String =
        if (targetPrice >= currentPrice) "ABOVE" else "BELOW"
}

/**
 * Pure descriptor for an open paper position's Entry / Take-Profit / Stop-Loss price line.
 */
data class PositionChartLine(
    val id: String,
    val kind: String, // "ENTRY", "TP", "SL"
    val price: Double,
    val colorHex: Long,
    val dashed: Boolean,
    val label: String,
    val shortTag: String,
)

/**
 * Pure matching & line-builder helpers for live paper position overlays on the chart.
 */
object ChartPositionOverlayHelper {
    private const val DUST_QTY = 1e-6
    const val COLOR_LONG_ENTRY = 0xFF06B6D4L
    const val COLOR_SHORT_ENTRY = 0xFFF97316L
    const val COLOR_TP = 0xFF10B981L
    const val COLOR_SL = 0xFFF43F5EL

    fun filterActiveForSymbol(
        positions: List<PositionItem>,
        activeSymbol: String,
        displaySymbol: String = activeSymbol,
    ): List<PositionItem> {
        val normActive = activeSymbol.trim().uppercase()
        val bareActive = normActive.substringAfter(":")
        val normDisplay = displaySymbol.trim().uppercase()
        return positions.filter { pos ->
            if (!pos.quantity.isFinite() || abs(pos.quantity) <= DUST_QTY) return@filter false
            if (!pos.averageEntryPrice.isFinite() || pos.averageEntryPrice <= 0.0) return@filter false
            val normPos = pos.symbol.trim().uppercase()
            val barePos = normPos.substringAfter(":")
            normPos == normActive ||
                normPos == normDisplay ||
                (bareActive.isNotEmpty() && barePos == bareActive)
        }
    }

    fun formatPnlSummary(pos: PositionItem): String {
        val isLong = !pos.side.equals("short", ignoreCase = true)
        val sideLabel = if (isLong) "LONG" else "SHORT"
        return "$sideLabel ${formatSignedMoney(pos.unrealizedPnl)}"
    }

    fun buildLines(positions: List<PositionItem>, decimals: Int = 2): List<PositionChartLine> {
        val out = mutableListOf<PositionChartLine>()
        for (pos in positions) {
            if (!pos.quantity.isFinite() || abs(pos.quantity) <= DUST_QTY) continue
            if (!pos.averageEntryPrice.isFinite() || pos.averageEntryPrice <= 0.0) continue
            val isLong = !pos.side.equals("short", ignoreCase = true)
            val entryCol = if (isLong) COLOR_LONG_ENTRY else COLOR_SHORT_ENTRY
            val keyPrefix = pos.id.ifBlank { "${pos.symbol}-${pos.side}" }
            val sideLabel = if (isLong) "LONG" else "SHORT"
            val entryPx = formatPrice(pos.averageEntryPrice, decimals)
            out += PositionChartLine(
                id = "$keyPrefix:entry",
                kind = "ENTRY",
                price = pos.averageEntryPrice,
                colorHex = entryCol,
                dashed = false,
                label = "$sideLabel @ $entryPx (${formatSignedMoney(pos.unrealizedPnl)})",
                shortTag = entryPx,
            )
            pos.takeProfit?.takeIf { it.isFinite() && it > 0.0 }?.let { tp ->
                val tpPx = formatPrice(tp, decimals)
                out += PositionChartLine(
                    id = "$keyPrefix:tp",
                    kind = "TP",
                    price = tp,
                    colorHex = COLOR_TP,
                    dashed = true,
                    label = "TP @ $tpPx",
                    shortTag = tpPx,
                )
            }
            pos.stopLoss?.takeIf { it.isFinite() && it > 0.0 }?.let { sl ->
                val slPx = formatPrice(sl, decimals)
                out += PositionChartLine(
                    id = "$keyPrefix:sl",
                    kind = "SL",
                    price = sl,
                    colorHex = COLOR_SL,
                    dashed = true,
                    label = "SL @ $slPx",
                    shortTag = slPx,
                )
            }
        }
        return out
    }
}

/**
 * Native Compose Multiplatform Vela-style Interactive Financial Chart:
 *  - 2-Finger Pinch-to-Zoom & 1-Finger Pan on main plot
 *  - Vertical Drag on Right Price Axis -> stretches/compresses candle height (Y-axis scale)
 *  - Horizontal Drag on Bottom Time Axis -> zooms candle width/spacing (X-axis scale)
 *  - 6 Chart Types: Candles, Hollow Candles, Heikin Ashi, OHLC Bars, Line, Area
 *  - Full Indicator Rendering: Polylines, Parabolic SAR dots, Shaded Bands & Ichimoku Kumo,
 *    OB / FVG / P&D / SMC V15.6 Wall Boxes, BOS/CHoCH & Liquidity Dashed Lines, VPVR Profile,
 *    and Synchronized Lower Sub-Panes (Volume, RSI, MACD, Stochastic, ATR, ADX, MFI, OBV, Custom Pine)
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VelaCandlestickChart(
    displaySymbol: String,
    timeframe: String,
    chartStyle: ChartStyle,
    bars: List<MarketBar>,
    indicatorBundle: ChartIndicatorBundle,
    decisionMarks: List<DecisionMark>,
    showOverlays: Boolean,
    autoLabel: String,
    activeAlerts: List<PriceAlertItem> = emptyList(),
    activePositions: List<PositionItem> = emptyList(),
    onQuickAlertAtPrice: ((Double) -> Unit)? = null,
    onOpenIndicators: () -> Unit = {},
    onRequestMoreHistory: (() -> Unit)? = null,
    showInlineLegendChips: Boolean = false,
    modifier: Modifier = Modifier,
) {
    // Single stable State instances (NEVER recreated on timeframe switch so pointerInput never captures stale state!)
    var visibleCount by remember { mutableFloatStateOf(52f) }
    var rightOffsetBars by remember { mutableFloatStateOf(0f) }
    var priceZoomScale by remember { mutableFloatStateOf(1f) }
    var pricePanRatio by remember { mutableFloatStateOf(0f) }
    var crosshairIndex by remember { mutableStateOf<Int?>(null) }
    var crosshairPrice by remember { mutableStateOf<Double?>(null) }
    var crosshairActive by remember { mutableStateOf(false) }
    var countdownSec by remember { mutableIntStateOf(computeRealBarCountdownSec(timeframe)) }
    val haptic = LocalHapticFeedback.current

    LaunchedEffect(displaySymbol, timeframe) {
        visibleCount = 52f
        rightOffsetBars = 0f
        priceZoomScale = 1f
        pricePanRatio = 0f
        crosshairIndex = null
        crosshairPrice = null
        crosshairActive = false
        countdownSec = computeRealBarCountdownSec(timeframe)
    }

    LaunchedEffect(timeframe) {
        while (true) {
            countdownSec = computeRealBarCountdownSec(timeframe)
            delay(1000)
        }
    }

    val firstBarTime = bars.firstOrNull()?.time ?: 0L
    val lastBar = bars.lastOrNull()
    val renderBars = remember(
        chartStyle,
        bars.size,
        firstBarTime,
        lastBar?.time,
        lastBar?.open,
        lastBar?.high,
        lastBar?.low,
        lastBar?.close,
    ) {
        if (chartStyle == ChartStyle.HEIKIN_ASHI) SeedMarketData.computeHeikinAshi(bars) else bars
    }

    val total = renderBars.size
    val latestTotal by rememberUpdatedState(total)
    val safeVisible = visibleCount.roundToInt().coerceIn(12, max(12, min(240, total)))
    val maxRightOffset = max(0, total - safeVisible)
    val clampedRightOffset = rightOffsetBars.roundToInt().coerceIn(0, maxRightOffset)
    val endIdx = (total - clampedRightOffset).coerceIn(0, total)
    val startIdx = (endIdx - safeVisible).coerceAtLeast(0)
    val visibleBars = if (startIdx < endIdx) renderBars.subList(startIdx, endIdx) else renderBars

    val nearLeftEdge = ChartHistoryPaginationHelper.shouldPrefetchOlder(total, clampedRightOffset, maxRightOffset)
    LaunchedEffect(displaySymbol, timeframe, total, nearLeftEdge) {
        if (nearLeftEdge) {
            onRequestMoreHistory?.invoke()
        }
    }

    val rawMax = visibleBars.maxOfOrNull { it.high } ?: 100.0
    val rawMin = visibleBars.minOfOrNull { it.low } ?: 90.0
    val baseSpan = max((rawMax - rawMin) * 1.28, rawMax * 0.004)
    val midPrice = (rawMax + rawMin) / 2.0 + (baseSpan * pricePanRatio.toDouble())
    val scaledSpan = max(1e-6, baseSpan * priceZoomScale.toDouble())
    val priceHigh = midPrice + scaledSpan / 2.0
    val priceLow = midPrice - scaledSpan / 2.0
    val priceRange = max(1e-6, priceHigh - priceLow)

    // Latest viewport metrics for unified gesture state machine (never stale across recompositions)
    val latestStartIdx by rememberUpdatedState(startIdx)
    val latestVisibleCountInt by rememberUpdatedState(visibleBars.size)
    val latestPriceHigh by rememberUpdatedState(priceHigh)
    val latestPriceRange by rememberUpdatedState(priceRange)

    val liveBar = bars.lastOrNull()
    val livePrice = liveBar?.close ?: 0.0
    val isLiveBull = liveBar == null || liveBar.close >= liveBar.open
    val decimals = when {
        livePrice >= 1000.0 -> 2
        livePrice >= 50.0 -> 2
        livePrice >= 5.0 -> 3
        else -> 5
    }

    val priceAxisWidth = 84.dp
    val timeAxisHeight = 30.dp
    val isManualY = abs(priceZoomScale - 1f) > 0.03f || abs(pricePanRatio) > 0.02f
    val visibleSubPanes = if (showOverlays) indicatorBundle.subPanes.take(3) else emptyList()
    val positionLines = remember(activePositions, decimals) {
        ChartPositionOverlayHelper.buildLines(activePositions, decimals)
    }
    val drawableAlerts = remember(activeAlerts) {
        activeAlerts.filter {
            it.active && !it.triggered && it.targetPrice.isFinite() && it.targetPrice > 0.0
        }
    }
    val vpvrMaxVol = remember(indicatorBundle.vpvrBuckets) {
        indicatorBundle.vpvrBuckets.maxOfOrNull { it.bullVolume + it.bearVolume } ?: 1.0
    }
    // Reusable scratch buffers to keep 120Hz Canvas draw pass free of per-frame Path/List GC churn
    val scratchPath = remember { Path() }
    val scratchFillPath = remember { Path() }
    val bandScratch = remember { BandScratchBuffer(256) }

    Column(
        modifier = modifier.background(VelaColors.ChartBg),
    ) {
        // Upper Row: [Main Plot Canvas (weight 1f)] + [Interactive Draggable Right Price Axis (76.dp)]
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            // Main Plot Area
            BoxWithConstraints(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clipToBounds()
                    .pointerInput(displaySymbol, timeframe) {
                        var lastTapTimeMs = 0L

                        fun applyPanZoom(pan: Offset, zoom: Float) {
                            val curTotal = latestTotal
                            if (zoom.isFinite() && zoom > 0.05f && zoom != 1f) {
                                val maxVis = min(240f, max(20f, curTotal.toFloat()))
                                visibleCount = (visibleCount / zoom).coerceIn(12f, maxVis)
                                rightOffsetBars = rightOffsetBars.coerceIn(0f, max(0f, curTotal - visibleCount))
                            }
                            if (pan.x.isFinite() && pan.x != 0f) {
                                val candleW = max(3f, size.width / visibleCount)
                                val deltaBars = pan.x / candleW
                                rightOffsetBars = (rightOffsetBars + deltaBars).coerceIn(0f, max(0f, curTotal - visibleCount))
                            }
                            if (pan.y.isFinite() && pan.y != 0f && abs(priceZoomScale - 1f) > 0.03f) {
                                val deltaRatio = (pan.y / max(100f, size.height.toFloat())) * priceZoomScale
                                pricePanRatio = (pricePanRatio + deltaRatio).coerceIn(-2.0f, 2.0f)
                            }
                        }

                        fun scrubCrosshairAt(pos: Offset) {
                            val hit = ChartCrosshairHelper.projectTouch(
                                touchX = pos.x,
                                touchY = pos.y,
                                canvasWidth = size.width.toFloat(),
                                canvasHeight = size.height.toFloat(),
                                startIdx = latestStartIdx,
                                visibleBarCount = latestVisibleCountInt,
                                priceHigh = latestPriceHigh,
                                priceRange = latestPriceRange,
                            ) ?: return
                            crosshairIndex = hit.barIndex
                            crosshairPrice = hit.price
                        }

                        awaitEachGesture {
                            val firstDown = awaitFirstDown(requireUnconsumed = false)
                            val downPos = firstDown.position
                            val downTime = currentTimeMillis()
                            val touchSlop = viewConfiguration.touchSlop
                            val wasCrosshairActive = crosshairActive

                            var mode = if (wasCrosshairActive) ChartGestureMode.CROSSHAIR_SCRUB else ChartGestureMode.PENDING
                            var moved = false
                            var multiTouchSeen = false
                            var prevCentroid = downPos
                            var prevSpan = 0f

                            if (mode == ChartGestureMode.CROSSHAIR_SCRUB) {
                                scrubCrosshairAt(downPos)
                            }

                            while (true) {
                                val event = if (mode == ChartGestureMode.PENDING) {
                                    val remaining = (ChartCrosshairHelper.LONG_PRESS_ACTIVATE_MS - (currentTimeMillis() - downTime))
                                        .coerceAtLeast(1L)
                                    withTimeoutOrNull(remaining) { awaitPointerEvent() }
                                } else {
                                    awaitPointerEvent()
                                }

                                if (event == null) {
                                    // Long-press fired while finger held still -> switch to X/Y Crosshair Scrub Mode!
                                    mode = ChartGestureMode.CROSSHAIR_SCRUB
                                    crosshairActive = true
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    scrubCrosshairAt(downPos)
                                    continue
                                }

                                val pressed = event.changes.filter { it.pressed }
                                if (pressed.isEmpty()) {
                                    if (!moved && !multiTouchSeen) {
                                        val now = currentTimeMillis()
                                        if (wasCrosshairActive) {
                                            // Quick tap while Crosshair Mode was already active -> exit Crosshair Mode
                                            crosshairActive = false
                                            crosshairIndex = null
                                            crosshairPrice = null
                                        } else if (mode == ChartGestureMode.PENDING) {
                                            if (now - lastTapTimeMs <= 300L) {
                                                // Double-tap -> Auto-reset chart scale & offset
                                                priceZoomScale = 1f
                                                pricePanRatio = 0f
                                                visibleCount = 52f
                                                rightOffsetBars = 0f
                                                crosshairActive = false
                                                crosshairIndex = null
                                                crosshairPrice = null
                                                lastTapTimeMs = 0L
                                            } else {
                                                lastTapTimeMs = now
                                                scrubCrosshairAt(downPos)
                                                crosshairActive = crosshairIndex != null
                                            }
                                        }
                                    }
                                    break
                                }

                                if (pressed.size >= 2) {
                                    val p0 = pressed[0].position
                                    val p1 = pressed[1].position
                                    val centroid = Offset((p0.x + p1.x) * 0.5f, (p0.y + p1.y) * 0.5f)
                                    val span = hypot(p1.x - p0.x, p1.y - p0.y)
                                    if (!multiTouchSeen) {
                                        multiTouchSeen = true
                                        mode = ChartGestureMode.PAN_ZOOM
                                        prevCentroid = centroid
                                        prevSpan = span
                                    } else {
                                        val zoom = if (prevSpan > 10f && span > 10f) span / prevSpan else 1f
                                        applyPanZoom(centroid - prevCentroid, zoom)
                                        prevCentroid = centroid
                                        prevSpan = span
                                    }
                                    event.changes.forEach { it.consume() }
                                    continue
                                }

                                val cur = pressed[0]
                                val pos = cur.position
                                if (!moved && hypot(pos.x - downPos.x, pos.y - downPos.y) > touchSlop) {
                                    moved = true
                                    if (mode == ChartGestureMode.PENDING) {
                                        mode = ChartGestureMode.PAN_ZOOM
                                        prevCentroid = pos
                                    }
                                }

                                when (mode) {
                                    ChartGestureMode.CROSSHAIR_SCRUB -> {
                                        scrubCrosshairAt(pos)
                                        cur.consume()
                                    }
                                    ChartGestureMode.PAN_ZOOM -> {
                                        if (!multiTouchSeen) {
                                            applyPanZoom(pos - prevCentroid, 1f)
                                            prevCentroid = pos
                                        }
                                        cur.consume()
                                    }
                                    ChartGestureMode.PENDING -> Unit
                                }
                            }
                        }
                    },
            ) {
                val plotPxHeight = constraints.maxHeight.toFloat().coerceAtLeast(1f)
                val plotPxWidth = constraints.maxWidth.toFloat().coerceAtLeast(1f)

                // Centered Vela Watermark
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "$displaySymbol  ·  $timeframe",
                        fontSize = 26.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White.copy(alpha = 0.042f),
                        letterSpacing = 1.sp,
                    )
                }

                // Financial Chart Canvas (Grid + Bands + Boxes + VPVR + HLines + Overlay Lines + 6 Chart Styles + Crosshair)
                Canvas(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(top = 6.dp, bottom = 4.dp),
                ) {
                    val w = size.width
                    val h = size.height
                    if (visibleBars.isEmpty() || w <= 0f || h <= 0f) return@Canvas

                    fun priceToY(p: Double): Float {
                        if (!p.isFinite()) return h * 0.5f
                        val frac = ((priceHigh - p) / priceRange).toFloat().coerceIn(-0.4f, 1.4f)
                        return frac * h
                    }

                    // Subtle dark gridlines
                    val hGrid = 8
                    for (i in 0..hGrid) {
                        val y = h * (i.toFloat() / hGrid)
                        drawLine(color = ChartDrawCache.GRID_COLOR, start = Offset(0f, y), end = Offset(w, y), strokeWidth = 1f)
                    }
                    val vGrid = 4
                    for (i in 1 until vGrid) {
                        val x = w * (i.toFloat() / vGrid)
                        drawLine(color = ChartDrawCache.GRID_COLOR, start = Offset(x, 0f), end = Offset(x, h), strokeWidth = 1f)
                    }

                    val plotW = w * 0.92f
                    val stepX = plotW / max(1, visibleBars.size)
                    val bodyW = max(2.2f, stepX * 0.64f)

                    fun barIdxToX(globalIdx: Int): Float {
                        val local = globalIdx - startIdx
                        return local * stepX + stepX * 0.5f
                    }

                    // 1. VPVR (Right-Edge Horizontal Volume Profile)
                    if (showOverlays && indicatorBundle.vpvrBuckets.isNotEmpty()) {
                        val maxBarW = w * 0.24f
                        for (bucket in indicatorBundle.vpvrBuckets) {
                            val yTop = priceToY(bucket.priceHigh)
                            val yBot = priceToY(bucket.priceLow)
                            if (yBot < 0f || yTop > h) continue
                            val rowH = max(2f, abs(yBot - yTop) - 1f)
                            val totalW = (((bucket.bullVolume + bucket.bearVolume) / max(1e-6, vpvrMaxVol)) * maxBarW).toFloat()
                            val bullFrac = (bucket.bullVolume / max(1e-6, bucket.bullVolume + bucket.bearVolume)).toFloat()
                            val bullW = totalW * bullFrac
                            val bearW = totalW - bullW
                            if (bullW > 0.5f) {
                                drawRect(
                                    color = ChartDrawCache.VPVR_BULL_COLOR,
                                    topLeft = Offset(w - totalW, min(yTop, yBot)),
                                    size = Size(bullW, rowH),
                                )
                            }
                            if (bearW > 0.5f) {
                                drawRect(
                                    color = ChartDrawCache.VPVR_BEAR_COLOR,
                                    topLeft = Offset(w - bearW, min(yTop, yBot)),
                                    size = Size(bearW, rowH),
                                )
                            }
                            if (bucket.isPoc) {
                                val pocY = (yTop + yBot) / 2f
                                drawLine(
                                    color = ChartDrawCache.VPVR_POC_COLOR,
                                    start = Offset(w * 0.35f, pocY),
                                    end = Offset(w, pocY),
                                    strokeWidth = 1.5f,
                                    pathEffect = ChartDrawCache.DASH_POC,
                                )
                            }
                        }
                    }

                    // 2. Shaded Bands & Clouds (Bollinger, Keltner, Donchian, VWAP, Ichimoku Kumo)
                    if (showOverlays) {
                        for (band in indicatorBundle.bands) {
                            if (band.bearFillHex == null) {
                                bandScratch.ensure(visibleBars.size)
                                scratchFillPath.reset()
                                var lowerCount = 0
                                var started = false
                                for (i in visibleBars.indices) {
                                    val g = startIdx + i
                                    val u = band.upper.getOrNull(g)
                                    val l = band.lower.getOrNull(g)
                                    if (u == null || l == null) continue
                                    val x = i * stepX + stepX * 0.5f
                                    if (!started) {
                                        scratchFillPath.moveTo(x, priceToY(u))
                                        started = true
                                    } else {
                                        scratchFillPath.lineTo(x, priceToY(u))
                                    }
                                    bandScratch.xs[lowerCount] = x
                                    bandScratch.ys[lowerCount] = priceToY(l)
                                    lowerCount++
                                }
                                if (started && lowerCount >= 2) {
                                    for (k in lowerCount - 1 downTo 0) {
                                        scratchFillPath.lineTo(bandScratch.xs[k], bandScratch.ys[k])
                                    }
                                    scratchFillPath.close()
                                    drawPath(scratchFillPath, color = Color(band.fillHex))
                                }
                            } else {
                                // Segment-by-segment bull/bear cloud fill (Ichimoku Kumo)
                                val bullColor = Color(band.fillHex)
                                val bearColor = Color(band.bearFillHex)
                                for (i in 0 until visibleBars.lastIndex) {
                                    val g0 = startIdx + i
                                    val g1 = g0 + 1
                                    val u0 = band.upper.getOrNull(g0) ?: continue
                                    val l0 = band.lower.getOrNull(g0) ?: continue
                                    val u1 = band.upper.getOrNull(g1) ?: continue
                                    val l1 = band.lower.getOrNull(g1) ?: continue
                                    val x0 = i * stepX + stepX * 0.5f
                                    val x1 = (i + 1) * stepX + stepX * 0.5f
                                    scratchPath.reset()
                                    scratchPath.moveTo(x0, priceToY(u0))
                                    scratchPath.lineTo(x1, priceToY(u1))
                                    scratchPath.lineTo(x1, priceToY(l1))
                                    scratchPath.lineTo(x0, priceToY(l0))
                                    scratchPath.close()
                                    drawPath(scratchPath, color = if ((u0 + u1) >= (l0 + l1)) bullColor else bearColor)
                                }
                            }
                        }

                        // 3. Zone Boxes (Order Blocks, FVG, Premium/Discount, SMC MTF OB Walls V15.6)
                        for (box in indicatorBundle.boxes) {
                            if (!box.topPrice.isFinite() || !box.bottomPrice.isFinite()) continue
                            val span = ChartViewportSpanHelper.clipHorizontalSpan(
                                rawStartX = barIdxToX(box.startIndex),
                                rawEndX = if (box.endIndex < 0) null else barIdxToX(box.endIndex),
                                canvasWidth = w,
                                minWidth = 6f,
                            ) ?: continue
                            val topY = priceToY(box.topPrice)
                            val botY = priceToY(box.bottomPrice)
                            val minY = min(topY, botY)
                            val maxY = max(topY, botY)
                            if (maxY < -10f || minY > h + 10f) continue
                            val yStart = minY.coerceIn(0f, h)
                            val yEnd = maxY.coerceIn(0f, h)
                            val boxH = max(3f, yEnd - yStart)
                            val boxW = max(1f, span.right - span.left)
                            drawRect(
                                color = Color(box.fillHex),
                                topLeft = Offset(span.left, yStart),
                                size = Size(boxW, boxH),
                            )
                            drawRect(
                                color = Color(box.borderHex),
                                topLeft = Offset(span.left, yStart),
                                size = Size(boxW, boxH),
                                style = ChartDrawCache.STROKE_BOX_BORDER,
                            )
                        }

                        // 4. Horizontal Lines (BOS, CHoCH, Liquidity Walls, Pivots, Equilibrium)
                        for (hl in indicatorBundle.hLines) {
                            if (!hl.price.isFinite()) continue
                            val y = priceToY(hl.price)
                            if (y < 0f || y > h) continue
                            val span = ChartViewportSpanHelper.clipHorizontalSpan(
                                rawStartX = barIdxToX(hl.startIndex),
                                rawEndX = if (hl.endIndex < 0) null else barIdxToX(hl.endIndex),
                                canvasWidth = w,
                                minWidth = 4f,
                            ) ?: continue
                            drawLine(
                                color = Color(hl.colorHex),
                                start = Offset(span.left, y),
                                end = Offset(span.right, y),
                                strokeWidth = hl.strokeWidthDp * 1.2f,
                                pathEffect = if (hl.dashed) ChartDrawCache.DASH_HLINE else null,
                            )
                        }

                        // 5. Overlay Lines & Parabolic SAR Dots
                        for (series in indicatorBundle.lines) {
                            if (series.isDots) {
                                for (i in visibleBars.indices) {
                                    val g = startIdx + i
                                    val v = series.values.getOrNull(g) ?: continue
                                    val x = i * stepX + stepX * 0.5f
                                    val y = priceToY(v)
                                    val col = Color(series.perBarColors?.getOrNull(g) ?: series.colorHex)
                                    drawCircle(color = col, radius = max(2.2f, min(4.2f, stepX * 0.22f)), center = Offset(x, y))
                                }
                            } else {
                                scratchPath.reset()
                                var started = false
                                for (i in visibleBars.indices) {
                                    val v = series.values.getOrNull(startIdx + i)
                                    if (v == null) {
                                        started = false
                                        continue
                                    }
                                    val x = i * stepX + stepX * 0.5f
                                    val y = priceToY(v)
                                    if (!started) {
                                        scratchPath.moveTo(x, y)
                                        started = true
                                    } else {
                                        scratchPath.lineTo(x, y)
                                    }
                                }
                                drawPath(
                                    path = scratchPath,
                                    color = Color(series.colorHex),
                                    style = Stroke(
                                        width = series.strokeWidthDp * 1.35f,
                                        pathEffect = if (series.dashed) ChartDrawCache.DASH_SERIES else null,
                                    ),
                                )
                            }
                        }
                    }

                    // 6. Render Selected Chart Style (All 6 Types!)
                    when (chartStyle) {
                        ChartStyle.LINE, ChartStyle.AREA -> {
                            scratchPath.reset()
                            var firstX = 0f
                            var lastX = 0f
                            for (i in visibleBars.indices) {
                                val x = i * stepX + stepX * 0.5f
                                val y = priceToY(visibleBars[i].close)
                                if (i == 0) {
                                    firstX = x
                                    scratchPath.moveTo(x, y)
                                } else {
                                    scratchPath.lineTo(x, y)
                                }
                                lastX = x
                            }
                            if (chartStyle == ChartStyle.AREA && visibleBars.size >= 2) {
                                scratchFillPath.reset()
                                scratchFillPath.addPath(scratchPath)
                                scratchFillPath.lineTo(lastX, h)
                                scratchFillPath.lineTo(firstX, h)
                                scratchFillPath.close()
                                drawPath(
                                    path = scratchFillPath,
                                    brush = ChartDrawCache.AREA_FILL_BRUSH,
                                )
                            }
                            drawPath(scratchPath, color = VelaColors.AccentCyan, style = ChartDrawCache.STROKE_AREA_LINE)
                        }

                        ChartStyle.BARS -> {
                            val tickW = max(3f, bodyW * 0.55f)
                            val strokeW = max(1.6f, bodyW * 0.22f)
                            for (i in visibleBars.indices) {
                                val bar = visibleBars[i]
                                val cx = i * stepX + stepX * 0.5f
                                val cColor = if (bar.close >= bar.open) VelaColors.BullGreen else VelaColors.BearRed
                                val highY = priceToY(bar.high)
                                val lowY = priceToY(bar.low)
                                val openY = priceToY(bar.open)
                                val closeY = priceToY(bar.close)
                                drawLine(cColor, Offset(cx, highY), Offset(cx, lowY), strokeWidth = strokeW)
                                drawLine(cColor, Offset(cx - tickW, openY), Offset(cx, openY), strokeWidth = strokeW)
                                drawLine(cColor, Offset(cx, closeY), Offset(cx + tickW, closeY), strokeWidth = strokeW)
                            }
                        }

                        ChartStyle.CANDLES, ChartStyle.HOLLOW_CANDLES, ChartStyle.HEIKIN_ASHI -> {
                            for (i in visibleBars.indices) {
                                val bar = visibleBars[i]
                                val cx = i * stepX + stepX * 0.5f
                                val bull = bar.close >= bar.open
                                val cColor = if (bull) VelaColors.BullGreen else VelaColors.BearRed
                                val highY = priceToY(bar.high)
                                val lowY = priceToY(bar.low)
                                val openY = priceToY(bar.open)
                                val closeY = priceToY(bar.close)
                                val topY = min(openY, closeY)
                                val bodyH = max(1.8f, abs(closeY - openY))

                                if (chartStyle == ChartStyle.HOLLOW_CANDLES && bull) {
                                    drawLine(cColor, Offset(cx, highY), Offset(cx, topY), strokeWidth = max(1.2f, bodyW * 0.20f))
                                    drawLine(cColor, Offset(cx, topY + bodyH), Offset(cx, lowY), strokeWidth = max(1.2f, bodyW * 0.20f))
                                    drawRect(
                                        color = cColor,
                                        topLeft = Offset(cx - bodyW * 0.5f, topY),
                                        size = Size(bodyW, bodyH),
                                        style = Stroke(width = max(1.5f, bodyW * 0.16f)),
                                    )
                                } else {
                                    drawLine(cColor, Offset(cx, highY), Offset(cx, lowY), strokeWidth = max(1.2f, bodyW * 0.20f))
                                    drawRect(
                                        color = cColor,
                                        topLeft = Offset(cx - bodyW * 0.5f, topY),
                                        size = Size(bodyW, bodyH),
                                    )
                                }
                            }
                        }
                    }

    // 7. Indicator Signal Markers & Decision Marks
                    if (showOverlays) {
                        for (mk in indicatorBundle.markers) {
                            val local = mk.barIndex - startIdx
                            if (local !in visibleBars.indices) continue
                            val cx = local * stepX + stepX * 0.5f
                            val y = priceToY(mk.price)
                            val color = Color(mk.colorHex)
                            when {
                                mk.text == "SW↑" || mk.text == "SW↓" -> {
                                    val cy = if (mk.isAbove) y - 10f else y + 10f
                                    scratchPath.reset()
                                    scratchPath.moveTo(cx, cy - 6f)
                                    scratchPath.lineTo(cx + 5.5f, cy)
                                    scratchPath.lineTo(cx, cy + 6f)
                                    scratchPath.lineTo(cx - 5.5f, cy)
                                    scratchPath.close()
                                    drawPath(scratchPath, color = color)
                                }
                                mk.text in PA_PATTERN_LABELS -> {
                                    scratchPath.reset()
                                    if (mk.isAbove) {
                                        scratchPath.moveTo(cx, y - 6f)
                                        scratchPath.lineTo(cx - 5.2f, y - 15f)
                                        scratchPath.lineTo(cx + 5.2f, y - 15f)
                                    } else {
                                        scratchPath.moveTo(cx, y + 6f)
                                        scratchPath.lineTo(cx - 5.2f, y + 15f)
                                        scratchPath.lineTo(cx + 5.2f, y + 15f)
                                    }
                                    scratchPath.close()
                                    drawPath(scratchPath, color = color)
                                }
                                else -> drawCircle(color, radius = 4.2f, center = Offset(cx, if (mk.isAbove) y - 7f else y + 7f))
                            }
                        }
                    }

                    for (mark in decisionMarks) {
                        val idx = visibleBars.indexOfLast { it.time <= mark.time }
                        if (idx >= 0) {
                            val cx = idx * stepX + stepX * 0.5f
                            val y = priceToY(mark.price)
                            val isBuy = mark.action.equals("buy", ignoreCase = true)
                            val color = if (isBuy) VelaColors.BullBright else VelaColors.BearBright
                            scratchPath.reset()
                            if (isBuy) {
                                scratchPath.moveTo(cx, y + 10f)
                                scratchPath.lineTo(cx - 7f, y + 22f)
                                scratchPath.lineTo(cx + 7f, y + 22f)
                            } else {
                                scratchPath.moveTo(cx, y - 10f)
                                scratchPath.lineTo(cx - 7f, y - 22f)
                                scratchPath.lineTo(cx + 7f, y - 22f)
                            }
                            scratchPath.close()
                            drawPath(scratchPath, color = color)
                        }
                    }

                    // Live dashed price line
                    val liveY = priceToY(livePrice)
                    if (liveY in 0f..h) {
                        drawLine(
                            color = (if (isLiveBull) VelaColors.BullGreen else VelaColors.BearRed).copy(alpha = 0.72f),
                            start = Offset(0f, liveY),
                            end = Offset(w, liveY),
                            strokeWidth = 1.4f,
                            pathEffect = ChartDrawCache.DASH_LIVE,
                        )
                    }

                    // Active Price-Alert Horizontal Dashed Lines
                    for (alert in drawableAlerts) {
                        val ay = priceToY(alert.targetPrice)
                        if (ay < 0f || ay > h) continue
                        val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
                        val alertColor = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
                        drawLine(
                            color = alertColor.copy(alpha = 0.90f),
                            start = Offset(0f, ay),
                            end = Offset(w, ay),
                            strokeWidth = 1.7f,
                            pathEffect = ChartDrawCache.DASH_ALERT,
                        )
                    }

                    // Live Paper Position Entry (solid), TP (emerald dashed), SL (rose dashed)
                    for (pLine in positionLines) {
                        val py = priceToY(pLine.price)
                        if (py < 0f || py > h) continue
                        drawLine(
                            color = Color(pLine.colorHex).copy(alpha = if (pLine.dashed) 0.92f else 0.98f),
                            start = Offset(0f, py),
                            end = Offset(w, py),
                            strokeWidth = if (pLine.dashed) 1.7f else 2.2f,
                            pathEffect = if (pLine.dashed) ChartDrawCache.DASH_POSITION else null,
                        )
                    }

                    // Crosshair X/Y lines (X snapped to hovered candle, Y tracks exact finger price)
                    crosshairIndex?.let { gIdx ->
                        val localIdx = gIdx - startIdx
                        if (localIdx in visibleBars.indices) {
                            val bar = visibleBars[localIdx]
                            val cx = localIdx * stepX + stepX * 0.5f
                            val closeY = priceToY(bar.close)
                            val cy = priceToY(crosshairPrice ?: bar.close).coerceIn(0f, h)
                            drawLine(ChartDrawCache.CROSSHAIR_COLOR, Offset(cx, 0f), Offset(cx, h), strokeWidth = 1.2f, pathEffect = ChartDrawCache.DASH_CROSSHAIR)
                            drawLine(ChartDrawCache.CROSSHAIR_COLOR, Offset(0f, cy), Offset(w, cy), strokeWidth = 1.2f, pathEffect = ChartDrawCache.DASH_CROSSHAIR)
                            drawCircle(VelaColors.AccentCyan.copy(alpha = 0.7f), radius = 4f, center = Offset(cx, closeY))
                            drawCircle(Color.White, radius = 3.5f, center = Offset(cx, cy))
                        }
                    }
                }

                // Crisp Compact Floating Labels for OB/Liquidity Walls & BOS/CHoCH (aligned to price Y!)
                if (showOverlays) {
                    val labelPlacements = remember(indicatorBundle.boxes, indicatorBundle.hLines, priceHigh, priceLow, plotPxHeight) {
                        val placedYs = mutableListOf<Float>()
                        val out = mutableListOf<Triple<String, Long, Float>>()
                        fun tryPlace(text: String, colorHex: Long, price: Double) {
                            if (text.isBlank()) return
                            val frac = ((priceHigh - price) / priceRange).toFloat()
                            if (frac !in 0.04f..0.93f) return
                            val yPx = frac * plotPxHeight
                            if (placedYs.any { abs(it - yPx) < 34f }) return
                            placedYs += yPx
                            out += Triple(text, colorHex, yPx)
                        }
                        indicatorBundle.boxes.take(6).forEach { b ->
                            tryPlace(b.label, b.labelColorHex, (b.topPrice + b.bottomPrice) / 2.0)
                        }
                        indicatorBundle.hLines.takeLast(6).forEach { hl ->
                            tryPlace(hl.label, hl.colorHex, hl.price)
                        }
                        out
                    }

                    labelPlacements.forEach { (txt, colHex, yPx) ->
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .offset { IntOffset(-8, (yPx - 14f).roundToInt().coerceAtLeast(4)) }
                                .clip(RoundedCornerShape(4.dp))
                                .background(Color(0xD90E131B))
                                .border(0.7.dp, Color(colHex).copy(alpha = 0.65f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = txt,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(colHex),
                                maxLines = 1,
                            )
                        }
                    }

                    // Compact 2D-deconflicted Price-Action / Liquidity Sweep micro-badges (newest-first, max 10)
                    val paMarkerTags = remember(indicatorBundle.markers, startIdx, visibleBars.size, priceHigh, priceLow, plotPxHeight, plotPxWidth) {
                        val placed = mutableListOf<Pair<Float, Float>>()
                        val out = mutableListOf<Triple<String, Long, Pair<Int, Int>>>()
                        val stepXPx = (plotPxWidth * 0.92f) / max(1, visibleBars.size)
                        val maxX = max(4f, plotPxWidth - 62f)
                        val maxY = max(28f, plotPxHeight - 24f)
                        for (mk in indicatorBundle.markers.asReversed()) {
                            if (out.size >= 10) break
                            if (mk.text !in PA_PATTERN_LABELS) continue
                            val local = mk.barIndex - startIdx
                            if (local !in visibleBars.indices) continue
                            val frac = ((priceHigh - mk.price) / priceRange).toFloat()
                            if (frac !in 0.03f..0.95f) continue
                            val xPx = (local * stepXPx + stepXPx * 0.5f - 18f).coerceIn(4f, maxX)
                            val yPx = (frac * plotPxHeight + if (mk.isAbove) -36f else 18f).coerceIn(28f, maxY)
                            if (placed.any { abs(it.first - xPx) < 42f && abs(it.second - yPx) < 22f }) continue
                            placed += xPx to yPx
                            out += Triple(mk.text, mk.colorHex, xPx.roundToInt() to yPx.roundToInt())
                        }
                        out
                    }
                    paMarkerTags.forEach { (txt, colHex, pos) ->
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .offset { IntOffset(pos.first, pos.second) }
                                .clip(RoundedCornerShape(3.dp))
                                .background(Color(0xDC0E131B))
                                .border(0.7.dp, Color(colHex).copy(alpha = 0.78f), RoundedCornerShape(3.dp))
                                .padding(horizontal = 3.5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = txt,
                                fontSize = 8.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = Color(colHex),
                                maxLines = 1,
                            )
                        }
                    }
                }

                // Active Price-Alert & Live Paper Position Pills on left side of main plot
                if (drawableAlerts.isNotEmpty() || positionLines.isNotEmpty()) {
                    val placedLeftYs = mutableListOf<Float>()
                    positionLines.take(6).forEach { pLine ->
                        val frac = ((priceHigh - pLine.price) / priceRange).toFloat()
                        if (frac !in 0.03f..0.93f) return@forEach
                        val yPx = frac * plotPxHeight
                        if (placedLeftYs.any { abs(it - yPx) < 28f }) return@forEach
                        placedLeftYs += yPx
                        val col = Color(pLine.colorHex)
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .offset { IntOffset(8, (yPx - 20f).roundToInt().coerceAtLeast(4)) }
                                .clip(RoundedCornerShape(5.dp))
                                .background(Color(0xEB0D131D))
                                .border(1.dp, col.copy(alpha = 0.9f), RoundedCornerShape(5.dp))
                                .padding(horizontal = 6.dp, vertical = 1.5.dp),
                        ) {
                            Text(
                                text = pLine.label,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = col,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    drawableAlerts.take(6).forEach { alert ->
                        val frac = ((priceHigh - alert.targetPrice) / priceRange).toFloat()
                        if (frac !in 0.03f..0.93f) return@forEach
                        val yPx = frac * plotPxHeight
                        if (placedLeftYs.any { abs(it - yPx) < 28f }) return@forEach
                        placedLeftYs += yPx
                        val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
                        val col = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
                        val arrow = if (isAbove) "▲" else "▼"
                        val tagText = buildString {
                            append(arrow)
                            append(" ")
                            append(formatPrice(alert.targetPrice, decimals))
                            if (alert.note.isNotBlank()) {
                                append(" · ")
                                append(alert.note.take(18))
                            }
                        }
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .offset { IntOffset(8, (yPx - 19f).roundToInt().coerceAtLeast(4)) }
                                .clip(RoundedCornerShape(5.dp))
                                .background(Color(0xE610141D))
                                .border(0.9.dp, col.copy(alpha = 0.85f), RoundedCornerShape(5.dp))
                                .padding(horizontal = 6.dp, vertical = 1.5.dp),
                        ) {
                            Text(
                                text = tagText,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = col,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                // Top-Left Active Indicator Legend Chips OR Upgraded Crosshair OHLCV + Time HUD
                if (crosshairIndex != null) {
                    bars.getOrNull(crosshairIndex!!)?.let { b ->
                        val barUp = b.close >= b.open
                        val pct = if (b.open > 0.0) ((b.close - b.open) / b.open) * 100.0 else 0.0
                        val pctSign = if (pct >= 0.0) "+" else ""
                        val timeLbl = formatEpochLabel(b.time, timeframe == "1d" || timeframe == "1w")
                        val volLbl = when {
                            b.volume >= 1_000_000.0 -> "${formatPrice(b.volume / 1_000_000.0, 2)}M"
                            b.volume >= 1_000.0 -> "${formatPrice(b.volume / 1_000.0, 1)}K"
                            else -> formatPrice(b.volume, 1)
                        }
                        Column(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(start = 8.dp, top = 6.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0xEB10151E))
                                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                                .padding(horizontal = 9.dp, vertical = 5.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = "$timeLbl  ·  $pctSign${formatPrice(pct, 2)}%  ·  Vol $volLbl",
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = if (barUp) VelaColors.BullBright else VelaColors.BearBright,
                                    maxLines = 1,
                                )
                                if (onQuickAlertAtPrice != null) {
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(4.dp))
                                            .background(VelaColors.WarnAmber.copy(alpha = 0.18f))
                                            .border(0.7.dp, VelaColors.WarnAmber.copy(alpha = 0.7f), RoundedCornerShape(4.dp))
                                            .clickable { onQuickAlertAtPrice(crosshairPrice ?: b.close) }
                                            .padding(horizontal = 5.dp, vertical = 1.dp),
                                    ) {
                                        Text(
                                            text = "+ Alert",
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = VelaColors.WarnAmber,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            Text(
                                text = "O ${formatPrice(b.open, decimals)}   H ${formatPrice(b.high, decimals)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                            )
                            Text(
                                text = "L ${formatPrice(b.low, decimals)}   C ${formatPrice(b.close, decimals)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                            )
                        }
                    }
                } else if (showInlineLegendChips && showOverlays && indicatorBundle.legendChips.isNotEmpty()) {
                    FlowRow(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(start = 8.dp, top = 5.dp, end = 96.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        indicatorBundle.legendChips.take(5).forEach { (lbl, hex) ->
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color(0xCC0D1219))
                                    .border(0.7.dp, Color(hex).copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                                    .clickable(onClick = onOpenIndicators)
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = lbl,
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color(hex),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (indicatorBundle.legendChips.size > 5) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color(0xCC0D1219))
                                    .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                                    .clickable(onClick = onOpenIndicators)
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            ) {
                                Text(
                                    text = "+${indicatorBundle.legendChips.size - 5}",
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.AccentCyan,
                                )
                            }
                        }
                    }
                }

                // Top-Right Circular Close Button to exit Crosshair Scrub Mode (Vela-style)
                if (crosshairActive && crosshairIndex != null) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 6.dp, end = 8.dp)
                            .size(28.dp)
                            .clip(CircleShape)
                            .background(Color(0xE6141923))
                            .border(1.dp, Color.White.copy(alpha = 0.25f), CircleShape)
                            .clickable {
                                crosshairActive = false
                                crosshairIndex = null
                                crosshairPrice = null
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Close crosshair",
                            tint = Color.White,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }

                // Bottom-left Signature Emblem
                PersonalBotEmblem(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(start = 10.dp, bottom = 8.dp)
                        .size(20.dp),
                    color = Color.White.copy(alpha = 0.72f),
                )

                // Manual Y-scale Auto Reset Pill
                if (isManualY) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(end = 8.dp, bottom = 8.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                            .clickable {
                                priceZoomScale = 1f
                                pricePanRatio = 0f
                            }
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    ) {
                        Text(autoLabel, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                    }
                }
            }

            // RIGHT PRICE AXIS (Dedicated Vertical Drag Zone to Zoom/Scale Candles Vertically!)
            BoxWithConstraints(
                modifier = Modifier
                    .width(priceAxisWidth)
                    .fillMaxHeight()
                    .background(Color(0xFF0C0E13))
                    .pointerInput(displaySymbol, timeframe) {
                        detectVerticalDragGestures { change, dragAmount ->
                            change.consume()
                            val factor = 1f + (dragAmount / 180f)
                            if (factor.isFinite() && factor > 0.05f) {
                                priceZoomScale = (priceZoomScale * factor).coerceIn(0.22f, 4.5f)
                            }
                        }
                    }
                    .pointerInput(displaySymbol, timeframe) {
                        detectTapGestures(
                            onDoubleTap = {
                                priceZoomScale = 1f
                                pricePanRatio = 0f
                            },
                        )
                    },
            ) {
                val axisHeight = maxHeight
                Box(
                    modifier = Modifier
                        .align(Alignment.CenterStart)
                        .width(1.dp)
                        .fillMaxHeight()
                        .background(Color(0xFF1A1F2B)),
                )

                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 4.dp, vertical = 6.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                    horizontalAlignment = Alignment.End,
                ) {
                    for (i in 0..7) {
                        val level = priceHigh - priceRange * (i.toDouble() / 7.0)
                        Text(
                            text = formatPrice(level, decimals),
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            color = if (isManualY) VelaColors.AccentCyan.copy(alpha = 0.85f) else VelaColors.TextMuted,
                            maxLines = 1,
                        )
                    }
                }

                // Live Price Tag + Real Bar-Close Countdown Timer
                val frac = ((priceHigh - livePrice) / priceRange).toFloat().coerceIn(0.03f, 0.86f)
                val placedAxisFracs = mutableListOf(frac)
                // Live Paper Position Entry / TP / SL Right-Axis Price Tags (non-colliding)
                positionLines.take(6).forEach { pLine ->
                    val pFrac = ((priceHigh - pLine.price) / priceRange).toFloat()
                    if (pFrac !in 0.02f..0.90f || placedAxisFracs.any { abs(pFrac - it) <= 0.065f }) return@forEach
                    placedAxisFracs += pFrac
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = axisHeight * pFrac)
                            .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                            .background(Color(pLine.colorHex))
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = pLine.shortTag,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = Color(0xFF0A0D14),
                            maxLines = 1,
                            softWrap = false,
                        )
                    }
                }
                // Active Price-Alert Right-Axis Pill Tags (avoiding collision with live price & position tags)
                activeAlerts
                    .filter { it.active && !it.triggered && it.targetPrice.isFinite() && it.targetPrice > 0.0 }
                    .take(4)
                    .forEach { alert ->
                        val aFrac = ((priceHigh - alert.targetPrice) / priceRange).toFloat()
                        if (aFrac !in 0.02f..0.90f || placedAxisFracs.any { abs(aFrac - it) <= 0.065f }) return@forEach
                        placedAxisFracs += aFrac
                        val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
                        val aColor = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = axisHeight * aFrac)
                                .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                                .background(aColor)
                                .padding(horizontal = 5.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = formatPrice(alert.targetPrice, decimals),
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = Color(0xFF0A0D14),
                                maxLines = 1,
                                softWrap = false,
                            )
                        }
                    }
                val countdownLabel = formatCountdownLabel(countdownSec)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = axisHeight * frac)
                        .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                        .background(if (isLiveBull) VelaColors.BullPriceTag else VelaColors.BearRed)
                        .padding(horizontal = 5.dp, vertical = 3.dp),
                ) {
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = formatPrice(livePrice, decimals),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = Color.White,
                            maxLines = 1,
                            softWrap = false,
                        )
                        Text(
                            text = countdownLabel,
                            fontSize = 9.sp,
                            fontFamily = FontFamily.Monospace,
                            color = Color.White.copy(alpha = 0.9f),
                            maxLines = 1,
                            softWrap = false,
                        )
                    }
                }
                // Crosshair Exact Y-Price Badge on Right Price Axis ("+ 3585.920" Vela-style; tap to quick-add alert!)
                if (crosshairActive && crosshairIndex != null) {
                    val chPrice = crosshairPrice ?: bars.getOrNull(crosshairIndex!!)?.close
                    if (chPrice != null && chPrice.isFinite()) {
                        val cFrac = ((priceHigh - chPrice) / priceRange).toFloat().coerceIn(0.02f, 0.91f)
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(top = axisHeight * cFrac)
                                .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                                .background(Color(0xFF333C4B))
                                .border(0.8.dp, Color.White.copy(alpha = 0.28f), RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                                .clickable(enabled = onQuickAlertAtPrice != null) {
                                    onQuickAlertAtPrice?.invoke(chPrice)
                                }
                                .padding(horizontal = 5.dp, vertical = 2.5.dp),
                        ) {
                            Text(
                                text = "+ ${formatPrice(chPrice, decimals)}",
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = Color.White,
                                maxLines = 1,
                                softWrap = false,
                            )
                        }
                    }
                }
            }
        }

        // SYNCHRONIZED LOWER SUB-PANES (Volume, RSI, MACD, Stochastic, ATR, ADX, MFI, OBV, Custom Pine)
        visibleSubPanes.forEach { pane ->
            SubPaneStrip(
                pane = pane,
                startIdx = startIdx,
                visibleCount = visibleBars.size,
                priceAxisWidth = priceAxisWidth,
                heightDp = if (visibleSubPanes.size >= 3) 64 else if (visibleSubPanes.size == 2) 76 else 88,
            )
        }

        // BOTTOM TIME AXIS (Dedicated Horizontal Drag Zone to Zoom/Scale Candles Horizontally + Crosshair Date-Time Tag!)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(timeAxisHeight)
                .background(Color(0xFF0C0E13))
                .border(0.5.dp, Color(0xFF1A1F2B)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BoxWithConstraints(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .pointerInput(displaySymbol, timeframe) {
                        detectHorizontalDragGestures { change, dragAmount ->
                            change.consume()
                            val factor = 1f - (dragAmount / 240f)
                            if (factor.isFinite() && factor > 0.05f) {
                                val maxVis = min(240f, max(20f, latestTotal.toFloat()))
                                visibleCount = (visibleCount * factor).coerceIn(12f, maxVis)
                                rightOffsetBars = rightOffsetBars.coerceIn(0f, max(0f, latestTotal - visibleCount))
                            }
                        }
                    }
                    .pointerInput(displaySymbol, timeframe) {
                        detectTapGestures(
                            onDoubleTap = {
                                visibleCount = 52f
                                rightOffsetBars = 0f
                            },
                        )
                    },
            ) {
                val timeAxisPxW = constraints.maxWidth.toFloat().coerceAtLeast(1f)
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val labels = remember(startIdx, endIdx, visibleBars.size, timeframe) {
                        computeTimeAxisLabels(visibleBars, timeframe)
                    }
                    labels.forEach { lbl ->
                        Text(
                            text = lbl,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextMuted,
                            maxLines = 1,
                        )
                    }
                }

                // Crosshair Full Date-Time Pill aligned to hovered bar X (Vela-style)
                if (crosshairActive && crosshairIndex != null) {
                    val gIdx = crosshairIndex!!
                    val localIdx = gIdx - startIdx
                    val hoveredBar = bars.getOrNull(gIdx)
                    if (hoveredBar != null && localIdx in visibleBars.indices) {
                        val plotW = timeAxisPxW * 0.92f
                        val stepX = plotW / max(1, visibleBars.size)
                        val cx = localIdx * stepX + stepX * 0.5f
                        val pillHalfEstPx = 115f
                        val offsetX = (cx - pillHalfEstPx).coerceIn(4f, max(4f, timeAxisPxW - pillHalfEstPx * 2f - 4f))
                        val dtText = ChartCrosshairHelper.formatCrosshairDateTime(
                            hoveredBar.time,
                            dateOnly = timeframe == "1d" || timeframe == "1w",
                        )
                        Box(
                            modifier = Modifier
                                .align(Alignment.CenterStart)
                                .offset { IntOffset(offsetX.roundToInt(), 0) }
                                .clip(RoundedCornerShape(4.dp))
                                .background(Color(0xFF333C4B))
                                .border(0.7.dp, Color.White.copy(alpha = 0.28f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = dtText,
                                fontSize = 9.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = Color.White,
                                maxLines = 1,
                                softWrap = false,
                            )
                        }
                    }
                }
            }

            // Corner Auto-Reset button
            Box(
                modifier = Modifier
                    .width(priceAxisWidth)
                    .fillMaxHeight()
                    .clickable {
                        priceZoomScale = 1f
                        pricePanRatio = 0f
                        visibleCount = 52f
                        rightOffsetBars = 0f
                    },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = if (isManualY) autoLabel else "A",
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isManualY) VelaColors.AccentCyan else VelaColors.TextMuted,
                )
            }
        }
    }
}

@Composable
private fun SubPaneStrip(
    pane: SubPaneModel,
    startIdx: Int,
    visibleCount: Int,
    priceAxisWidth: androidx.compose.ui.unit.Dp,
    heightDp: Int,
) {
    // Compute Y bounds over visible window
    var minV = Double.POSITIVE_INFINITY
    var maxV = Double.NEGATIVE_INFINITY
    for (s in pane.series) {
        for (i in 0 until visibleCount) {
            val v = s.values.getOrNull(startIdx + i) ?: continue
            if (v < minV) minV = v
            if (v > maxV) maxV = v
        }
    }
    for (ref in pane.refLevels) {
        if (ref < minV) minV = ref
        if (ref > maxV) maxV = ref
    }
    if (!minV.isFinite() || !maxV.isFinite()) {
        minV = 0.0
        maxV = 100.0
    }
    val lo = pane.fixedMin ?: (minV - abs(maxV - minV) * 0.12)
    val hi = pane.fixedMax ?: (maxV + abs(maxV - minV) * 0.12)
    val span = max(1e-6, hi - lo)

    val latestVal = pane.series.lastOrNull()?.values?.lastOrNull { it != null }
    val scratchPath = remember { Path() }
    val fmtLatest = latestVal?.let {
        when {
            abs(it) >= 10000 -> "${(it / 1000).roundToInt()}K"
            abs(it) >= 100 -> formatPrice(it, 1)
            else -> formatPrice(it, 2)
        }
    } ?: "—"

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(heightDp.dp)
            .background(Color(0xFF0A0D12))
            .border(0.5.dp, Color(0xFF1A202D)),
    ) {
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
        ) {
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(top = 14.dp, bottom = 4.dp),
            ) {
                val w = size.width
                val h = size.height
                if (visibleCount <= 0 || w <= 0f || h <= 0f) return@Canvas

                fun valToY(v: Double): Float {
                    if (!v.isFinite()) return h * 0.5f
                    val f = ((hi - v) / span).toFloat().coerceIn(0f, 1f)
                    return f * h
                }

                // Reference level dashed lines (70/50/30, 80/20, 0)
                for (ref in pane.refLevels) {
                    val y = valToY(ref)
                    drawLine(
                        color = ChartDrawCache.SUBPANE_REF_COLOR,
                        start = Offset(0f, y),
                        end = Offset(w, y),
                        strokeWidth = 1f,
                        pathEffect = ChartDrawCache.DASH_SUBPANE_REF,
                    )
                }

                val plotW = w * 0.92f
                val stepX = plotW / max(1, visibleCount)
                val barW = max(1.8f, stepX * 0.62f)
                val zeroY = valToY(0.0)

                for (s in pane.series) {
                    if (s.isHistogram) {
                        for (i in 0 until visibleCount) {
                            val g = startIdx + i
                            val v = s.values.getOrNull(g) ?: continue
                            val cx = i * stepX + stepX * 0.5f
                            val y = valToY(v)
                            val baseY = if (lo >= 0.0) h else zeroY
                            val topY = min(y, baseY)
                            val barH = max(1.5f, abs(baseY - y))
                            val col = Color(s.perBarColors?.getOrNull(g) ?: s.colorHex)
                            drawRect(
                                color = col,
                                topLeft = Offset(cx - barW * 0.5f, topY),
                                size = Size(barW, barH),
                            )
                        }
                    } else {
                        scratchPath.reset()
                        var started = false
                        for (i in 0 until visibleCount) {
                            val v = s.values.getOrNull(startIdx + i)
                            if (v == null) {
                                started = false
                                continue
                            }
                            val x = i * stepX + stepX * 0.5f
                            val y = valToY(v)
                            if (!started) {
                                scratchPath.moveTo(x, y)
                                started = true
                            } else {
                                scratchPath.lineTo(x, y)
                            }
                        }
                        drawPath(scratchPath, color = Color(s.colorHex), style = Stroke(width = s.strokeWidthDp * 1.25f))
                    }
                }
            }

            // Sub-pane title & live numeric readout
            Row(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(start = 8.dp, top = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = pane.title,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                )
                Text(
                    text = fmtLatest,
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = Color(pane.series.lastOrNull()?.colorHex ?: 0xFF38BDF8),
                )
            }
        }

        // Right Mini Scale Column aligned with main price axis
        Column(
            modifier = Modifier
                .width(priceAxisWidth)
                .fillMaxHeight()
                .background(Color(0xFF0C0E13))
                .border(0.5.dp, Color(0xFF1A1F2B))
                .padding(horizontal = 4.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.End,
        ) {
            Text(
                text = compactAxisVal(hi),
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
                maxLines = 1,
            )
            Text(
                text = fmtLatest,
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = Color(pane.series.lastOrNull()?.colorHex ?: 0xFFE2E8F0),
                maxLines = 1,
            )
            Text(
                text = compactAxisVal(lo),
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
                maxLines = 1,
            )
        }
    }
}

private fun compactAxisVal(v: Double): String = when {
    abs(v) >= 1_000_000 -> "${formatPrice(v / 1_000_000, 1)}M"
    abs(v) >= 10_000 -> "${formatPrice(v / 1_000, 0)}K"
    abs(v) >= 100 -> formatPrice(v, 0)
    else -> formatPrice(v, 1)
}

/** Pure KMP UTC+7 (Bangkok) timestamp labels from actual visible bars. */
private fun computeTimeAxisLabels(bars: List<MarketBar>, timeframe: String): List<String> {
    if (bars.isEmpty()) return listOf("--:--", "--:--", "--:--", "--:--")
    val indices = listOf(
        (bars.size * 0.12).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.38).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.64).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.90).toInt().coerceIn(0, bars.lastIndex),
    )
    val isDailyOrHigher = timeframe == "1d" || timeframe == "1w"
    return indices.map { idx -> formatEpochLabel(bars[idx].time, isDailyOrHigher) }
}

private fun formatEpochLabel(epochMs: Long, dateOnly: Boolean): String {
    if (epochMs <= 0L) return "--:--"
    val localSec = (epochMs / 1000L) + (7L * 3600L)
    val daySec = ((localSec % 86400L) + 86400L) % 86400L
    val hh = (daySec / 3600L).toString().padStart(2, '0')
    val mm = ((daySec % 3600L) / 60L).toString().padStart(2, '0')
    if (!dateOnly) return "$hh:$mm"

    val z = (localSec / 86400L) + 719468L
    val era = (if (z >= 0) z else z - 146096L) / 146097L
    val doe = z - era * 146097L
    val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
    val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
    val mp = (5L * doy + 2L) / 153L
    val day = doy - (153L * mp + 2L) / 5L + 1L
    val month = mp + (if (mp < 10L) 3L else -9L)
    val monthsTh = listOf("ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.")
    val mStr = monthsTh.getOrNull((month - 1).toInt()) ?: "$month"
    return "$day $mStr"
}

private fun timeframePeriodSeconds(tf: String): Long = when (tf.lowercase()) {
    "1m" -> 60L
    "3m" -> 180L
    "5m" -> 300L
    "15m" -> 900L
    "30m" -> 1_800L
    "1h" -> 3_600L
    "2h" -> 7_200L
    "4h" -> 14_400L
    "1d" -> 86_400L
    "1w" -> 604_800L
    else -> 900L
}

private fun computeRealBarCountdownSec(tf: String): Int {
    val period = timeframePeriodSeconds(tf)
    val nowSec = currentTimeMillis() / 1000L
    val rem = period - (nowSec % period)
    return rem.coerceIn(1L, period).toInt()
}

private fun formatCountdownLabel(seconds: Int): String {
    val safe = seconds.coerceAtLeast(0)
    val hrs = safe / 3600
    val mins = (safe % 3600) / 60
    val secs = safe % 60
    return if (hrs > 0) {
        "${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}"
    } else {
        "${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}"
    }
}
