package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt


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
                    drawVelaMainPlot(
                        visibleBars = visibleBars,
                        startIdx = startIdx,
                        chartStyle = chartStyle,
                        indicatorBundle = indicatorBundle,
                        decisionMarks = decisionMarks,
                        showOverlays = showOverlays,
                        priceHigh = priceHigh,
                        priceRange = priceRange,
                        livePrice = livePrice,
                        isLiveBull = isLiveBull,
                        drawableAlerts = drawableAlerts,
                        positionLines = positionLines,
                        vpvrMaxVol = vpvrMaxVol,
                        crosshairIndex = crosshairIndex,
                        crosshairPrice = crosshairPrice,
                        scratchPath = scratchPath,
                        scratchFillPath = scratchFillPath,
                        bandScratch = bandScratch,
                    )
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
            VelaRightPriceAxis(
                displaySymbol = displaySymbol,
                timeframe = timeframe,
                priceAxisWidth = priceAxisWidth,
                priceHigh = priceHigh,
                priceRange = priceRange,
                decimals = decimals,
                isManualY = isManualY,
                livePrice = livePrice,
                isLiveBull = isLiveBull,
                countdownSec = countdownSec,
                positionLines = positionLines,
                drawableAlerts = drawableAlerts,
                crosshairActive = crosshairActive,
                crosshairIndex = crosshairIndex,
                crosshairPrice = crosshairPrice,
                bars = bars,
                onQuickAlertAtPrice = onQuickAlertAtPrice,
                onVerticalZoomFactor = { factor -> priceZoomScale = (priceZoomScale * factor).coerceIn(0.22f, 4.5f) },
                onResetYScale = {
                    priceZoomScale = 1f
                    pricePanRatio = 0f
                },
            )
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
